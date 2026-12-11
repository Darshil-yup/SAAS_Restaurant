// Operational Alert Engine (§8 of docs/SUPER_ADMIN_BUILD_SHEET.md)
// Evaluates fleet health metrics, applies quiet-hours policy, deduplicates by key,
// and computes escalation levels. Zero DB dependencies (pure logic).

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const ALERT_RULES = Object.freeze({
  HUB_SILENT_SERVICE: 'hub_silent_service',
  HUB_SILENT_LONG: 'hub_silent_long',
  ORDERS_SHELVED: 'orders_shelved',
  SYNC_BACKLOG: 'sync_backlog',
  PAYMENT_PAST_DUE: 'payment_past_due',
  WEBHOOK_FAILURES: 'webhook_signature_failures',
  WORKER_STALE: 'alert_worker_stale',
  ADMIN_ANOMALY: 'admin_login_anomaly',
  MIGRATION_DRIFT: 'migration_drift'
});

export const ALERT_SEVERITIES = Object.freeze({
  P1: 'P1',
  P2: 'P2'
});

export const ALERT_CONFIG = Object.freeze({
  hubLiveTimeoutMs: 15 * MIN,      // 3 missed heartbeats (at 5 min cadence)
  hubSilentLongMs: 36 * HOUR,
  hubGoneMs: 7 * DAY,
  backlogThreshold: 50,
  escalationIntervalMs: 10 * MIN,  // re-escalate every 10 min up to 3 times
  maxEscalationLevel: 3,
  quietHours: {
    startHour: 22, // 10:00 PM
    endHour: 8     // 08:00 AM
  }
});

/**
 * Parse timestamp to milliseconds or null.
 */
function parseTime(val) {
  if (!val) return null;
  const t = val instanceof Date ? val.getTime() : Date.parse(val);
  return Number.isFinite(t) ? t : null;
}

/**
 * Check if the given date/time falls within quiet hours (default 22:00 to 08:00).
 */
export function isQuietHours(now = Date.now(), timeZone = 'Asia/Kolkata') {
  const date = new Date(now);
  // Get hour in target timezone
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    hour12: false
  }).format(date);
  const hour = parseInt(hourStr, 10);
  return hour >= ALERT_CONFIG.quietHours.startHour || hour < ALERT_CONFIG.quietHours.endHour;
}

/**
 * Check if a timestamp is within a tenant's active service hours.
 * Tenant service_hours format: { open: '11:00', close: '23:00', days: [0, 1, 2, 3, 4, 5, 6] }
 */
export function isInServiceHours(now, serviceHours, timeZone = 'Asia/Kolkata') {
  if (!serviceHours || !serviceHours.open || !serviceHours.close) {
    return { inService: false, missingConfig: true };
  }
  const date = new Date(now);
  const dayStr = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'narrow' }).format(date);
  const dayNum = date.getDay(); // 0 is Sunday

  if (Array.isArray(serviceHours.days) && !serviceHours.days.includes(dayNum)) {
    return { inService: false, missingConfig: false };
  }

  const timeStr = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date); // 'HH:mm'

  const [nowH, nowM] = timeStr.split(':').map(Number);
  const [openH, openM] = serviceHours.open.split(':').map(Number);
  const [closeH, closeM] = serviceHours.close.split(':').map(Number);

  const nowMinutes = nowH * 60 + nowM;
  const openMinutes = openH * 60 + openM;
  const closeMinutes = closeH * 60 + closeM;

  let inService = false;
  if (closeMinutes >= openMinutes) {
    // Normal day shift (e.g. 11:00 to 23:00)
    inService = nowMinutes >= openMinutes && nowMinutes <= closeMinutes;
  } else {
    // Overnight shift (e.g. 18:00 to 02:00)
    inService = nowMinutes >= openMinutes || nowMinutes <= closeMinutes;
  }

  return { inService, missingConfig: false };
}

/**
 * Evaluate alert conditions for a single tenant given current state row.
 * Returns array of active candidate alerts: { rule, severity, dedupeKey, title, message, details }.
 */
