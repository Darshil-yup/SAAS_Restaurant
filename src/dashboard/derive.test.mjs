import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RANGES, rangeWindow, revenueSeries, salesSummary, defaultRange, widerRangeWithData, topDishes,
  tableStats, ticketTime, ticketAgeMinutes, formatAge, isStale, formatTicketTime, freshnessLabel,
  syncCopy, connectionCopy, itemsSummary, formatMoney,
} from './derive.js';

// All fixtures are built with local-time constructors so the suite passes in any timezone.
const at = (daysAgo, hour = 12, minute = 0) => new Date(2026, 9, 2 - daysAgo, hour, minute).getTime();
const NOW = at(0, 22, 30);
const bill = (when, total, items = [], extra = {}) => ({
  id: `t${when}`, total_amount: total, items, created_at: new Date(when).toISOString(),
  updated_at: new Date(when).toISOString(), ...extra,
});

test('rangeWindow: today is local midnight to the next midnight; unknown ranges throw', () => {
  const { start, end } = rangeWindow('today', NOW);
  assert.equal(start, new Date(2026, 9, 2).getTime());
  assert.equal(end, new Date(2026, 9, 3).getTime());
  assert.throws(() => rangeWindow('1y', NOW), RangeError);
});

test('revenueSeries today: 24 hourly buckets, sums per hour, ignores other days', () => {
  const completed = [bill(at(0, 19, 15), 300), bill(at(0, 19, 45), 200), bill(at(0, 21, 5), 100), bill(at(1, 19, 15), 999)];
  const s = revenueSeries(completed, 'today', NOW);
  assert.equal(s.buckets.length, 24);
  assert.deepEqual([s.buckets[19].value, s.buckets[19].count], [500, 2]);
  assert.equal(s.buckets[21].value, 100);
  assert.equal(s.total, 600);
  assert.equal(s.count, 3);
  assert.equal(s.peakIndex, 19);
});

test('revenueSeries 7d / 30d / 12w place bills in the right bucket and drop the ones outside', () => {
  const week = revenueSeries([bill(at(0), 10), bill(at(3), 20), bill(at(6), 30), bill(at(7), 40)], '7d', NOW);
  assert.equal(week.buckets.length, 7);
  assert.deepEqual(week.buckets.map((b) => b.value), [30, 0, 0, 20, 0, 0, 10]);

  const month = revenueSeries([bill(at(29), 5), bill(at(30), 7)], '30d', NOW);
  assert.equal(month.buckets.length, 30);
  assert.equal(month.buckets[0].value, 5);
  assert.equal(month.total, 5);

  const weeks = revenueSeries([bill(at(83), 11), bill(at(84), 13), bill(at(0), 17)], '12w', NOW);
  assert.equal(weeks.buckets.length, 12);
  assert.equal(weeks.buckets[0].value, 11);
  assert.equal(weeks.buckets[11].value, 17);
  assert.equal(weeks.total, 28);
});

test('revenueSeries: empty input gives zero totals and no peak; unstamped bills are skipped', () => {
  const s = revenueSeries([{ id: 'x', total_amount: 50, items: [] }], 'today', NOW);
  assert.equal(s.total, 0);
  assert.equal(s.count, 0);
  assert.equal(s.peakIndex, -1);
  assert.equal(ticketTime({}), null);
});

test('salesSummary separates today from the hub-wide total', () => {
  const completed = [bill(at(0, 13), 400), bill(at(0, 14), 200), bill(at(20, 12), 1000), { id: 'old', total_amount: 100 }];
  const s = salesSummary(completed, NOW);
  assert.equal(s.todayTotal, 600);
  assert.equal(s.todayCount, 2);
  assert.equal(s.todayAvg, 300);
  assert.equal(s.allTimeTotal, 1700);
  assert.equal(s.allTimeCount, 4);
  assert.equal(s.lastSaleAt, at(0, 14));
  assert.deepEqual(salesSummary([], NOW), {
    todayTotal: 0, todayCount: 0, todayAvg: 0, allTimeTotal: 0, allTimeCount: 0, lastSaleAt: null,
  });
});

test('defaultRange picks the narrowest range that has sales; widerRangeWithData looks outward', () => {
  assert.equal(defaultRange([bill(at(0), 1)], NOW), 'today');
  assert.equal(defaultRange([bill(at(5), 1)], NOW), '7d');
  assert.equal(defaultRange([bill(at(20), 1)], NOW), '30d');
  assert.equal(defaultRange([bill(at(60), 1)], NOW), '12w');
  assert.equal(defaultRange([bill(at(400), 1)], NOW), 'today');
  assert.equal(defaultRange([], NOW), 'today');

  const data = [bill(at(20), 1)];
  assert.equal(widerRangeWithData(data, 'today', NOW), '30d');
  assert.equal(widerRangeWithData(data, '30d', NOW), '12w');
  assert.equal(widerRangeWithData(data, '12w', NOW), null);
  assert.equal(RANGES.length, 4);
});

