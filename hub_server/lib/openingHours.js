// The times a guest may ask a restaurant for a table on the public booking page (§4.6), and the dates it is closed. Pure and without
// Node, so the hub (which checks and saves them), the operator service (which refuses a request outside them) and the guest's form (which
// says so before sending) all read them with the same rules.
//
// Shape, as stored on the cloud's booking_pages row (migration 027):
//   { time_zone: 'Asia/Kolkata', days: { sun: [['12:00','15:00'], ['19:00','23:00']], mon: [], ... }, closed: ['2026-12-25'] }
// Times are the restaurant's wall clock in its own zone, and are when a guest may ARRIVE: the last one is the last seating, not closing
// time. A day with no times is closed. A time that ends before it starts runs past midnight and belongs to the day it started on, as a
// bar's Friday night does. A closed date closes that day's times, its night past midnight included. No hours at all (null) is any time.

export const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const HOURS_LIMITS = { perDay: 3, closed: 100 };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** A real calendar date written YYYY-MM-DD, as a UTC day: or null. */
function calendarDay(text) {
  const m = DATE.exec(typeof text === 'string' ? text : '');
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text ? d : null;
}

function validZone(zone) {
  if (typeof zone !== 'string' || !zone) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}

/**
 * Hours as reception sent them, checked: `{ ok: true, hours }` in a tidy form (days in order, times sorted, closed dates sorted, repeats
 * and dates before `today` dropped), or `{ ok: false, error }` with a sentence for reception. null is no hours.
 */
export function validateHours(input, { today } = {}) {
  if (input === null) return { ok: true, hours: null };
  const fail = error => ({ ok: false, error });
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('The opening hours could not be read.');
  if (!validZone(input.time_zone)) return fail('The opening hours need a time zone this hub knows.');
  const given = input.days && typeof input.days === 'object' && !Array.isArray(input.days) ? input.days : null;
  if (!given) return fail('The opening hours need a time for each day, or none for a closed day.');
  const unknown = Object.keys(given).find(k => !DAY_KEYS.includes(k));
  if (unknown) return fail(`"${unknown}" is not a day of the week.`);

  const days = {};
  for (const [i, key] of DAY_KEYS.entries()) {
    const list = given[key] ?? [];
    const name = DAY_NAMES[i];
    if (!Array.isArray(list) || list.some(p => !Array.isArray(p) || p.length !== 2 || !TIME.test(p[0]) || !TIME.test(p[1]))) {
      return fail(`${name}: each time must be written like 19:00.`);
    }
    if (list.length > HOURS_LIMITS.perDay) return fail(`${name}: at most ${HOURS_LIMITS.perDay} sets of hours a day.`);
    if (list.some(([s, e]) => s === e)) return fail(`${name}: the start and end of a set of hours cannot be the same.`);
    const sorted = list.map(([s, e]) => [s, e]).sort((a, b) => mins(a[0]) - mins(b[0]));
    // Each set must end before the next starts; one that runs past midnight runs into everything after it.
    for (let j = 1; j < sorted.length; j += 1) {
      const [ps, pe] = sorted[j - 1];
      if (mins(pe) < mins(ps) || mins(sorted[j][0]) <= mins(pe)) return fail(`${name}: two sets of hours overlap.`);
    }
    days[key] = sorted;
  }
  if (DAY_KEYS.every(k => days[k].length === 0)) return fail('Open on at least one day, or turn the booking page off.');

  const closedIn = input.closed ?? [];
  if (!Array.isArray(closedIn)) return fail('The closed dates could not be read.');
  const bad = closedIn.find(d => !calendarDay(d));
  if (bad !== undefined) return fail(`"${bad}" is not a date. Write it like 2026-12-25.`);
  const closed = [...new Set(closedIn)].filter(d => !today || d >= today).sort();
  if (closed.length > HOURS_LIMITS.closed) return fail(`At most ${HOURS_LIMITS.closed} closed dates.`);

  return { ok: true, hours: { time_zone: input.time_zone, days, closed } };
}

/** An instant as the restaurant's wall clock: its date, its day of the week (0 is Sunday) and minutes past midnight. */
export function localTime(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(instant).map(p => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, day: calendarDay(date).getUTCDay(), mins: Number(parts.hour) * 60 + Number(parts.minute) };
}

function openOn(hours, { date, day, mins: m }) {
  const closed = new Set(hours.closed ?? []);
  const today = hours.days[DAY_KEYS[day]] ?? [];
  if (!closed.has(date) && today.some(([s, e]) => (mins(s) < mins(e) ? m >= mins(s) && m <= mins(e) : m >= mins(s)))) return true;
  const eve = calendarDay(date);
  eve.setUTCDate(eve.getUTCDate() - 1);
  const yesterday = hours.days[DAY_KEYS[(day + 6) % 7]] ?? [];
  return !closed.has(eve.toISOString().slice(0, 10)) && yesterday.some(([s, e]) => mins(e) < mins(s) && m <= mins(e));
}

/** Whether a guest may ask for this instant. No hours is any time. */
export const isOpenAt = (hours, instant) => !hours || openOn(hours, localTime(instant, hours.time_zone));

/**
 * A wall-clock time as a datetime-local field writes it ("2026-12-07T19:30"), read in `timeZone`, as milliseconds like Date.parse; NaN when it
 * is not a time. A time the clocks skip in spring comes out as a nearby instant.
 */
export function instantFor(text, timeZone) {
  const [date, time = ''] = String(text).split('T');
  const day = calendarDay(date);
  if (!day || !TIME.test(time.slice(0, 5))) return NaN;
  const wall = day.getTime() + mins(time.slice(0, 5)) * 60000;
  let t = wall;
  // Correct the guess by the zone's offset; twice, because the offset at the guess can differ from the offset at the answer near a change.
  for (let i = 0; i < 2; i++) {
    const seen = localTime(new Date(t), timeZone);
    t += wall - (calendarDay(seen.date).getTime() + seen.mins * 60000);
  }
  return t;
}

/** The same for a wall-clock time as a datetime-local field writes it ("2026-12-07T19:30"), read as the restaurant's own clock. */
export function isOpenLocal(hours, text) {
  if (!hours) return true;
  const [date, time = ''] = String(text).split('T');
  const day = calendarDay(date);
  if (!day || !TIME.test(time.slice(0, 5))) return false;
  return openOn(hours, { date, day: day.getUTCDay(), mins: mins(time.slice(0, 5)) });
}

/** The hours in words, Monday first: `{ days: [[name, '12:00–15:00, 19:00–23:00' | 'Closed']], closed: [dates] }`, or null for none. */
export function describeHours(hours) {
  if (!hours) return null;
  const order = [1, 2, 3, 4, 5, 6, 0];
  return {
    days: order.map(i => {
      const list = hours.days[DAY_KEYS[i]] ?? [];
      return [DAY_NAMES[i], list.length ? list.map(([s, e]) => `${s}–${e}`).join(', ') : 'Closed'];
    }),
    closed: [...(hours.closed ?? [])]
  };
}
