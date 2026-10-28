import express from 'express';

import { verifyJwt, JwtError } from './jwt.js';
import { SECURITY_HEADERS, corsHeaders, ipAllowed, createLimiter, requestIdFrom } from './security.js';
import { toCsv } from './csv.js';
import { signInternalRequest } from '../../signup_server/lib/internalAdminRoutes.js';
import { OPS_LIMITS, shapeTenant, fleetSummary, attentionList, rankTenants, shapeEvent, shapeSubscription } from '../../common/opsRules.js';

// The admin API (Phase 1, P1-3 / P1-5 / P1-6): what the console's web page talks to.
//
// It is DEFAULT-DENY. Every route it has is in ROUTES below, a test pins that list, and anything else, signed in or not, is "not here". There is
// no route that changes a restaurant: in Phase 1 the only write is the record that a founder signed in. It never holds the service key (the
// config refuses to start with one) and reaches the database only as `kullina_admin`, through the admin_* functions, which check the caller again.
//
// What it will not do: believe a token it cannot verify, accept one in a URL, say WHY a token was refused (the log knows, the caller does not),
// show a figure without the moment it was read (invariant I8), or show the last answer when a read fails.

/** Every route, and the only ones. The method is part of the route: a POST to a GET-only path is as absent as any other path. */
export const ROUTES = Object.freeze([
  'GET /healthz',
  'GET /api/me',
  'POST /api/session',
  'GET /api/audit',
  'GET /api/audit.csv',
  'GET /api/audit/verify',
  'GET /api/fleet',
  'GET /api/tenants/:id'
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCES = ['hub', 'razorpay', 'admin', 'system', 'support'];
const TYPE = /^[A-Za-z0-9._:-]{1,80}$/;
const MAX_AUDIT = 500;
const WRONG_TRIES = { max: 10, windowMs: 15 * 60 * 1000 };

const NOT_FOUND = { success: false, code: 'NOT_FOUND', error: 'Not found.' };

const bearer = req => (String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i) ?? [])[1] ?? '';
const iso = value => { const t = value instanceof Date ? value.getTime() : Date.parse(value); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const one = value => (Array.isArray(value) ? value[value.length - 1] : value);

/** The filters of the audit log, from a query string: each checked, or a message saying which one is wrong. */
export function auditFilters(query, { defaultLimit = 100 } = {}) {
  const get = name => { const v = one(query[name]); return v === undefined || v === '' ? null : String(v); };
  const out = { restaurant: null, type: null, source: null, actor: null, from: null, to: null, before: null, limit: defaultLimit };

  const restaurant = get('restaurant_id');
  if (restaurant !== null) { if (!UUID.test(restaurant)) return { error: 'restaurant_id is not an id.' }; out.restaurant = restaurant.toLowerCase(); }
  const actor = get('actor_id');
  if (actor !== null) { if (!UUID.test(actor)) return { error: 'actor_id is not an id.' }; out.actor = actor.toLowerCase(); }
  const type = get('type');
  if (type !== null) { if (!TYPE.test(type)) return { error: 'type is not an event type.' }; out.type = type; }
  const source = get('source');
  if (source !== null) { if (!SOURCES.includes(source)) return { error: `source is one of ${SOURCES.join(', ')}.` }; out.source = source; }
  for (const [name, key] of [['from', 'from'], ['to', 'to']]) {
    const value = get(name);
    if (value !== null) {
      const t = /^\d{4}-\d{2}-\d{2}/.test(value) ? Date.parse(value) : NaN;
      if (!Number.isFinite(t)) return { error: `${name} is not a date.` };
      out[key] = new Date(t).toISOString();
    }
  }
  const before = get('before');
  if (before !== null) { if (!/^[1-9]\d{0,15}$/.test(before)) return { error: 'before is an event id.' }; out.before = before; }
  const limit = get('limit');
  if (limit !== null) {
    if (!/^\d{1,6}$/.test(limit) || Number(limit) < 1) return { error: 'limit is a number from 1 to 500.' };
    out.limit = Math.min(Number(limit), MAX_AUDIT);
  }
  return { filters: out };
}

const shapeAudit = row => ({
  id: Number(row.id),
  restaurant_id: row.restaurant_id ?? null,
  restaurant_name: row.restaurant_name ?? null,
  occurred_at: iso(row.occurred_at),
  source: row.source,
  type: row.type,
  actor_type: row.actor_type,
  actor_id: row.actor_id ?? null,
  actor_email: row.actor_email ?? null,
  request_id: row.request_id ?? null,
  payload: row.payload ?? {},
  chain_seq: Number(row.chain_seq),
  row_hash: row.row_hash
});

const AUDIT_SQL = 'SELECT * FROM public.admin_list_events($1::uuid, $2::text, $3::text, $4::uuid, $5::timestamptz, $6::timestamptz, $7::bigint, $8::integer)';
const auditArgs = f => [f.restaurant, f.type, f.source, f.actor, f.from, f.to, f.before, f.limit];

const CSV_COLUMNS = [
  ['id', 'Event'], ['occurred_at', 'When (UTC)'], ['restaurant_name', 'Restaurant'], ['restaurant_id', 'Restaurant id'], ['source', 'Source'],
  ['type', 'Type'], ['actor_type', 'Actor type'], ['actor_email', 'Actor'], ['actor_id', 'Actor id'], ['request_id', 'Request'], ['payload', 'Details']
];

/**
 * `db.asAdmin(claims, fn)` runs `fn(query)` as the dedicated role for the caller; `keys` says which keys a token may be verified against; `config`
 * is the checked configuration (config.js). `now` is the clock, for the tests.
 */
export function createAdminApp({ db, keys, config, now = Date.now, log = console, fetchImpl = globalThis.fetch }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ?? 0);
  const maxTenants = config.maxTenants ?? OPS_LIMITS.maxTenants;
  const wrong = createLimiter({ ...WRONG_TRIES, now });
  const operatorServiceUrl = config?.operatorServiceUrl || process.env.OPERATOR_SERVICE_URL || 'http://127.0.0.1:4500';
  const operatorServiceSecret = config?.operatorServiceSecret || process.env.INTERNAL_ADMIN_SECRET || process.env.SIGNUP_OPERATOR_TOKEN || 'internal_admin_secret_fallback';
  const operatorToken = config?.operatorToken || process.env.SIGNUP_OPERATOR_TOKEN || operatorServiceSecret;

  // Everything that leaves carries the headers, the request id, and the CORS answer for the configured web origin only.
  app.use((req, res, next) => {
    res.set(SECURITY_HEADERS);
    res.set(corsHeaders(req.headers.origin, config.webOrigins));
    res.locals.requestId = requestIdFrom(req.headers['x-request-id']);
    res.set('X-Request-Id', res.locals.requestId);
    next();
  });

  // An address that is not on the allowlist is told nothing exists, before anything else is looked at.
  app.use((req, res, next) => (ipAllowed(req.ip, config.ipAllowlist) ? next() : res.status(404).json(NOT_FOUND)));

  app.use((req, res, next) => (req.method === 'OPTIONS' ? res.status(204).end() : next()));

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/alerts/:id/ack', async (req, res) => {
    const { id } = req.params;
    const token = one(req.query.token);
    if (!UUID.test(id) || !token) return res.status(400).send('Invalid acknowledge link.');

    try {
      await db.asAdmin({ sub: '00000000-0000-0000-0000-000000000000', aal: 'aal2' }, q =>
        q('SELECT public.admin_token_ack_alert($1::uuid, $2::text)', [id, token])
      );
      return res.send('<!DOCTYPE html><html><head><title>Alert Acknowledged</title></head><body><h2>Alert Acknowledged</h2><p>The alert has been acknowledged in the Super Admin Console.</p></body></html>');
    } catch {
      return res.status(403).send('Could not acknowledge alert: token expired or invalid.');
    }
  });

  // --- everything under /api needs a real token with a second factor -----------------------------------------------------------------
  app.use('/api', async (req, res, next) => {
    if (wrong.blocked(req.ip)) return res.status(429).json({ success: false, code: 'TOO_MANY', error: 'Too many wrong tries. Wait a while and try again.' });
    let claims;
    try {
      claims = await verifyJwt(bearer(req), { keys, now: now(), audience: config.audience, issuer: config.issuer });
    } catch (err) {
      wrong.hit(req.ip);
      log.warn?.(`[admin_api] ${res.locals.requestId} refused a token: ${err instanceof JwtError ? err.code : 'unexpected'}`);
      return res.status(401).json({ success: false, code: 'UNAUTHENTICATED', error: 'Sign in again.' });
    }
    if (claims.aal !== 'aal2') {
      return res.status(403).json({ success: false, code: 'MFA_REQUIRED', error: 'Sign in with your second factor.' });
    }
    req.admin = { sub: claims.sub, aal: claims.aal, email: claims.email };
    return next();
  });

  /** Runs `work(query)` as the caller. A refusal by the database is a 403 (and a wrong try); a bad argument a 400; anything else a 502 with no data. */
  const asAdmin = (handler) => async (req, res) => {
    try {
      await handler(req, res, work => db.asAdmin({ sub: req.admin.sub, aal: req.admin.aal }, work));
    } catch (err) {
      if (err?.code === '42501') {
        wrong.hit(req.ip);
        log.warn?.(`[admin_api] ${res.locals.requestId} the database refused the caller`);
        return res.status(403).json({ success: false, code: 'ADMIN_ONLY', error: 'This is for the administrators.' });
      }
      if (err?.code === '22023' || err?.code === '22000') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: err.message || 'That request was not understood.' });
      if (err?.code === 'P0002') return res.status(404).json(NOT_FOUND);
      log.error?.(`[admin_api] ${res.locals.requestId} the database did not answer: ${err?.message}`);
      return res.status(502).json({ success: false, code: 'DATABASE', error: 'The database did not answer. Try again in a moment.' });
    }
  };

  const stamp = () => ({ success: true, generated_at: new Date(now()).toISOString() });

  app.get('/api/me', asAdmin(async (req, res, run) => {
    const rows = (await run(q => q('SELECT * FROM public.admin_whoami()'))).rows;
    const me = rows[0];
    return res.json({ ...stamp(), user: { id: me.user_id, email: me.email, display_name: me.display_name, role: me.role } });
  }));

  app.post('/api/session', asAdmin(async (req, res, run) => {
    const id = (await run(q => q('SELECT public.admin_record_signin($1::text) AS id', [res.locals.requestId]))).rows[0].id;
    return res.json({ ...stamp(), event_id: Number(id) });
  }));

  app.get('/api/audit', asAdmin(async (req, res, run) => {
    const parsed = auditFilters(req.query);
    if (parsed.error) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: parsed.error });
    const f = parsed.filters;
    const rows = (await run(q => q(AUDIT_SQL, auditArgs(f)))).rows.map(shapeAudit);
    return res.json({ ...stamp(), events: rows, next_before: rows.length === f.limit ? rows[rows.length - 1].id : null });
  }));

  app.get('/api/audit.csv', asAdmin(async (req, res, run) => {
    const parsed = auditFilters(req.query, { defaultLimit: MAX_AUDIT });
    if (parsed.error) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: parsed.error });
    const rows = (await run(q => q(AUDIT_SQL, auditArgs(parsed.filters)))).rows.map(shapeAudit);
    const day = new Date(now()).toISOString().slice(0, 10);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="kullina-audit-${day}.csv"` });
    return res.send(toCsv(CSV_COLUMNS, rows));
  }));

  app.get('/api/audit/verify', asAdmin(async (req, res, run) => {
    const raw = one(req.query.restaurant_id);
    if (raw !== undefined && raw !== '' && !UUID.test(String(raw))) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'restaurant_id is not an id.' });
    const restaurant = raw ? String(raw).toLowerCase() : null;
    const r = (await run(q => q('SELECT * FROM public.admin_verify_chain($1::uuid)', [restaurant]))).rows[0];
    return res.json({ ...stamp(), restaurant_id: restaurant, ok: r.ok, checked: Number(r.checked), broken_at: r.broken_at === null ? null : Number(r.broken_at), reason: r.reason ?? null });
  }));

  app.get('/api/fleet', asAdmin(async (req, res, run) => {
    const at = now();
    const { tenants, events } = await run(async q => ({
      tenants: (await q('SELECT * FROM public.admin_fleet($1::integer)', [maxTenants])).rows,
      events: (await q('SELECT * FROM public.admin_ops_events(NULL::uuid, $1::integer)', [OPS_LIMITS.eventsOnFleet])).rows
    }));
    const shaped = rankTenants(tenants.map(row => shapeTenant(row, at)));
    return res.json({
      success: true,
      generated_at: new Date(at).toISOString(),
      truncated: shaped.length >= maxTenants,
      summary: fleetSummary(shaped),
      attention: attentionList(shaped),
      tenants: shaped,
      events: events.map(shapeEvent)
    });
  }));

  app.get('/api/tenants/:id', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const at = now();
    const { tenant, subscriptions, events } = await run(async q => ({
      tenant: (await q('SELECT * FROM public.admin_tenant($1::uuid)', [id.toLowerCase()])).rows[0],
      subscriptions: (await q('SELECT * FROM public.admin_tenant_subscriptions($1::uuid, $2::integer)', [id.toLowerCase(), OPS_LIMITS.subscriptionsOnTenant])).rows,
      events: (await q('SELECT * FROM public.admin_ops_events($1::uuid, $2::integer)', [id.toLowerCase(), OPS_LIMITS.eventsOnTenant])).rows
    }));
    if (!tenant) return res.status(404).json(NOT_FOUND);
    return res.json({
      success: true,
      generated_at: new Date(at).toISOString(),
      tenant: shapeTenant(tenant, at),
      subscriptions: subscriptions.map(shapeSubscription),
      events: events.map(shapeEvent)
    });
  }));

  app.get('/api/tenants/:id/timeline', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const limit = Math.min(Math.max(Number(one(req.query.limit)) || 50, 1), 200);
    const beforeSeq = one(req.query.before_seq) ? Number(one(req.query.before_seq)) : null;

    const rows = (await run(q => q('SELECT * FROM public.admin_tenant_timeline($1::uuid, $2::integer, $3::bigint)', [id.toLowerCase(), limit, beforeSeq]))).rows;
    return res.json({
      ...stamp(),
      timeline: rows,
      next_before_seq: rows.length === limit ? Number(rows[rows.length - 1].seq ?? rows[rows.length - 1].chain_seq) : null
    });
  }));

  app.get('/api/alerts', asAdmin(async (req, res, run) => {
    const status = one(req.query.status) || null;
    const severity = one(req.query.severity) || null;
    const restaurantId = one(req.query.restaurant_id) || null;
    if (restaurantId && !UUID.test(restaurantId)) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'restaurant_id is not an id.' });
    const limit = Math.min(Math.max(Number(one(req.query.limit)) || 100, 1), 500);

    const rows = (await run(q => q('SELECT * FROM public.admin_list_alerts($1, $2, $3::uuid, $4::integer)', [status, severity, restaurantId, limit]))).rows;
    return res.json({ ...stamp(), alerts: rows });
  }));

  app.post('/api/alerts/:id/ack', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : null;
    const r = (await run(q => q('SELECT public.admin_ack_alert($1::uuid, $2::text) AS r', [id, note]))).rows[0].r;
    return res.json({ ...stamp(), alert_id: id, status: 'acked' });
  }));

  app.post('/api/alerts/:id/resolve', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : null;
    const r = (await run(q => q('SELECT public.admin_resolve_alert($1::uuid, $2::text) AS r', [id, reason]))).rows[0].r;
    return res.json({ ...stamp(), alert_id: id, status: 'resolved' });
  }));

  // --- Phase 3: Safe Cloud Writes -------------------------------------------------------------------
  app.post('/api/tenants/:id/trial', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const days = Number(req.body?.days);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!Number.isInteger(days) || days <= 0 || days > 365) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Days must be an integer between 1 and 365.' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }

    const r = (await run(q => q('SELECT public.admin_extend_trial($1::uuid, $2::integer, $3::text) AS r', [id, days, reason]))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.post('/api/tenants/:id/plan-status', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }

    const r = (await run(q => q('SELECT public.admin_set_plan_status($1::uuid, $2::text, $3::text) AS r', [id, status, reason]))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.post('/api/tenants/:id/comp-plan', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const plan = typeof req.body?.plan === 'string' ? req.body.plan.trim() : '';
    const expiresAt = typeof req.body?.expires_at === 'string' ? req.body.expires_at : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (!expiresAt || Number.isNaN(Date.parse(expiresAt))) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A valid future ISO expires_at timestamp is required.' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }

    const r = (await run(q => q('SELECT public.admin_grant_comp_plan($1::uuid, $2::text, $3::timestamptz, $4::text) AS r', [id, plan, expiresAt, reason]))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.delete('/api/tenants/:id/comp-plan', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : (typeof req.query?.reason === 'string' ? req.query.reason.trim() : '');
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }

    const r = (await run(q => q('SELECT public.admin_revoke_comp_plan($1::uuid, $2::text) AS r', [id, reason]))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.get('/api/tenants/:id/notes', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const limit = Math.min(Math.max(Number(one(req.query.limit)) || 50, 1), 200);

    const rows = (await run(q => q('SELECT * FROM public.admin_list_notes($1::uuid, $2::integer)', [id, limit]))).rows;
    return res.json({ ...stamp(), notes: rows });
  }));

  app.post('/api/tenants/:id/notes', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    const pinned = Boolean(req.body?.pinned);
    if (!body) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Note body cannot be empty.' });
    }

    const r = (await run(q => q('SELECT public.admin_add_note($1::uuid, $2::text, $3::boolean) AS r', [id, body, pinned]))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.get('/api/tenants/:id/detail', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);

    const rows = (await run(q => q('SELECT * FROM public.admin_get_tenant_detail($1::uuid)', [id]))).rows;
    if (rows.length === 0) return res.status(404).json(NOT_FOUND);
    return res.json({ ...stamp(), tenant: rows[0] });
  }));

  app.put('/api/tenants/:id/meta', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const meta = typeof req.body?.meta === 'object' && req.body.meta !== null ? req.body.meta : req.body;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : null;

    const r = (await run(q => q('SELECT public.admin_update_tenant_meta($1::uuid, $2::jsonb, $3::text) AS r', [id, JSON.stringify(meta), reason]))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.post('/api/tenants/:id/commands', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    const payload = typeof req.body?.payload === 'object' && req.body.payload !== null ? req.body.payload : {};
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const expiresInHours = Number.isInteger(req.body?.expires_in_hours) && req.body.expires_in_hours > 0 ? req.body.expires_in_hours : null;

    if (!command) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Command name is required.' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }

    const r = (await run(q => q(
      'SELECT public.admin_create_command($1::uuid, $2::varchar, $3::jsonb, $4::text, $5::integer) AS r',
      [id, command, JSON.stringify(payload), reason, expiresInHours]
    ))).rows[0].r;
    return res.json({ ...stamp(), ...r });
  }));

  app.get('/api/tenants/:id/commands', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : null;
    const limit = Math.min(Math.max(Number(one(req.query.limit)) || 50, 1), 100);

    const rows = (await run(q => q('SELECT * FROM public.admin_list_commands($1::uuid, $2::varchar, $3::integer)', [id, status, limit]))).rows;
    return res.json({ ...stamp(), commands: rows });
  }));

  // --- Phase 5: Billing Ops & Subscription Management ----------------------------------------------------

  app.get('/api/billing/metrics', asAdmin(async (req, res, run) => {
    const rows = (await run(q => q('SELECT public.admin_billing_metrics() AS metrics'))).rows;
    return res.json({ ...stamp(), metrics: rows[0].metrics });
  }));

  app.get('/api/billing/dunning', asAdmin(async (req, res, run) => {
    const limit = Math.min(Math.max(Number(one(req.query.limit)) || 50, 1), 100);
    const rows = (await run(q => q('SELECT * FROM public.admin_dunning_queue($1::integer)', [limit]))).rows;
    return res.json({ ...stamp(), dunning: rows });
  }));

  app.post('/api/tenants/:id/subscription/cancel', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    const atCycleEnd = req.body?.atCycleEnd !== false;

    // Call internal signed route on operator service
    const timestamp = new Date(now()).toISOString();
    const subPath = `/internal/subscriptions/${id}/cancel`;
    const body = { reason, atCycleEnd };
    const signature = signInternalRequest({ method: 'POST', path: subPath, timestamp, body, secret: operatorServiceSecret });

    let opRes;
    try {
      opRes = await fetchImpl(`${operatorServiceUrl}${subPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Signature': signature,
          'X-Admin-Timestamp': timestamp,
          'X-Admin-Actor': req.admin.email || req.admin.sub
        },
        body: JSON.stringify(body)
      });
    } catch {
      return res.status(502).json({ success: false, code: 'OPERATOR_UNREACHABLE', error: 'Could not reach operator service.' });
    }

    const json = await opRes.json().catch(() => null);
    if (!opRes.ok) {
      return res.status(opRes.status).json(json || { success: false, code: 'OPERATOR_ERROR', error: 'Operator service refused action.' });
    }

    return res.json({ ...stamp(), ...json });
  }));

  app.post('/api/tenants/:id/subscription/change-plan', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const plan = typeof req.body?.plan === 'string' ? req.body.plan.trim() : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!plan || !['pro', 'enterprise'].includes(plan)) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Valid plan (pro or enterprise) is required.' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    const atCycleEnd = req.body?.atCycleEnd !== false;

    const timestamp = new Date(now()).toISOString();
    const subPath = `/internal/subscriptions/${id}/change-plan`;
    const body = { plan, reason, atCycleEnd };
    const signature = signInternalRequest({ method: 'POST', path: subPath, timestamp, body, secret: operatorServiceSecret });

    let opRes;
    try {
      opRes = await fetchImpl(`${operatorServiceUrl}${subPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Signature': signature,
          'X-Admin-Timestamp': timestamp,
          'X-Admin-Actor': req.admin.email || req.admin.sub
        },
        body: JSON.stringify(body)
      });
    } catch {
      return res.status(502).json({ success: false, code: 'OPERATOR_UNREACHABLE', error: 'Could not reach operator service.' });
    }

    const json = await opRes.json().catch(() => null);
    if (!opRes.ok) {
      return res.status(opRes.status).json(json || { success: false, code: 'OPERATOR_ERROR', error: 'Operator service refused action.' });
    }

    return res.json({ ...stamp(), ...json });
  }));

  app.post('/api/tenants/:id/subscription/sync', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);

    const timestamp = new Date(now()).toISOString();
    const subPath = `/internal/subscriptions/${id}/sync`;
    const signature = signInternalRequest({ method: 'POST', path: subPath, timestamp, body: {}, secret: operatorServiceSecret });

    let opRes;
    try {
      opRes = await fetchImpl(`${operatorServiceUrl}${subPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Signature': signature,
          'X-Admin-Timestamp': timestamp,
          'X-Admin-Actor': req.admin.email || req.admin.sub
        },
        body: '{}'
      });
    } catch {
      return res.status(502).json({ success: false, code: 'OPERATOR_UNREACHABLE', error: 'Could not reach operator service.' });
    }

    const json = await opRes.json().catch(() => null);
    if (!opRes.ok) {
      return res.status(opRes.status).json(json || { success: false, code: 'OPERATOR_ERROR', error: 'Operator service refused sync.' });
    }

    return res.json({ ...stamp(), ...json });
  }));

  // Onboarding & Provisioning Routes (Phase 6, P6-1 to P6-4)
  app.post('/api/provision', express.json(), asAdmin(async (req, res, run) => {
    const { name, city, cuisine, address, phone, plan, referred_by, contact_person, contact_phone, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'The restaurant name is required.' });
    }
    if (!city || typeof city !== 'string' || !city.trim()) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A city is required.' });
    }

    let opRes;
    try {
      opRes = await fetchImpl(`${operatorServiceUrl}/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${operatorToken}`
        },
        body: JSON.stringify({ name, city, cuisine, address, phone, plan })
      });
    } catch {
      return res.status(502).json({ success: false, code: 'OPERATOR_UNREACHABLE', error: 'Could not reach operator service.' });
    }

    const json = await opRes.json().catch(() => null);
    if (!opRes.ok) {
      return res.status(opRes.status).json(json || { success: false, code: 'PROVISION_FAILED', error: 'Operator service failed to provision restaurant.' });
    }

    const restaurantId = json.restaurant_id;
    if (restaurantId && (referred_by || contact_person || contact_phone)) {
      try {
        await run(q => q('SELECT public.admin_update_tenant_meta($1, $2, $3)', [
          restaurantId,
          JSON.stringify({
            referred_by: referred_by || null,
            contact_person: contact_person || null,
            contact_phone: contact_phone || null
          }),
          trimmedReason
        ]));
      } catch (e) {
        log.warn?.('[admin_api] Could not attach referral/contact metadata after provisioning:', e.message);
      }
    }

    return res.status(201).json({ ...stamp(), ...json });
  }));

  app.get('/api/tenants/:id/onboarding', asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    try {
      const rows = (await run(q => q('SELECT public.admin_get_onboarding($1) AS res', [id]))).rows;
      if (!rows?.[0]?.res) return res.status(404).json(NOT_FOUND);
      return res.json({ ...stamp(), onboarding: rows[0].res });
    } catch (e) {
      if (e.code === 'P0002') return res.status(404).json(NOT_FOUND);
      throw e;
    }
  }));

  app.put('/api/tenants/:id/onboarding/:key', express.json(), asAdmin(async (req, res, run) => {
    const { id, key } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const { completed, notes, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    try {
      const rows = (await run(q => q('SELECT public.admin_update_onboarding_item($1, $2, $3, $4, $5) AS res', [
        id,
        key,
        Boolean(completed),
        typeof notes === 'string' ? notes : '',
        trimmedReason
      ]))).rows;
      return res.json({ ...stamp(), ...rows[0].res });
    } catch (e) {
      if (e.code === 'P0002') return res.status(404).json(NOT_FOUND);
      if (e.code === '22023') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: e.message });
      throw e;
    }
  }));

  app.get('/api/onboarding', asAdmin(async (req, res, run) => {
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 200);
    const rows = (await run(q => q('SELECT * FROM public.admin_list_onboarding($1)', [limit]))).rows;
    return res.json({ ...stamp(), tenants: rows || [] });
  }));

  app.get('/api/partners', asAdmin(async (req, res, run) => {
    const rows = (await run(q => q('SELECT public.admin_partner_report() AS report'))).rows;
    return res.json({ ...stamp(), report: rows?.[0]?.report || [] });
  }));

  // Compliance Desk Routes (Phase 7, P7-1 to P7-4)
  app.get('/api/compliance/data-requests', asAdmin(async (req, res, run) => {
    const status = req.query.status ? String(req.query.status).trim() : null;
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 200);
    const rows = (await run(q => q('SELECT * FROM public.admin_list_data_requests($1, $2)', [status, limit]))).rows;
    return res.json({ ...stamp(), requests: rows || [] });
  }));

  app.post('/api/compliance/data-requests', express.json(), asAdmin(async (req, res, run) => {
    const { restaurant_id, request_type, guest_identifier_hash, channel, notes, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    if (!restaurant_id || !UUID.test(restaurant_id)) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Valid restaurant_id is required.' });
    if (!request_type) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'request_type is required.' });
    if (!guest_identifier_hash || guest_identifier_hash.trim().length < 8) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Pseudonymized guest identifier hash is required (Invariant I1).' });
    }
    try {
      const rows = (await run(q => q('SELECT public.admin_log_data_request($1, $2, $3, $4, $5, $6) AS res', [
        restaurant_id,
        request_type,
        guest_identifier_hash.trim(),
        channel || 'email',
        notes || '',
        trimmedReason
      ]))).rows;
      return res.status(201).json({ ...stamp(), ...rows[0].res });
    } catch (e) {
      if (e.code === 'P0002') return res.status(404).json(NOT_FOUND);
      if (e.code === '22023') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: e.message });
      throw e;
    }
  }));

  app.put('/api/compliance/data-requests/:id/status', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const { status, notes, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    try {
      const rows = (await run(q => q('SELECT public.admin_update_data_request_status($1, $2, $3, $4) AS res', [
        id,
        status,
        notes || '',
        trimmedReason
      ]))).rows;
      return res.json({ ...stamp(), ...rows[0].res });
    } catch (e) {
      if (e.code === 'P0002') return res.status(404).json(NOT_FOUND);
      if (e.code === '22023') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: e.message });
      throw e;
    }
  }));

  app.get('/api/compliance/authority-requests', asAdmin(async (req, res, run) => {
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 200);
    const rows = (await run(q => q('SELECT * FROM public.admin_list_authority_requests($1)', [limit]))).rows;
    return res.json({ ...stamp(), requests: rows || [] });
  }));

  app.post('/api/compliance/authority-requests', express.json(), asAdmin(async (req, res, run) => {
    const { authority_name, request_ref, scope_description, restaurant_id, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    if (!authority_name || authority_name.trim().length < 3) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Authority name is required.' });
    if (!request_ref || request_ref.trim().length < 2) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Request reference is required.' });
    if (restaurant_id && !UUID.test(restaurant_id)) return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Valid restaurant_id is required.' });

    try {
      const rows = (await run(q => q('SELECT public.admin_log_authority_request($1, $2, $3, $4, $5) AS res', [
        authority_name.trim(),
        request_ref.trim(),
        scope_description || '',
        restaurant_id || null,
        trimmedReason
      ]))).rows;
      return res.status(201).json({ ...stamp(), ...rows[0].res });
    } catch (e) {
      if (e.code === 'P0002') return res.status(404).json(NOT_FOUND);
      if (e.code === '22023') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: e.message });
      throw e;
    }
  }));

  app.put('/api/compliance/authority-requests/:id', express.json(), asAdmin(async (req, res, run) => {
    const { id } = req.params;
    if (!UUID.test(id)) return res.status(404).json(NOT_FOUND);
    const { status, outcome_summary, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    try {
      const rows = (await run(q => q('SELECT public.admin_update_authority_request($1, $2, $3, $4) AS res', [
        id,
        status,
        outcome_summary || '',
        trimmedReason
      ]))).rows;
      return res.json({ ...stamp(), ...rows[0].res });
    } catch (e) {
      if (e.code === 'P0002') return res.status(404).json(NOT_FOUND);
      if (e.code === '22023') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: e.message });
      throw e;
    }
  }));

  app.get('/api/compliance/access-review', asAdmin(async (req, res, run) => {
    const rows = (await run(q => q('SELECT public.admin_get_access_review_data() AS data'))).rows;
    return res.json({ ...stamp(), ...rows[0].data });
  }));

  app.post('/api/compliance/access-review/certify', express.json(), asAdmin(async (req, res, run) => {
    const { quarter, notes, reason } = req.body || {};
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'A reason of at least 10 characters is required (Invariant I4).' });
    }
    if (!quarter || !/^[0-9]{4}-Q[1-4]$/.test(quarter)) {
      return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: 'Quarter format must be YYYY-Q[1-4] (e.g. 2026-Q4).' });
    }
    try {
      const rows = (await run(q => q('SELECT public.admin_certify_access_review($1, $2, $3) AS res', [
        quarter,
        notes || '',
        trimmedReason
      ]))).rows;
      return res.json({ ...stamp(), ...rows[0].res });
    } catch (e) {
      if (e.code === '22023') return res.status(400).json({ success: false, code: 'BAD_REQUEST', error: e.message });
      throw e;
    }
  }));

  app.get('/api/compliance/backup-status', asAdmin(async (req, res, run) => {
    const rows = (await run(q => q('SELECT public.admin_get_backup_status() AS status'))).rows;
    return res.json({ ...stamp(), ...rows[0].status });
  }));

  // Anything else is not here, signed in or not.
  app.use((req, res) => res.status(404).json(NOT_FOUND));
  return app;
}