test('topDishes ranks by quantity, then revenue, aggregates ids, honours the range', () => {
  const completed = [
    bill(at(0, 12), 0, [{ id: 'a', name: 'Alpha', qty: 3, price: 100 }, { id: 'b', name: 'Bravo', qty: 5, price: 120 }]),
    bill(at(0, 13), 0, [{ id: 'a', name: 'Alpha', qty: 2, price: 100 }, { id: 'c', name: 'Charlie', qty: 1, price: 50 },
      { id: 'z', name: 'Zero', qty: 0, price: 10 }]),
    bill(at(3, 13), 0, [{ id: 'c', name: 'Charlie', qty: 40, price: 50 }]),
  ];
  const today = topDishes(completed, 'today', NOW, 2);
  assert.deepEqual(today.map((d) => [d.rank, d.name, d.qty, d.revenue]), [[1, 'Bravo', 5, 600], [2, 'Alpha', 5, 500]]);
  assert.ok(Math.abs(today[0].share - 600 / 1150) < 1e-9);
  const week = topDishes(completed, '7d', NOW);
  assert.equal(week[0].name, 'Charlie');
  assert.equal(week.length, 3);
  assert.deepEqual(topDishes([], 'today', NOW), []);
});

test('tableStats counts statuses and occupancy', () => {
  const tables = [{ status: 'available' }, { status: 'kot' }, { status: 'ready' }, { status: 'occupied' }];
  assert.deepEqual(tableStats(tables), { total: 4, occupied: 3, inKitchen: 1, billReady: 1, open: 1, occupancyPct: 75 });
  assert.equal(tableStats().occupancyPct, 0);
});

test('ticket age: minutes, labels, staleness', () => {
  assert.equal(ticketAgeMinutes({ created_at: new Date(NOW - 5 * 60000).toISOString() }, NOW), 5);
  assert.equal(ticketAgeMinutes({}, NOW), null);
  assert.equal(ticketAgeMinutes({ created_at: new Date(NOW + 60000).toISOString() }, NOW), 0);
  const cases = [[0, 'just now'], [5, '5m'], [60, '1h'], [130, '2h 10m'], [1440, '1d'], [1500, '1d 1h'], [23065, '16d']];
  for (const [minutes, label] of cases) assert.equal(formatAge(minutes), label, `${minutes} min`);
  assert.equal(formatAge(null), '');
  assert.equal(isStale(719), false);
  assert.equal(isStale(720), true);
  assert.equal(isStale(null), false);
});

test('formatTicketTime says Today / Yesterday / a date', () => {
  assert.match(formatTicketTime(at(0, 18, 26), NOW), /^Today, /);
  assert.match(formatTicketTime(at(1, 18, 26), NOW), /^Yesterday, /);
  assert.match(formatTicketTime(at(14, 18, 26), NOW), /^\d{1,2} [A-Za-z]{3,4}, /); // en-IN writes "Sept"
  assert.equal(formatTicketTime(null, NOW), 'Time unknown');
});

test('freshness, sync and connection copy', () => {
  assert.equal(freshnessLabel(null, NOW), 'Not synced yet');
  assert.equal(freshnessLabel(NOW - 3000, NOW), 'Updated just now');
  assert.equal(freshnessLabel(NOW - 42000, NOW), 'Updated 42s ago');
  assert.equal(freshnessLabel(NOW - 190000, NOW), 'Updated 3m ago');

  assert.deepEqual(syncCopy({ online: true, queued: 0 }), { value: 0, label: 'All synced', tone: 'good' });
  assert.deepEqual(syncCopy({ online: true, queued: 10 }), { value: 10, label: 'Waiting to sync', tone: 'warn' });
  assert.deepEqual(syncCopy({ online: false, queued: 2 }), { value: 2, label: 'Offline, queued', tone: 'bad' });
  assert.deepEqual(syncCopy(undefined), { value: 0, label: 'Offline', tone: 'bad' });

  assert.equal(connectionCopy('lan').label, 'LAN hub live');
  assert.equal(connectionCopy('cloud').tone, 'info');
  assert.deepEqual(connectionCopy('disconnected', true), { label: 'Offline', tone: 'bad' });
  assert.deepEqual(connectionCopy('connecting'), { label: 'Connecting', tone: 'warn' });
});

test('itemsSummary truncates and formatMoney groups Indian-style', () => {
  const items = [{ qty: 2, name: 'Tikka' }, { qty: 1, name: '65' }, { qty: 4, name: 'Naan' }, { qty: 1, name: 'Chaas' }];
  assert.equal(itemsSummary(items), '2× Tikka, 1× 65, 4× Naan +1 more');
  assert.equal(itemsSummary(items.slice(0, 2)), '2× Tikka, 1× 65');
  assert.equal(itemsSummary(), '');
  assert.equal(formatMoney(45904), '₹45,904');
  assert.equal(formatMoney(100000), '₹1,00,000');
  assert.equal(formatMoney(undefined), '₹0');
  assert.equal(formatMoney(12.6, '$'), '$13');
});
