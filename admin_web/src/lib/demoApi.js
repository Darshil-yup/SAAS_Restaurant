// Complete mock API for Founder Mode / Demo Sign-In
// Satisfies all contract shapes used by Console, FleetView, TenantView, BillingOps,
// OnboardingBoard, ComplianceDesk, AlertsInbox, AuditPage, TenantAdminActions, TenantCommands, TenantTimeline.

const NOW = Date.now();
const iso = (ms = 0) => new Date(NOW + ms).toISOString();

export const DEMO_USER = {
  user: { id: 'demo-founder-1', email: 'founder@kullina.local', display_name: 'Founder' },
  role: 'founder',
  name: 'Founder'
};

const DEMO_TENANTS = [
  {
    id: 't-mejwani',
    name: 'Hotel Mejwani',
    slug: 'hotel-mejwani',
    city: 'Mumbai',
    phone: '9822012345',
    plan: 'pro',
    plan_status: 'active',
    trial_ends_at: null,
    current_period_end: iso(30 * 86400000),
    created_at: iso(-90 * 86400000),
    subscription: {
      status: 'active',
      plan: 'pro',
      plan_change_to: null,
      cancel_requested_at: null,
      period_end: iso(30 * 86400000),
      last_event_at: iso(-5 * 86400000)
    },
    hub: {
      state: 'live',
      seen_at: iso(-60000),
      reported_at: iso(-60000),
      started_at: iso(-86400000),
      version: '1.0.0',
      queued: 0,
      quarantined: 0,
      last_synced_at: iso(-120000),
      devices: 3,
      waiters: 4
    },
    activity: {
      last_invoice_at: iso(-300000),
      invoices_7d: 142
    },
    attention: [],
    severity: null
  },
  {
    id: 't-bijlee',
    name: 'Bijlee Bites',
    slug: 'bijlee-bites',
    city: 'Pune',
    phone: '9876543210',
    plan: 'starter',
    plan_status: 'active',
    trial_ends_at: null,
    current_period_end: iso(15 * 86400000),
    created_at: iso(-30 * 86400000),
    subscription: {
      status: 'active',
      plan: 'starter',
      plan_change_to: null,
      cancel_requested_at: null,
      period_end: iso(15 * 86400000),
      last_event_at: iso(-2 * 86400000)
    },
    hub: {
      state: 'live',
      seen_at: iso(-30000),
      reported_at: iso(-30000),
      started_at: iso(-43200000),
      version: '1.0.0',
      queued: 0,
      quarantined: 0,
      last_synced_at: iso(-60000),
      devices: 2,
      waiters: 2
    },
    activity: {
      last_invoice_at: iso(-120000),
      invoices_7d: 87
    },
    attention: [],
    severity: null
  }
];