export function evaluateTenantAlerts(tenant, now = Date.now()) {
  const alerts = [];
  const restId = tenant.restaurant_id || tenant.id;
  const name = tenant.name || 'Restaurant';
  const stays = tenant.plan_status !== 'cancelled';

  // 1. Orders Shelved (P1)
  const shelved = Number(tenant.hub_quarantined || 0);
  if (shelved > 0) {
    alerts.push({
      rule: ALERT_RULES.ORDERS_SHELVED,
      severity: ALERT_SEVERITIES.P1,
      dedupeKey: `${ALERT_RULES.ORDERS_SHELVED}:${restId}`,
      title: 'Orders Shelved',
      message: `${shelved} order${shelved === 1 ? ' was' : 's were'} shelved at ${name} and have not reached the cloud.`,
      details: { shelved_count: shelved }
    });
  }

  // 2. Hub Silent During Service Hours (P1)
  const seenAt = parseTime(tenant.hub_seen_at);
  const quietMs = seenAt !== null ? now - seenAt : Infinity;
  // A hub that has never reported is not silent, it has not started: the console shows it as "never seen" and nobody is paged (docs/SUPER_ADMIN.md).
  const neverSeen = seenAt === null;
  const isSilent = !neverSeen && quietMs >= ALERT_CONFIG.hubLiveTimeoutMs;

  if (stays && isSilent) {
    const serviceCheck = isInServiceHours(now, tenant.service_hours);
    if (serviceCheck.missingConfig) {
      // Missing service hours configuration
      alerts.push({
        rule: ALERT_RULES.HUB_SILENT_LONG,
        severity: ALERT_SEVERITIES.P2,
        dedupeKey: `service_hours_missing:${restId}`,
        title: 'Service Hours Missing',
        message: `${name} has no service hours configured; hub silent alert cannot determine active service.`,
        details: { quiet_ms: quietMs }
      });
    } else if (serviceCheck.inService) {
      const quietMins = Math.floor(quietMs / MIN);
      alerts.push({
        rule: ALERT_RULES.HUB_SILENT_SERVICE,
        severity: ALERT_SEVERITIES.P1,
        dedupeKey: `${ALERT_RULES.HUB_SILENT_SERVICE}:${restId}`,
        title: 'Hub Silent in Service',
        message: `${name} hub has not reported for ${quietMins} minutes during active service hours.`,
        details: { quiet_ms: quietMs, quiet_mins: quietMins }
      });
    }
  }

  // 3. Hub Silent Long (P2) - over 36h
  if (stays && !neverSeen && quietMs >= ALERT_CONFIG.hubSilentLongMs) {
    const quietDays = Math.floor(quietMs / DAY);
    alerts.push({
      rule: ALERT_RULES.HUB_SILENT_LONG,
      severity: ALERT_SEVERITIES.P2,
      dedupeKey: `${ALERT_RULES.HUB_SILENT_LONG}:${restId}`,
      title: 'Hub Silent',
      message: `No word from ${name} hub for ${quietDays} day${quietDays === 1 ? '' : 's'}.`,
      details: { quiet_ms: quietMs, quiet_days: quietDays }
    });
  }

  // 4. Sync Backlog (P2)
  const queued = Number(tenant.hub_queued || 0);
  if (stays && queued >= ALERT_CONFIG.backlogThreshold) {
    alerts.push({
      rule: ALERT_RULES.SYNC_BACKLOG,
      severity: ALERT_SEVERITIES.P2,
      dedupeKey: `${ALERT_RULES.SYNC_BACKLOG}:${restId}`,
      title: 'Sync Backlog',
      message: `${queued} bills are waiting to reach the cloud from ${name}.`,
      details: { queued_count: queued }
    });
  }

  // 5. Payment Past Due (P2)
  if (tenant.plan_status === 'past_due') {
    alerts.push({
      rule: ALERT_RULES.PAYMENT_PAST_DUE,
      severity: ALERT_SEVERITIES.P2,
      dedupeKey: `${ALERT_RULES.PAYMENT_PAST_DUE}:${restId}`,
      title: 'Payment Past Due',
      message: `${name} subscription payment is overdue.`,
      details: { plan_status: tenant.plan_status }
    });
  }

  return alerts;
}

/**
 * Compute whether an alert notification should be dispatched based on quiet hours and escalation level.
 */
export function shouldNotifyAlert(alert, now = Date.now()) {
  // P2 alerts are suppressed during quiet hours
  if (alert.severity === ALERT_SEVERITIES.P2 && isQuietHours(now)) {
    return { shouldNotify: false, reason: 'quiet_hours_p2_suppressed' };
  }

  // If already resolved or max escalated, do not re-notify
  if (alert.status === 'resolved') {
    return { shouldNotify: false, reason: 'already_resolved' };
  }

  if (alert.escalation_level >= ALERT_CONFIG.maxEscalationLevel) {
    return { shouldNotify: false, reason: 'max_escalation_reached' };
  }

  // If never notified, notify immediately
  const lastNotifiedAt = parseTime(alert.last_notified_at);
  if (lastNotifiedAt === null) {
    return { shouldNotify: true, level: 0, reason: 'initial_notification' };
  }

  // If open and unacked, re-escalate every 10 min
  if (alert.status === 'open') {
    const elapsed = now - lastNotifiedAt;
    if (elapsed >= ALERT_CONFIG.escalationIntervalMs) {
      const nextLevel = Math.min(alert.escalation_level + 1, ALERT_CONFIG.maxEscalationLevel);
      return { shouldNotify: true, level: nextLevel, reason: 'escalation' };
    }
  }

  return { shouldNotify: false, reason: 'escalation_interval_not_elapsed' };
}
