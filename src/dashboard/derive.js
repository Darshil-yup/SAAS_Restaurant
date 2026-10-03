// Pure derivations for the owner dashboard. No React, no DOM, so every rule here is
// unit-tested with `node --test`. Day maths uses the viewer's local time and `now`
// is always injected, never read from the clock.

export const STALE_AFTER_MIN = 12 * 60;

export const RANGES = Object.freeze([
  { id: 'today', label: 'Today', unit: 'hour', title: 'Sales today, by hour', per: 'hour' },
  { id: '7d', label: '7 days', unit: 'day', title: 'Sales, last 7 days', per: 'day' },
  { id: '30d', label: '30 days', unit: 'day', title: 'Sales, last 30 days', per: 'day' },
  { id: '12w', label: '12 weeks', unit: 'week', title: 'Sales, last 12 weeks', per: 'week' },
]);

const dayStartOf = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const addDays = (ms, n) => {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
};
const addHours = (ms, n) => {
  const d = new Date(ms);
  d.setHours(d.getHours() + n);
  return d.getTime();
};

/** Completion time of a ticket in ms, or null when the hub gave no usable timestamp. */
export function ticketTime(ticket) {
  const ms = Date.parse(ticket?.updated_at || ticket?.created_at || '');
  return Number.isFinite(ms) ? ms : null;
}

/** [start, end) of a range, ending at tomorrow 00:00 so "today" is always included. */
export function rangeWindow(range, now) {
  const end = addDays(dayStartOf(now), 1);
  switch (range) {
    case 'today': return { start: addDays(end, -1), end };
    case '7d': return { start: addDays(end, -7), end };
    case '30d': return { start: addDays(end, -30), end };
    case '12w': return { start: addDays(end, -84), end };
    default: throw new RangeError(`unknown range: ${range}`);
  }
}

function bucketsFor(range, now) {
  const { start } = rangeWindow(range, now);
  const out = [];
  if (range === 'today') {
    for (let h = 0; h < 24; h++) out.push({ start: addHours(start, h), end: addHours(start, h + 1) });
  } else if (range === '12w') {
    for (let i = 0; i < 12; i++) out.push({ start: addDays(start, i * 7), end: addDays(start, (i + 1) * 7) });
  } else {
    const days = range === '7d' ? 7 : 30;
    for (let i = 0; i < days; i++) out.push({ start: addDays(start, i), end: addDays(start, i + 1) });
  }
  return out;
}

