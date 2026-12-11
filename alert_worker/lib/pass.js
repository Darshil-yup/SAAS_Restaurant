import { evaluateTenantAlerts } from '../../common/alertEngine.js';

// One pass of the alert worker: read the fleet, ask the rules (common/alertEngine.js) what is wrong, open or refresh those alerts, and
// close the ones whose condition has cleared. `db` is { fleet, unresolved, open, resolve }; see lib/db.js. Nothing here talks to a network,
// so each rule of the pass is tested on its own.

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// shortcut: hours are read in India time, as the engine does, whatever time zone a restaurant names; upgrade when a restaurant outside India is onboarded.
const dayAndMinutes = now => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(now));
  const get = type => parts.find(p => p.type === type)?.value ?? '';
  const [h, m] = [Number(get('hour')) % 24, Number(get('minute'))];
  return { day: get('weekday').slice(0, 3).toLowerCase(), minutes: h * 60 + m };
};
const toMinutes = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const covers = (open, close, minutes) => (toMinutes(close) >= toMinutes(open)
  ? minutes >= toMinutes(open) && minutes <= toMinutes(close)
  : minutes >= toMinutes(open) || minutes <= toMinutes(close));

/**
 * The engine reads one `{ open, close }`. Restaurants store either that, or hours by day: `{ mon: { open, close } }` or
 * `{ mon: [['11:00','15:00'], ['18:00','23:30']] }` (docs/SUPER_ADMIN.md). Returns null when the hours cannot be read, which the engine
 * reports as "service hours missing". A day left out is a shut day.
 */
export function hoursNow(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.open && raw.close) return raw;

  const { day, minutes } = dayAndMinutes(now);
  const today = raw[day];
  if (today === undefined || today === null) return DAYS.some(d => raw[d]) ? { open: '00:00', close: '23:59', days: [] } : null;

  if (Array.isArray(today)) {
    const pairs = today.filter(p => Array.isArray(p) && p.length === 2);
    if (pairs.length === 0) return null;
    const live = pairs.find(([open, close]) => covers(open, close, minutes)) ?? pairs[0];
    return { open: live[0], close: live[1] };
  }
  return today.open && today.close ? { open: today.open, close: today.close } : null;
}

export async function runPass(db, now = Date.now()) {
  // Anything that throws before the end leaves every alert as it was: a pass that could not see the whole fleet resolves nothing.
  const fleet = await db.fleet();
  const unresolved = await db.unresolved();

  const wanted = new Set();
  for (const tenant of fleet) {
    const candidates = evaluateTenantAlerts({ ...tenant, service_hours: hoursNow(tenant.service_hours, now) }, now);
    for (const alert of candidates) {
      wanted.add(alert.dedupeKey);
      await db.open(tenant.restaurant_id, alert);
    }
  }

  let closed = 0;
  // An empty fleet is as likely a failed read as a real one, so it closes nothing.
  if (fleet.length > 0) {
    for (const key of unresolved) {
      if (!wanted.has(key) && (await db.resolve(key)).resolved) closed++;
    }
  }
  return { tenants: fleet.length, active: wanted.size, closed };
}
