// What the admin console's page asks the admin API, and what it makes of the answer. It reads; the writes are recording
// that a person signed in, and acknowledging / resolving alerts. The token goes in a header and nowhere else (never an address,
// never stored), and every way an answer can go wrong becomes one of a few kinds the screens know how to word.

export class AdminApiError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'AdminApiError';
    this.kind = kind;
  }
}

const WORDS = {
  denied: 'Your session is not accepted any more. Sign in again.',
  mfa: 'Sign in with your second factor to continue.',
  not_admin: 'This account is not an administrator.',
  locked: 'Too many wrong tries from here. Wait a few minutes and try again.',
  missing: 'That is not there any more.',
  down: 'The admin service could not read that. Try again in a moment.',
  offline: 'Could not reach the admin service. Check your connection and try again.',
  bad: 'That request was not understood.'
};
const failure = (kind, message) => new AdminApiError(kind, message ?? WORDS[kind]);

/** The kind of a failed answer. A server's own words are never passed on, except for a 400, which the API writes for a person. */
function failureOf(status, body) {
  if (status === 401) return failure('denied');
  if (status === 403 && body?.code === 'MFA_REQUIRED') return failure('mfa');
  if (status === 403 && body?.code === 'ADMIN_ONLY') return failure('not_admin');
  if (status === 429) return failure('locked');
  if (status === 404 && body?.code === 'NOT_FOUND') return failure('missing');
  if (status === 400 && typeof body?.error === 'string' && body.error.length <= 200) return failure('bad', body.error);
  return failure('down');
}

