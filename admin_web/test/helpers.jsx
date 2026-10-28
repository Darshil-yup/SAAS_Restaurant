import { vi } from 'vitest';
import { AdminApiError } from '../src/lib/api.js';
import { AuthError } from '../src/lib/auth.js';

// Fixtures and fakes for the console's page tests. The real API is tested in hub_server/test/adminApi.test.mjs and the real auth library is
// replaced by an adapter, so what these tests are about is what a person sees and does.

export const MIN = 60 * 1000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const NOW = Date.parse('2026-10-26T10:00:00.000Z');
export const iso = ms => new Date(NOW + ms).toISOString();

export const hub = (over = {}) => ({
  state: 'live', seen_at: iso(-2 * MIN), reported_at: iso(-2 * MIN), started_at: iso(-5 * HOUR), version: '1.0.0',
  queued: 0, quarantined: 0, last_synced_at: iso(-3 * MIN), devices: 3, waiters: 5, ...over
});

export const tenant = (id, name, over = {}) => ({
  id, name, slug: name.toLowerCase().replace(/\W+/g, '-'), city: 'Nagpur', phone: '9822012345', plan: 'pro', plan_status: 'active',
  trial_ends_at: null, current_period_end: iso(20 * DAY), created_at: iso(-90 * DAY),
  subscription: { status: 'active', plan: 'pro', plan_change_to: null, cancel_requested_at: null, period_end: iso(20 * DAY), last_event_at: iso(-10 * DAY) },
  hub: hub(), activity: { last_invoice_at: iso(-20 * MIN), invoices_7d: 140 }, attention: [], severity: null, ...over
});

export const A_ID = 'a0a0a0a0-0000-4000-8000-000000000001';
export const B_ID = 'b0b0b0b0-0000-4000-8000-000000000002';

export function fleetPayload(over = {}) {
  const a = tenant(A_ID, 'Spice Route', {
    plan_status: 'past_due', severity: 'high',
    attention: [{ code: 'past_due', severity: 'high', message: 'Payment is overdue.' }]
  });
  const b = tenant(B_ID, 'Chai Corner');
  return {
    success: true,
    generated_at: iso(0),
    truncated: false,
    summary: {
      tenants: 2,
      by_status: { active: 1, trialing: 0, past_due: 1, suspended: 0, cancelled: 0, other: 0 },
      by_plan: { starter: 0, pro: 2, enterprise: 0, other: 0 },
      hubs: { live: 2, quiet: 0, silent: 0, never: 0 },
      attention: { high: 1, medium: 0 }
    },
    attention: [{ restaurant_id: A_ID, name: 'Spice Route', code: 'past_due', severity: 'high', message: 'Payment is overdue.' }],
    tenants: [a, b],
    events: [{ id: 'e1', restaurant_id: A_ID, restaurant_name: 'Spice Route', razorpay_subscription_id: 'sub_1', event: 'subscription.halted', applied_plan_status: 'past_due', received_at: iso(-3 * HOUR) }],
    ...over
  };
}

export const tenantPayload = (id = A_ID, name = 'Spice Route') => ({
  success: true,
  generated_at: iso(0),
  tenant: tenant(id, name),
  subscriptions: [{ razorpay_subscription_id: 'sub_1', status: 'active', plan: 'pro', plan_change_to: null, cancel_requested_at: null, current_start: iso(-30 * DAY), current_end: iso(20 * DAY), last_event_at: iso(-10 * DAY), created_at: iso(-90 * DAY) }],
  events: []
});

export const auditEvent = (id, over = {}) => ({
  id, restaurant_id: A_ID, restaurant_name: 'Spice Route', occurred_at: iso(-id * MIN), source: 'razorpay', type: 'subscription.halted',
  actor_type: 'webhook', actor_id: null, actor_email: null, request_id: null, payload: { applied_plan_status: 'past_due' }, chain_seq: id, row_hash: 'a'.repeat(64), ...over
});

export const auditPayload = (events, over = {}) => ({
  success: true, generated_at: iso(0), events, next_before: null, ...over
});

export const ME = { success: true, generated_at: iso(0), user: { id: 'f1', email: 'aman@example.test', display_name: 'Aman', role: 'founder' } };

