import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALERT_RULES,
  ALERT_SEVERITIES,
  isInServiceHours,
  isQuietHours,
  evaluateTenantAlerts,
  shouldNotifyAlert
} from '../../common/alertEngine.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

test('isInServiceHours correctly detects active and inactive hours', () => {
  // Service hours: 11:00 to 23:00
  const hours = { open: '11:00', close: '23:00', days: [1, 2, 3, 4, 5, 6, 0] };
  
  // At 14:30 (2:30 PM) -> inside
  const inside = new Date('2026-10-27T14:30:00+05:30').getTime();
  assert.equal(isInServiceHours(inside, hours).inService, true);

  // At 04:00 (4:00 AM) -> outside
  const outside = new Date('2026-10-27T04:00:00+05:30').getTime();
  assert.equal(isInServiceHours(outside, hours).inService, false);

  // Missing config flagged
  assert.equal(isInServiceHours(inside, null).missingConfig, true);
  assert.equal(isInServiceHours(inside, {}).missingConfig, true);

  // Overnight shift: 18:00 to 02:00
  const overnight = { open: '18:00', close: '02:00', days: [1, 2, 3, 4, 5, 6, 0] };
  const lateNight = new Date('2026-10-27T01:30:00+05:30').getTime();
  assert.equal(isInServiceHours(lateNight, overnight).inService, true);
  const morning = new Date('2026-10-27T10:00:00+05:30').getTime();
  assert.equal(isInServiceHours(morning, overnight).inService, false);
});

test('isQuietHours detects overnight hours (22:00 to 08:00)', () => {
  const night = new Date('2026-10-27T23:30:00+05:30').getTime();
  assert.equal(isQuietHours(night), true);

  const earlyMorning = new Date('2026-10-27T06:00:00+05:30').getTime();
  assert.equal(isQuietHours(earlyMorning), true);

  const midday = new Date('2026-10-27T13:00:00+05:30').getTime();
  assert.equal(isQuietHours(midday), false);
});

test('evaluateTenantAlerts: orders_shelved fires P1 alert even if cancelled', () => {
  const now = Date.now();
  const tenant = {
    id: 'rest-1',
    name: 'Spice Bistro',
    plan_status: 'cancelled',
    hub_quarantined: 4
  };

  const alerts = evaluateTenantAlerts(tenant, now);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].rule, ALERT_RULES.ORDERS_SHELVED);
  assert.equal(alerts[0].severity, ALERT_SEVERITIES.P1);
  assert.equal(alerts[0].dedupeKey, 'orders_shelved:rest-1');
  assert.match(alerts[0].message, /4 orders were shelved/);
});

test('evaluateTenantAlerts: hub_silent_service fires P1 inside service hours', () => {
  const now = new Date('2026-10-27T14:00:00+05:30').getTime();
  const tenant = {
    id: 'rest-2',
    name: 'Curry Leaf',
    plan_status: 'active',
    hub_seen_at: new Date(now - 20 * MIN).toISOString(),
    service_hours: { open: '11:00', close: '23:00', days: [0, 1, 2, 3, 4, 5, 6] }
  };

  const alerts = evaluateTenantAlerts(tenant, now);
  const p1 = alerts.find(a => a.rule === ALERT_RULES.HUB_SILENT_SERVICE);
  assert.ok(p1);
  assert.equal(p1.severity, ALERT_SEVERITIES.P1);
  assert.match(p1.message, /not reported for 20 minutes during active service/);
});

test('evaluateTenantAlerts: a hub that has never reported is not silent, so nobody is alerted about it', () => {
  const now = new Date('2026-10-27T14:00:00+05:30').getTime();
  const tenant = { id: 'rest-new', name: 'Just Onboarded', plan_status: 'trialing', hub_seen_at: null, service_hours: { open: '00:00', close: '23:59' } };
  assert.deepEqual(evaluateTenantAlerts(tenant, now), []);
});

test('evaluateTenantAlerts: flags service_hours_missing when silent with no service hours', () => {
  const now = new Date('2026-10-27T14:00:00+05:30').getTime();
  const tenant = {
    id: 'rest-3',
    name: 'Bombay Chai',
    plan_status: 'active',
    hub_seen_at: new Date(now - 20 * MIN).toISOString()
  };

  const alerts = evaluateTenantAlerts(tenant, now);
  const missing = alerts.find(a => a.dedupeKey.startsWith('service_hours_missing:'));
  assert.ok(missing);
  assert.equal(missing.severity, ALERT_SEVERITIES.P2);
});

test('evaluateTenantAlerts: sync_backlog fires P2 when queued >= 50', () => {
  const now = Date.now();
  const tenant = {
    id: 'rest-4',
    name: 'Dosa Plaza',
    plan_status: 'active',
    hub_seen_at: new Date(now - 2 * MIN).toISOString(),
    hub_queued: 68
  };

  const alerts = evaluateTenantAlerts(tenant, now);
  const backlog = alerts.find(a => a.rule === ALERT_RULES.SYNC_BACKLOG);
  assert.ok(backlog);
  assert.equal(backlog.severity, ALERT_SEVERITIES.P2);
  assert.match(backlog.message, /68 bills are waiting/);
});

test('evaluateTenantAlerts: payment_past_due fires P2', () => {
  const now = Date.now();
  const tenant = {
    id: 'rest-5',
    name: 'Biryani Hub',
    plan_status: 'past_due'
  };

  const alerts = evaluateTenantAlerts(tenant, now);
  const overdue = alerts.find(a => a.rule === ALERT_RULES.PAYMENT_PAST_DUE);
  assert.ok(overdue);
  assert.equal(overdue.severity, ALERT_SEVERITIES.P2);
});

test('shouldNotifyAlert respects quiet hours for P2, pages P1 always, and escalates', () => {
  const night = new Date('2026-10-27T23:30:00+05:30').getTime();

  // P2 during night: suppressed
  const p2Alert = { severity: ALERT_SEVERITIES.P2, status: 'open', escalation_level: 0, last_notified_at: null };
  assert.equal(shouldNotifyAlert(p2Alert, night).shouldNotify, false);

  // P1 during night: NOT suppressed
  const p1Alert = { severity: ALERT_SEVERITIES.P1, status: 'open', escalation_level: 0, last_notified_at: null };
  const n1 = shouldNotifyAlert(p1Alert, night);
  assert.equal(n1.shouldNotify, true);
  assert.equal(n1.reason, 'initial_notification');

  // Escalation after 10 minutes
  const unackedAlert = {
    severity: ALERT_SEVERITIES.P1,
    status: 'open',
    escalation_level: 0,
    last_notified_at: new Date(night - 11 * MIN).toISOString()
  };
  const n2 = shouldNotifyAlert(unackedAlert, night);
  assert.equal(n2.shouldNotify, true);
  assert.equal(n2.level, 1);
  assert.equal(n2.reason, 'escalation');

  // Max escalation reached
  const maxAlert = {
    severity: ALERT_SEVERITIES.P1,
    status: 'open',
    escalation_level: 3,
    last_notified_at: new Date(night - 11 * MIN).toISOString()
  };
  assert.equal(shouldNotifyAlert(maxAlert, night).shouldNotify, false);
});