const requestId = () => (globalThis.crypto?.randomUUID?.() ?? `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

const QUERY_KEYS = [['restaurant', 'restaurant_id'], ['type', 'type'], ['source', 'source'], ['from', 'from'], ['to', 'to'], ['before', 'before'], ['limit', 'limit']];
function queryOf(filters = {}) {
  const parts = [];
  for (const [key, name] of QUERY_KEYS) {
    const value = filters[key];
    if (value === undefined || value === null || value === '') continue;
    parts.push(`${name}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

const ALERT_QUERY_KEYS = [['status', 'status'], ['severity', 'severity'], ['restaurantId', 'restaurant_id'], ['limit', 'limit']];
function alertQueryOf(filters = {}) {
  const parts = [];
  for (const [key, name] of ALERT_QUERY_KEYS) {
    const value = filters[key];
    if (value === undefined || value === null || value === '') continue;
    parts.push(`${name}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;
const fileNameOf = response => {
  const given = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1];
  return given && SAFE_NAME.test(given) ? given : 'kullina-audit.csv';
};

export function createAdminApi({ baseUrl, getToken, fetchImpl = (...args) => fetch(...args) }) {
  const base = String(baseUrl).replace(/\/+$/, '');

  async function send(path, { method = 'GET', body } = {}) {
    let token;
    try { token = await getToken(); } catch { throw failure('denied'); }
    if (!token) throw failure('denied');
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Request-Id': requestId() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await fetchImpl(`${base}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        mode: 'cors'
      });
    } catch {
      throw failure('offline');
    }
  }

  async function json(path, options) {
    const response = await send(path, options);
    let body = null;
    try { body = await response.json(); } catch { body = null; }
    if (response.ok && body?.success === true) return body;
    throw failureOf(response.status, body);
  }

  return {
    me: () => json('/api/me'),
    recordSession: () => json('/api/session', { method: 'POST' }),
    fleet: () => json('/api/fleet'),
    tenant: id => json(`/api/tenants/${encodeURIComponent(id)}`),
    timeline: (id, { beforeSeq, limit } = {}) => {
      const qs = [];
      if (beforeSeq) qs.push(`before_seq=${encodeURIComponent(beforeSeq)}`);
      if (limit) qs.push(`limit=${encodeURIComponent(limit)}`);
      return json(`/api/tenants/${encodeURIComponent(id)}/timeline${qs.length ? `?${qs.join('&')}` : ''}`);
    },
    alerts: (filters = {}) => json(`/api/alerts${alertQueryOf(filters)}`),
    ackAlert: (id, { note } = {}) => json(`/api/alerts/${encodeURIComponent(id)}/ack`, { method: 'POST', body: { note } }),
    resolveAlert: (id, { reason } = {}) => json(`/api/alerts/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { reason } }),
    extendTrial: (id, { days, reason }) => json(`/api/tenants/${encodeURIComponent(id)}/trial`, { method: 'POST', body: { days, reason } }),
    setPlanStatus: (id, { status, reason }) => json(`/api/tenants/${encodeURIComponent(id)}/plan-status`, { method: 'POST', body: { status, reason } }),
    grantCompPlan: (id, { plan, expires_at, reason }) => json(`/api/tenants/${encodeURIComponent(id)}/comp-plan`, { method: 'POST', body: { plan, expires_at, reason } }),
    revokeCompPlan: (id, { reason }) => json(`/api/tenants/${encodeURIComponent(id)}/comp-plan`, { method: 'DELETE', body: { reason } }),
    tenantNotes: (id, { limit } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/notes${limit ? `?limit=${encodeURIComponent(limit)}` : ''}`),
    addNote: (id, { body, pinned } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { body, pinned } }),
    tenantDetail: id => json(`/api/tenants/${encodeURIComponent(id)}/detail`),
    updateTenantMeta: (id, { meta, reason } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/meta`, { method: 'PUT', body: { meta, reason } }),
    sendCommand: (id, { command, payload, reason, expires_in_hours } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/commands`, { method: 'POST', body: { command, payload, reason, expires_in_hours } }),
    listCommands: (id, { status, limit } = {}) => {
      const qs = [];
      if (status) qs.push(`status=${encodeURIComponent(status)}`);
      if (limit) qs.push(`limit=${encodeURIComponent(limit)}`);
      return json(`/api/tenants/${encodeURIComponent(id)}/commands${qs.length ? `?${qs.join('&')}` : ''}`);
    },
    audit: filters => json(`/api/audit${queryOf(filters)}`),
    verify: restaurant => json(`/api/audit/verify${restaurant ? `?restaurant_id=${encodeURIComponent(restaurant)}` : ''}`),
    billingMetrics: () => json('/api/billing/metrics'),
    dunningQueue: ({ limit = 50 } = {}) => json(`/api/billing/dunning?limit=${encodeURIComponent(limit)}`),
    cancelSubscription: (id, { reason, atCycleEnd = true } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/subscription/cancel`, { method: 'POST', body: { reason, atCycleEnd } }),
    changePlan: (id, { plan, reason, atCycleEnd = true } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/subscription/change-plan`, { method: 'POST', body: { plan, reason, atCycleEnd } }),
    syncSubscription: id => json(`/api/tenants/${encodeURIComponent(id)}/subscription/sync`, { method: 'POST' }),
    provisionTenant: data => json('/api/provision', { method: 'POST', body: data }),
    getOnboarding: id => json(`/api/tenants/${encodeURIComponent(id)}/onboarding`),
    updateOnboardingItem: (id, key, { completed, notes, reason } = {}) => json(`/api/tenants/${encodeURIComponent(id)}/onboarding/${encodeURIComponent(key)}`, { method: 'PUT', body: { completed, notes, reason } }),
    listOnboarding: ({ limit = 100 } = {}) => json(`/api/onboarding?limit=${encodeURIComponent(limit)}`),
    partnerReport: () => json('/api/partners'),
    listDataRequests: ({ status, limit = 100 } = {}) => {
      const qs = [];
      if (status) qs.push(`status=${encodeURIComponent(status)}`);
      if (limit) qs.push(`limit=${encodeURIComponent(limit)}`);
      return json(`/api/compliance/data-requests${qs.length ? `?${qs.join('&')}` : ''}`);
    },
    logDataRequest: data => json('/api/compliance/data-requests', { method: 'POST', body: data }),
    updateDataRequestStatus: (id, { status, notes, reason } = {}) => json(`/api/compliance/data-requests/${encodeURIComponent(id)}/status`, { method: 'PUT', body: { status, notes, reason } }),
    listAuthorityRequests: ({ limit = 100 } = {}) => json(`/api/compliance/authority-requests?limit=${encodeURIComponent(limit)}`),
    logAuthorityRequest: data => json('/api/compliance/authority-requests', { method: 'POST', body: data }),
    updateAuthorityRequest: (id, { status, outcome_summary, reason } = {}) => json(`/api/compliance/authority-requests/${encodeURIComponent(id)}`, { method: 'PUT', body: { status, outcome_summary, reason } }),
    getAccessReviewData: () => json('/api/compliance/access-review'),
    certifyAccessReview: ({ quarter, notes, reason } = {}) => json('/api/compliance/access-review/certify', { method: 'POST', body: { quarter, notes, reason } }),
    getBackupStatus: () => json('/api/compliance/backup-status'),
    async auditCsv(filters) {
      const response = await send(`/api/audit.csv${queryOf(filters)}`);
      if (!response.ok) {
        let body = null;
        try { body = await response.json(); } catch { body = null; }
        throw failureOf(response.status, body);
      }
      return { blob: await response.blob(), filename: fileNameOf(response) };
    }
  };
}