export function createDemoApi() {
  const notes = [
    {
      id: 'demo-note-1',
      restaurant_id: 't-mejwani',
      author_id: 'demo-founder-1',
      author_email: 'founder@kullina.local',
      body: 'Verified KDS station routing and LAN printer connection.',
      pinned: true,
      created_at: iso(-86400000)
    }
  ];

  return {
    me: async () => ({ success: true, generated_at: iso(), ...DEMO_USER }),
    recordSession: async () => ({ success: true, generated_at: iso(), event_id: 1 }),
    fleet: async () => ({
      success: true,
      generated_at: iso(),
      truncated: false,
      summary: {
        tenants: DEMO_TENANTS.length,
        by_status: { active: 2, trialing: 0, past_due: 0, suspended: 0, cancelled: 0, other: 0 },
        by_plan: { starter: 1, pro: 1, enterprise: 0, other: 0 },
        hubs: { live: 2, quiet: 0, silent: 0, never: 0 },
        attention: { high: 0, medium: 0 }
      },
      attention: [],
      tenants: DEMO_TENANTS,
      events: []
    }),
    tenant: async (id) => {
      const match = DEMO_TENANTS.find(t => t.id === id) || DEMO_TENANTS[0];
      return {
        success: true,
        generated_at: iso(),
        tenant: match,
        subscriptions: [match.subscription],
        events: []
      };
    },
    timeline: async () => ({
      success: true,
      generated_at: iso(),
      timeline: [
        {
          seq: 1,
          occurred_at: iso(-300000),
          source: 'hub',
          type: 'hub_started',
          actor_type: 'system',
          actor_email: null,
          request_id: 'req-demo-1',
          payload: { hub_version: '1.0.0', platform: 'win32' },
          row_hash: '0'.repeat(64)
        }
      ],
      next_before_seq: null
    }),
    alerts: async () => ({
      success: true,
      generated_at: iso(),
      alerts: []
    }),
    ackAlert: async (id) => ({ success: true, generated_at: iso(), alert_id: id, status: 'acked' }),
    resolveAlert: async (id) => ({ success: true, generated_at: iso(), alert_id: id, status: 'resolved' }),
    extendTrial: async (id, { days }) => ({ success: true, generated_at: iso(), restaurant_id: id, new_trial_ends_at: iso(days * 86400000) }),
    setPlanStatus: async (id, { status }) => ({ success: true, generated_at: iso(), restaurant_id: id, new_status: status }),
    grantCompPlan: async (id, { plan, expires_at }) => ({ success: true, generated_at: iso(), restaurant_id: id, override_id: 'ovr-demo', plan, expires_at }),
    revokeCompPlan: async (id) => ({ success: true, generated_at: iso(), restaurant_id: id }),
    tenantNotes: async (id) => ({
      success: true,
      generated_at: iso(),
      restaurant_id: id,
      notes: notes.filter(n => n.restaurant_id === id)
    }),
    addNote: async (id, { body, pinned }) => {
      const n = { id: `note-${Date.now()}`, restaurant_id: id, author_id: 'demo-founder-1', author_email: 'founder@kullina.local', body, pinned: Boolean(pinned), created_at: iso() };
      notes.unshift(n);
      return { success: true, generated_at: iso(), note: n };
    },
    tenantDetail: async (id) => ({
      success: true,
      generated_at: iso(),
      restaurant_id: id,
      plan_override: null,
      meta: { timezone: 'Asia/Kolkata', contact_phone: '9822012345' }
    }),
    updateTenantMeta: async (id, { meta }) => ({ success: true, generated_at: iso(), restaurant_id: id, meta }),
    sendCommand: async (id) => ({ success: true, generated_at: iso(), restaurant_id: id, command_id: 'cmd-demo', status: 'requested' }),
    listCommands: async (id) => ({
      success: true,
      generated_at: iso(),
      restaurant_id: id,
      commands: [
        {
          id: 'cmd-demo-1',
          restaurant_id: id,
          command: 'request_diagnostics',
          status: 'acked',
          payload: {},
          result: { ok: true, diagnostics: { collected_at: iso(-60000), sync: { queued: 0 } } },
          requested_at: iso(-120000),
          delivered_at: iso(-90000),
          acked_at: iso(-60000),
          expires_at: iso(86400000),
          reason: 'Routine health check',
          requested_by_email: 'founder@kullina.local'
        }
      ]
    }),
    audit: async () => ({
      success: true,
      generated_at: iso(),
      events: [
        {
          id: 1,
          restaurant_id: 't-mejwani',
          restaurant_name: 'Hotel Mejwani',
          occurred_at: iso(-60000),
          source: 'admin',
          type: 'demo_session_created',
          actor_type: 'founder',
          actor_email: 'founder@kullina.local',
          request_id: 'req-init',
          payload: { mode: 'quick_demo' },
          chain_seq: 1,
          row_hash: '1'.repeat(64)
        }
      ],
      next_before: null
    }),
    verify: async () => ({ success: true, generated_at: iso(), ok: true, checked: 1, broken_at: null, reason: null }),
    auditCsv: async () => ({ blob: new Blob(['seq,type,occurred_at\n1,demo_session_created,' + iso()], { type: 'text/csv' }), filename: 'audit-demo.csv' }),
    billingMetrics: async () => ({
      success: true,
      generated_at: iso(),
      metrics: {
        mrr_inr: 4998,
        arr_inr: 59976,
        active_count: 2,
        trialing_count: 0,
        past_due_count: 0,
        suspended_count: 0,
        cancelled_count: 0,
        comped_count: 0,
        paid_active_count: 2,
        churn_rate_pct: 0.0,
        conversion_rate_pct: 100.0,
        definitions: {
          mrr: 'Monthly Recurring Revenue (INR)',
          arr: 'Annual Recurring Revenue (INR)',
          churn_rate: 'Churn rate (30 days)',
          conversion_rate: 'Conversion rate',
          dunning_grace_days: '7-day grace window'
        }
      }
    }),
    dunningQueue: async () => ({ success: true, generated_at: iso(), dunning: [] }),
    cancelSubscription: async (id) => ({ success: true, generated_at: iso(), restaurant_id: id }),
    changePlan: async (id, { plan }) => ({ success: true, generated_at: iso(), restaurant_id: id, plan }),
    syncSubscription: async (id) => ({ success: true, generated_at: iso(), restaurant_id: id }),
    provisionTenant: async (data) => ({ success: true, generated_at: iso(), restaurant_id: 't-new', ...data }),
    getOnboarding: async (id) => ({
      success: true,
      generated_at: iso(),
      restaurant_id: id,
      checklist: { hub_paired: true, menu_loaded: true, printer_tested: true, first_order_rung: true }
    }),
    updateOnboardingItem: async () => ({ success: true, generated_at: iso() }),
    listOnboarding: async () => ({
      success: true,
      generated_at: iso(),
      stages: { lead: [], setup: [], live: DEMO_TENANTS },
      metrics: { total_onboarding: 2, avg_days_to_live: 1.0 }
    }),
    partnerReport: async () => ({ success: true, generated_at: iso(), partners: [] }),
    listDataRequests: async () => ({ success: true, generated_at: iso(), requests: [] }),
    logDataRequest: async () => ({ success: true, generated_at: iso() }),
    updateDataRequestStatus: async () => ({ success: true, generated_at: iso() }),
    listAuthorityRequests: async () => ({ success: true, generated_at: iso(), requests: [] }),
    logAuthorityRequest: async () => ({ success: true, generated_at: iso() }),
    updateAuthorityRequest: async () => ({ success: true, generated_at: iso() }),
    getAccessReviewData: async () => ({ success: true, generated_at: iso(), certified: true, reviewers: ['founder@kullina.local'] }),
    certifyAccessReview: async () => ({ success: true, generated_at: iso() }),
    getBackupStatus: async () => ({ success: true, generated_at: iso(), last_backup_at: iso(-3600000), healthy: true })
  };
}