/** A fake of the API client: every method is a mock, with sensible good answers that a test can replace. */
export function fakeApi(over = {}) {
  const notesStore = [
    {
      id: 'note-1',
      restaurant_id: A_ID,
      author_id: 'admin-1',
      author_email: 'aman@example.test',
      body: 'Onboarding call scheduled with owner next Tuesday.',
      pinned: true,
      created_at: iso(-2 * DAY)
    }
  ];
  return {
    me: vi.fn(async () => ME),
    recordSession: vi.fn(async () => ({ success: true, generated_at: iso(0), event_id: 7 })),
    fleet: vi.fn(async () => fleetPayload()),
    tenant: vi.fn(async (id) => tenantPayload(id, id === B_ID ? 'Chai Corner' : 'Spice Route')),
    timeline: vi.fn(async (id) => ({
      success: true,
      generated_at: iso(0),
      timeline: [
        {
          seq: 1,
          occurred_at: iso(-5 * MIN),
          source: 'hub',
          type: 'alert_opened',
          actor_type: 'system',
          actor_email: null,
          request_id: 'req-1',
          payload: { rule: 'orders_shelved', severity: 'P1', title: 'Shelved orders', message: '4 orders shelved' },
          row_hash: '1'.repeat(64)
        }
      ],
      next_before_seq: null
    })),
    alerts: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      alerts: [
        {
          id: 'alt-1',
          restaurant_id: A_ID,
          restaurant_name: 'Spice Route',
          rule: 'orders_shelved',
          severity: 'P1',
          status: 'open',
          title: 'Shelved orders',
          message: '4 orders shelved in hub quarantine',
          details: { count: 4 },
          opened_at: iso(-10 * MIN),
          acked_at: null,
          acked_by_email: null,
          ack_note: null,
          resolved_at: null,
          resolved_by_email: null,
          resolve_reason: null
        }
      ]
    })),
    ackAlert: vi.fn(async (id, { note }) => ({ success: true, generated_at: iso(0), alert_id: id, status: 'acked' })),
    resolveAlert: vi.fn(async (id, { reason }) => ({ success: true, generated_at: iso(0), alert_id: id, status: 'resolved' })),
    extendTrial: vi.fn(async (id, { days, reason }) => ({ success: true, generated_at: iso(0), restaurant_id: id, event_id: 101, new_trial_ends_at: iso(days * DAY), previous_trial_ends_at: null })),
    setPlanStatus: vi.fn(async (id, { new_status, reason }) => ({ success: true, generated_at: iso(0), restaurant_id: id, event_id: 102, previous_status: 'active', new_status })),
    grantCompPlan: vi.fn(async (id, { plan, expires_at, reason }) => ({ success: true, generated_at: iso(0), restaurant_id: id, event_id: 103, override_id: 'ovr-1', plan, expires_at })),
    revokeCompPlan: vi.fn(async (id, { reason }) => ({ success: true, generated_at: iso(0), restaurant_id: id, event_id: 104, revoked_override_id: 'ovr-1' })),
    tenantNotes: vi.fn(async (id) => ({
      success: true,
      generated_at: iso(0),
      restaurant_id: id,
      notes: [...notesStore]
    })),
    addNote: vi.fn(async (id, { body, pinned }) => {
      const note = {
        id: `note-${notesStore.length + 1}`,
        restaurant_id: id,
        author_id: 'admin-1',
        author_email: 'aman@example.test',
        body,
        pinned: Boolean(pinned),
        created_at: iso(0)
      };
      if (pinned) {
        notesStore.unshift(note);
      } else {
        notesStore.push(note);
      }
      return {
        success: true,
        generated_at: iso(0),
        restaurant_id: id,
        event_id: 105,
        note
      };
    }),
    tenantDetail: vi.fn(async (id) => ({
      success: true,
      generated_at: iso(0),
      restaurant_id: id,
      plan_override: null,
      meta: { timezone: 'Asia/Kolkata', contact_phone: '9822012345' }
    })),
    updateTenantMeta: vi.fn(async (id, meta) => ({ success: true, generated_at: iso(0), restaurant_id: id, event_id: 106, meta })),
    sendCommand: vi.fn(async (id, { command, payload, reason }) => ({
      success: true,
      generated_at: iso(0),
      restaurant_id: id,
      command_id: 'cmd-new',
      event_id: 201,
      status: 'requested'
    })),
    listCommands: vi.fn(async (id, { status } = {}) => ({
      success: true,
      generated_at: iso(0),
      restaurant_id: id,
      commands: [
        {
          id: 'cmd-1',
          restaurant_id: id,
          command: 'force_resync',
          status: 'acked',
          payload: {},
          result: { ok: true, queued: 0 },
          requested_at: iso(-30 * MIN),
          delivered_at: iso(-29 * MIN),
          acked_at: iso(-28 * MIN),
          expires_at: iso(30 * MIN),
          reason: 'Manual flush requested by operator',
          requested_by_email: 'aman@example.test'
        },
        {
          id: 'cmd-2',
          restaurant_id: id,
          command: 'request_diagnostics',
          status: 'acked',
          payload: {},
          result: {
            ok: true,
            diagnostics: {
              collected_at: iso(-10 * MIN),
              environment: { hub_version: '1.2.0', uptime_seconds: 3600, node_version: 'v20.10.0', platform: 'win32' },
              sync: { queued: 0, quarantined: 0 },
              floor: { active_devices: 3, active_waiters: 4 },
              recent_logs: ['Server listening on port 4000', 'Cloud sync connected']
            }
          },
          requested_at: iso(-15 * MIN),
          delivered_at: iso(-14 * MIN),
          acked_at: iso(-10 * MIN),
          expires_at: iso(23 * HOUR),
          reason: 'Routine health check diagnostic',
          requested_by_email: 'aman@example.test'
        }
      ]
    })),
    audit: vi.fn(async () => auditPayload([auditEvent(3), auditEvent(2), auditEvent(1)])),
    auditCsv: vi.fn(async () => ({ blob: new Blob(['x']), filename: 'kullina-audit-2026-10-26.csv' })),
    verify: vi.fn(async (restaurant) => ({ success: true, generated_at: iso(0), restaurant_id: restaurant ?? null, ok: true, checked: 12, broken_at: null, reason: null })),
    billingMetrics: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      metrics: {
        mrr_inr: 4998,
        arr_inr: 59976,
        active_count: 2,
        trialing_count: 1,
        past_due_count: 1,
        suspended_count: 0,
        cancelled_count: 0,
        comped_count: 0,
        paid_active_count: 2,
        churn_rate_pct: 0.0,
        conversion_rate_pct: 66.7,
        definitions: {
          mrr: 'Sum of active paid Pro (Rs 2,499/mo) and Enterprise (Rs 5,999/mo) subscriptions, excluding active comp overrides.',
          arr: 'Annualized Run Rate calculated as MRR * 12.',
          churn_rate: 'Percentage of paying tenant base that cancelled or halted subscription within the last 30 days: churned / (paid_active + churned) * 100.',
          conversion_rate: 'Percentage of completed trials that converted to a paid subscription: converted / total_matured_trials * 100.',
          dunning_grace_days: '7-day standard grace window before unserviced past_due subscription payments degrade hub capabilities to Starter tier.'
        }
      }
    })),
    dunningQueue: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      dunning: [
        {
          restaurant_id: A_ID,
          restaurant_name: 'Spice Route',
          plan: 'pro',
          plan_status: 'past_due',
          current_period_end: iso(-4 * DAY),
          days_in_grace: 4,
          grace_period_days: 7,
          in_grace: true,
          last_payment_event: 'subscription.payment.failed',
          last_event_at: iso(-4 * DAY),
          next_action: 'Manual follow-up required (grace expiring)',
          contact_person: 'Ramesh Sharma',
          contact_phone: '+919822012345'
        }
      ]
    })),
    cancelSubscription: vi.fn(async (id, { reason }) => ({ success: true, generated_at: iso(0), restaurant_id: id, subscription: { status: 'cancelled' } })),
    changePlan: vi.fn(async (id, { plan, reason }) => ({ success: true, generated_at: iso(0), restaurant_id: id, subscription: { plan_change_to: plan } })),
    syncSubscription: vi.fn(async (id) => ({ success: true, generated_at: iso(0), restaurant_id: id, subscription: { status: 'active' } })),
    provisionTenant: vi.fn(async (data) => ({
      success: true,
      generated_at: iso(0),
      restaurant_id: 'rest-new-prov',
      pairing_code: 'NEW-9999',
      slug: 'new-bistro',
      trial_ends_at: iso(14 * DAY),
      hub_provisioning_secret: '0123456789abcdef0123456789abcdef0123456789abcdef',
      next_steps: [
        'Put HUB_PROVISIONING_SECRET=... in .env file',
        'Pair hub with code NEW-9999'
      ]
    })),
    getOnboarding: vi.fn(async (id) => ({
      success: true,
      generated_at: iso(0),
      onboarding: {
        restaurant_id: id,
        restaurant_name: id === B_ID ? 'Chai Corner' : 'Spice Route',
        plan: 'pro',
        plan_status: 'active',
        referred_by: 'Zomato West Reseller',
        contact_person: 'Ramesh Sharma',
        contact_phone: '+919822012345',
        completed_count: 5,
        total_count: 8,
        ready_for_golive: false,
        hub: {
          state: 'online',
          version: '1.2.0',
          seen_at: iso(-5 * MIN),
          reported_at: iso(-5 * MIN),
          devices_count: 4,
          waiters_count: 5
        },
        checklist: {
          hub_installed: { completed: true, notes: 'NUC active on 192.168.1.100' },
          pairing_done: { completed: true, notes: '4 tablets paired' },
          menu_imported: { completed: true, notes: '52 items' },
          printers_mapped: { completed: true, notes: 'Main kitchen TSP100 mapped' },
          gst_verified: { completed: true, notes: '27AAAAA0000A1Z5' },
          test_bill_settled: { completed: false, notes: '' },
          staff_invited: { completed: false, notes: '' },
          owner_trained: { completed: false, notes: '' }
        }
      }
    })),
    updateOnboardingItem: vi.fn(async (id, key, { completed, notes, reason }) => ({
      success: true,
      generated_at: iso(0),
      restaurant_id: id,
      event_id: 301,
      key,
      item: { completed, notes, updated_at: iso(0), updated_by: 'admin-1' }
    })),
    listOnboarding: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      tenants: [
        {
          restaurant_id: A_ID,
          restaurant_name: 'Spice Route',
          plan: 'pro',
          plan_status: 'active',
          referred_by: 'Zomato West Reseller',
          completed_count: 5,
          total_count: 8,
          ready_for_golive: false,
          hub_state: 'online',
          hub_seen_at: iso(-5 * MIN),
          created_at: iso(-10 * DAY)
        },
        {
          restaurant_id: B_ID,
          restaurant_name: 'Chai Corner',
          plan: 'starter',
          plan_status: 'trialing',
          referred_by: null,
          completed_count: 8,
          total_count: 8,
          ready_for_golive: true,
          hub_state: 'online',
          hub_seen_at: iso(-2 * MIN),
          created_at: iso(-30 * DAY)
        }
      ]
    })),
    partnerReport: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      report: [
        {
          partner_name: 'Zomato West Reseller',
          total_referrals: 3,
          active_tenants: 2,
          trialing_tenants: 1,
          past_due_tenants: 0,
          mrr_inr: 4998,
          tenants: [
            { restaurant_id: A_ID, name: 'Spice Route', plan: 'pro', plan_status: 'active' }
          ]
        },
        {
          partner_name: 'Direct / Organic',
          total_referrals: 5,
          active_tenants: 3,
          trialing_tenants: 2,
          past_due_tenants: 1,
          mrr_inr: 8498,
          tenants: []
        }
      ]
    })),
    listDataRequests: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      requests: [
        {
          id: 'dr-001',
          restaurant_id: A_ID,
          restaurant_name: 'Spice Route',
          request_type: 'erasure',
          guest_identifier_hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          channel: 'email',
          status: 'received',
          received_at: iso(-5 * DAY),
          due_at: iso(25 * DAY),
          completed_at: null,
          notes: 'Customer asked for removal under DPDP Act.',
          handled_by: 'f1',
          days_remaining: 25,
          breached: false
        }
      ]
    })),
    logDataRequest: vi.fn(async (body) => ({
      success: true,
      request_id: 'dr-002',
      due_at: iso(30 * DAY)
    })),
    updateDataRequestStatus: vi.fn(async (id, body) => ({
      success: true,
      status: body.status,
      completed_at: body.status === 'completed' ? iso(0) : null
    })),
    listAuthorityRequests: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      requests: [
        {
          id: 'ar-001',
          restaurant_id: A_ID,
          restaurant_name: 'Spice Route',
          authority_name: 'State Tax Enforcement Division',
          request_ref: 'STED/INV/2026/884',
          scope_description: 'GSTR-3B audit trail for Q2 2026',
          status: 'received',
          received_at: iso(-2 * DAY),
          handled_by: 'f1',
          outcome_summary: null
        }
      ]
    })),
    logAuthorityRequest: vi.fn(async (body) => ({
      success: true,
      request_id: 'ar-002'
    })),
    updateAuthorityRequest: vi.fn(async (id, body) => ({
      success: true,
      status: body.status || 'counsel_cleared'
    })),
    getAccessReviewData: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      admins: [
        {
          user_id: 'f1',
          email: 'aman@example.test',
          display_name: 'Aman',
          role: 'founder',
          active: true,
          last_signin_at: iso(-2 * HOUR),
          signins_90d: 42
        },
        {
          user_id: 'f2',
          email: 'rohit@example.test',
          display_name: 'Rohit',
          role: 'support',
          active: true,
          last_signin_at: iso(-1 * DAY),
          signins_90d: 18
        }
      ],
      past_reviews: [
        {
          id: 'cr-001',
          quarter: '2026-Q3',
          certified_at: iso(-30 * DAY),
          certified_by: 'Aman (aman@example.test)',
          active_admins_count: 2,
          notes: 'All admins verified active and using hardware TOTP.'
        }
      ]
    })),
    certifyAccessReview: vi.fn(async (body) => ({
      success: true,
      quarter: body.quarter,
      certified_at: iso(0)
    })),
    getBackupStatus: vi.fn(async () => ({
      success: true,
      generated_at: iso(0),
      cloud_database: {
        point_in_time_recovery: 'enabled',
        wal_archiving: 'active',
        retention_days: 7,
        daily_physical_backup: 'automated_0200_utc',
        replication_mode: 'managed_cloud_standby'
      },
      hub_fleet_persistence: {
        total_hubs_tracked: 2,
        online_hubs: 2,
        hubs_with_pending_queue: 0,
        total_queued_items: 0,
        total_quarantined_items: 0
      },
      unmonitored_aspects: [
        'Host-level NVMe SMART hardware wear metrics are unmonitored by cloud database role',
        'Local restaurant offline SQLite / JSON backup copy verification requires on-site hub diagnostics'
      ]
    })),
    ...over
  };
}

/** A fake of the auth adapter. `start` is the state it begins in; `emit` pushes a change the way Supabase would. */
export function fakeAuth(start = { status: 'signed_out' }, over = {}) {
  let state = start;
  const listeners = new Set();
  const auth = {
    state: vi.fn(async () => state),
    signIn: vi.fn(async () => state),
    startEnrolment: vi.fn(async () => ({ factorId: 'factor-new', qr: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"/>', secret: 'JBSWY3DPEHPK3PXP' })),
    verifyEnrolment: vi.fn(async () => state),
    challenge: vi.fn(async () => state),
    token: vi.fn(async () => 'access-token'),
    signOut: vi.fn(async () => { state = { status: 'signed_out' }; }),
    onChange: vi.fn(cb => { listeners.add(cb); return () => listeners.delete(cb); }),
    set(next) { state = next; },
    emit(next) { state = next; listeners.forEach(cb => cb(next)); },
    ...over
  };
  return auth;
}

export const READY = { status: 'ready', email: 'aman@example.test' };
export const apiError = (kind, message = 'Something went wrong.') => new AdminApiError(kind, message);
export const authError = (kind, message = 'That did not work.') => new AuthError(kind, message);