function bucketLabel(range, start) {
  const d = new Date(start);
  if (range === 'today') return d.toLocaleTimeString('en-IN', { hour: 'numeric' }).replace(/\s/g, '').toLowerCase();
  if (range === '7d') return d.toLocaleDateString('en-IN', { weekday: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Billed sales split into the buckets of `range`. `peakIndex` is -1 when nothing was sold. */
export function revenueSeries(completed, range, now) {
  const buckets = bucketsFor(range, now).map((b) => ({ ...b, value: 0, count: 0 }));
  for (const ticket of completed) {
    const at = ticketTime(ticket);
    if (at === null) continue;
    const bucket = buckets.find((b) => at >= b.start && at < b.end);
    if (!bucket) continue;
    bucket.value += Number(ticket.total_amount) || 0;
    bucket.count += 1;
  }
  const labelled = buckets.map((b) => ({ ...b, label: bucketLabel(range, b.start) }));
  let peakIndex = -1;
  labelled.forEach((b, i) => {
    if (b.value > 0 && (peakIndex < 0 || b.value > labelled[peakIndex].value)) peakIndex = i;
  });
  return {
    range,
    buckets: labelled,
    total: labelled.reduce((sum, b) => sum + b.value, 0),
    count: labelled.reduce((sum, b) => sum + b.count, 0),
    peakIndex,
  };
}

/**
 * Today's sales come from today's billed tickets. The hub's own `running_total`
 * adds up every ticket it has ever stored, so it is reported as `allTimeTotal`.
 */
export function salesSummary(completed, now) {
  const { start, end } = rangeWindow('today', now);
  let allTimeTotal = 0;
  let todayTotal = 0;
  let todayCount = 0;
  let lastSaleAt = null;
  for (const ticket of completed) {
    const amount = Number(ticket.total_amount) || 0;
    allTimeTotal += amount;
    const at = ticketTime(ticket);
    if (at === null) continue;
    if (lastSaleAt === null || at > lastSaleAt) lastSaleAt = at;
    if (at >= start && at < end) {
      todayTotal += amount;
      todayCount += 1;
    }
  }
  return {
    todayTotal,
    todayCount,
    todayAvg: todayCount ? todayTotal / todayCount : 0,
    allTimeTotal,
    allTimeCount: completed.length,
    lastSaleAt,
  };
}

const hasSalesIn = (completed, range, now) => {
  const { start, end } = rangeWindow(range, now);
  return completed.some((t) => {
    const at = ticketTime(t);
    return at !== null && at >= start && at < end;
  });
};

/** The narrowest range that has any sale, so the hero chart is never empty by default. */
export function defaultRange(completed, now) {
  for (const { id } of RANGES) if (hasSalesIn(completed, id, now)) return id;
  return 'today';
}

/** The next wider range that has sales, or null. Drives the empty-state hint. */
export function widerRangeWithData(completed, range, now) {
  const from = RANGES.findIndex((r) => r.id === range);
  for (const { id } of RANGES.slice(from + 1)) if (hasSalesIn(completed, id, now)) return id;
  return null;
}

/** Best sellers in a range, ranked by quantity, then revenue, then name. */
export function topDishes(completed, range, now, limit = 3) {
  const { start, end } = rangeWindow(range, now);
  const byDish = new Map();
  let revenueTotal = 0;
  for (const ticket of completed) {
    const at = ticketTime(ticket);
    if (at === null || at < start || at >= end) continue;
    for (const item of ticket.items || []) {
      const qty = Number(item.qty) || 0;
      if (qty <= 0) continue;
      const revenue = qty * (Number(item.price) || 0);
      const key = item.id ?? item.name;
      const row = byDish.get(key) || { id: key, name: item.name, qty: 0, revenue: 0 };
      row.qty += qty;
      row.revenue += revenue;
      byDish.set(key, row);
      revenueTotal += revenue;
    }
  }
  return [...byDish.values()]
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue || String(a.name).localeCompare(String(b.name)))
    .slice(0, limit)
    .map((dish, i) => ({ ...dish, rank: i + 1, share: revenueTotal ? dish.revenue / revenueTotal : 0 }));
}

export function tableStats(tables = []) {
  const count = (test) => tables.filter(test).length;
  const occupied = count((t) => t.status === 'kot' || t.status === 'ready' || t.status === 'occupied');
  return {
    total: tables.length,
    occupied,
    inKitchen: count((t) => t.status === 'kot'),
    billReady: count((t) => t.status === 'ready'),
    open: count((t) => t.status === 'available'),
    occupancyPct: tables.length ? Math.round((occupied / tables.length) * 100) : 0,
  };
}

/** Whole minutes since the ticket was created, or null without a usable timestamp. */
export function ticketAgeMinutes(ticket, now) {
  const ms = Date.parse(ticket?.created_at || '');
  return Number.isFinite(ms) ? Math.max(0, Math.floor((now - ms) / 60000)) : null;
}

export function formatAge(minutes) {
  if (minutes === null || minutes === undefined) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days}d ${restHours}h` : `${days}d`;
}

export const isStale = (minutes) => minutes !== null && minutes !== undefined && minutes >= STALE_AFTER_MIN;

export function formatTicketTime(ms, now) {
  if (!Number.isFinite(ms)) return 'Time unknown';
  const time = new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const today = dayStartOf(now);
  if (ms >= today) return `Today, ${time}`;
  if (ms >= addDays(today, -1)) return `Yesterday, ${time}`;
  const date = new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${date}, ${time}`;
}

export function freshnessLabel(updatedAt, now) {
  if (!updatedAt) return 'Not synced yet';
  const seconds = Math.max(0, Math.round((now - updatedAt) / 1000));
  if (seconds < 10) return 'Updated just now';
  if (seconds < 60) return `Updated ${seconds}s ago`;
  return `Updated ${Math.floor(seconds / 60)}m ago`;
}

export function syncCopy(sync = {}) {
  const queued = Number(sync.queued) || 0;
  if (!sync.online) return { value: queued, label: queued ? 'Offline, queued' : 'Offline', tone: 'bad' };
  if (queued > 0) return { value: queued, label: 'Waiting to sync', tone: 'warn' };
  return { value: 0, label: 'All synced', tone: 'good' };
}

export function connectionCopy(mode, hasError = false) {
  if (mode === 'lan') return { label: 'LAN hub live', tone: 'good' };
  if (mode === 'cloud') return { label: 'Cloud remote', tone: 'info' };
  return hasError ? { label: 'Offline', tone: 'bad' } : { label: 'Connecting', tone: 'warn' };
}

export function itemsSummary(items = [], max = 3) {
  const shown = items.slice(0, max).map((item) => `${item.qty}× ${item.name}`);
  const extra = items.length - shown.length;
  return extra > 0 ? `${shown.join(', ')} +${extra} more` : shown.join(', ');
}

export function formatMoney(amount, currency = '₹') {
  return `${currency}${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;
}
