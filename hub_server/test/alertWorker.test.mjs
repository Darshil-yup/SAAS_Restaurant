import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { cloudDb } from './helpers/cloudDb.mjs';
import { hoursNow, runPass } from '../../alert_worker/lib/pass.js';
import { makeWorkerDb } from '../../alert_worker/lib/db.js';

// Migration 032 and the alert worker (Phase 2, P2-3).
//   - hoursNow / runPass: the pass, against a stand-in database (what it opens, what it closes, what it must never close).
//   - the SQL: on a real Postgres engine (PGlite) the role `kullina_alerts` does its job with no human session, and nothing more.

// Monday 12:00 in India (06:30 UTC).
const MON_NOON = Date.parse('2026-12-14T06:30:00Z');

test('hoursNow: flat hours pass through, by-day hours pick today, a day left out is shut, unreadable is null', () => {
  assert.deepEqual(hoursNow({ open: '11:00', close: '23:00' }, MON_NOON), { open: '11:00', close: '23:00' });
  assert.deepEqual(hoursNow({ mon: { open: '10:00', close: '22:00' } }, MON_NOON), { open: '10:00', close: '22:00' });
  assert.deepEqual(hoursNow({ mon: [['11:00', '15:00'], ['18:00', '23:30']] }, MON_NOON), { open: '11:00', close: '15:00' });
  assert.deepEqual(hoursNow({ mon: [['08:00', '10:00'], ['11:00', '15:00']] }, MON_NOON), { open: '11:00', close: '15:00' });
  assert.deepEqual(hoursNow({ tue: { open: '10:00', close: '22:00' } }, MON_NOON), { open: '00:00', close: '23:59', days: [] });
  for (const bad of [null, undefined, 'x', {}, { mon: [] }, { mon: {} }]) assert.equal(hoursNow(bad, MON_NOON), null, JSON.stringify(bad));
});

const fakeDb = ({ fleet = [], unresolved = [], failFleet = false } = {}) => {
  const calls = { open: [], resolve: [] };
  return {
    calls,
    fleet: async () => { if (failFleet) throw new Error('read failed'); return fleet; },
    unresolved: async () => unresolved,
    open: async (id, a) => { calls.open.push([id, a.dedupeKey]); },
    resolve: async key => { calls.resolve.push(key); return { resolved: true }; }
  };
};
const pastDue = { restaurant_id: 'r1', name: 'Cafe', plan_status: 'past_due', hub_seen_at: new Date(MON_NOON).toISOString() };

test('runPass opens what is true and closes what has cleared', async () => {
  const db = fakeDb({ fleet: [pastDue], unresolved: ['payment_past_due:r1', 'orders_shelved:r1'] });
  const out = await runPass(db, MON_NOON);
  assert.deepEqual(db.calls.open, [['r1', 'payment_past_due:r1']]);
  assert.deepEqual(db.calls.resolve, ['orders_shelved:r1']);
  assert.deepEqual(out, { tenants: 1, active: 1, closed: 1 });
});

test('runPass closes nothing when the fleet is empty or cannot be read', async () => {
  const empty = fakeDb({ fleet: [], unresolved: ['payment_past_due:r1'] });
  await runPass(empty, MON_NOON);
  assert.deepEqual(empty.calls.resolve, []);

  const failing = fakeDb({ failFleet: true, unresolved: ['payment_past_due:r1'] });
  await assert.rejects(runPass(failing, MON_NOON), /read failed/);
  assert.deepEqual(failing.calls.resolve, []);
});

test('a hub silent during service hours is an alert; a healthy one is not', async () => {
  const hours = { open: '00:00', close: '23:59' };
  const silent = { restaurant_id: 'r2', name: 'Quiet', plan_status: 'active', hub_seen_at: new Date(MON_NOON - 30 * 60_000).toISOString(), service_hours: hours };
  const healthy = { restaurant_id: 'r3', name: 'Fine', plan_status: 'active', hub_seen_at: new Date(MON_NOON - 60_000).toISOString(), service_hours: hours };
  const db = fakeDb({ fleet: [silent, healthy] });
  await runPass(db, MON_NOON);
  assert.deepEqual(db.calls.open.map(c => c[1]), ['hub_silent_service:r2']);
});

// ---------------------------------------------------------------------------------------------------------------------------------

let cloud, T, worker;
const q = (sql, params) => cloud.pg.query(sql, params);
const asAlerts = fn => cloud.as('kullina_alerts', null, fn);

before(async () => {
  cloud = await cloudDb();
  await q(`DELETE FROM public.restaurants WHERE id IN ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')`);
  T = await cloud.seedTenants();
  // The worker's own role, one statement at a time, each as that role: what the real connection does.
  worker = makeWorkerDb({ query: (sql, params) => asAlerts(() => cloud.pg.query(sql, params)) });
});
after(async () => { await cloud?.pg.close?.(); });

test('the role is created without the ability to log in, and holds nothing but its four functions', async () => {
  const [role] = (await q(`SELECT rolcanlogin, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'kullina_alerts'`)).rows;
  assert.deepEqual(role, { rolcanlogin: false, rolsuper: false, rolbypassrls: false });

  await assert.rejects(asAlerts(() => q('SELECT * FROM public.admin_alerts')), /permission denied/);
  await assert.rejects(asAlerts(() => q('SELECT * FROM public.restaurants')), /permission denied/);
  await assert.rejects(asAlerts(() => q('SELECT public.admin_fleet()')), /permission denied/);
  await assert.rejects(cloud.as('kullina_admin', null, () => q('SELECT public.alert_worker_fleet()')), /permission denied/);
  await assert.rejects(cloud.as('anon', null, () => q('SELECT public.alert_worker_fleet()')), /permission denied/);
  await assert.rejects(cloud.as('authenticated', null, () => q('SELECT public.alert_worker_unresolved()')), /permission denied/);
});

test('with no human session the worker opens an alert, refreshes it, closes it, and opens it again', async () => {
  const rid = T.A.restaurant;
  const status = async () => (await q(`SELECT status, severity FROM public.admin_alerts WHERE dedupe_key = $1`, [`payment_past_due:${rid}`])).rows[0];
  const events = async type => Number((await q(`SELECT count(*) AS n FROM public.tenant_events WHERE restaurant_id = $1 AND type = $2 AND payload->>'rule' = 'payment_past_due'`, [rid, type])).rows[0].n);

  await q(`UPDATE public.restaurants SET plan_status = 'past_due' WHERE id = $1`, [rid]);
  let out = await runPass(worker);
  assert.ok(out.tenants >= 2);
  assert.deepEqual(await status(), { status: 'open', severity: 'P2' });
  assert.equal(await events('alert_opened'), 1);

  // The same condition on the next minute: still one alert, no second event.
  await runPass(worker);
  assert.equal(await events('alert_opened'), 1);
  assert.equal(Number((await q(`SELECT count(*) AS n FROM public.admin_alerts WHERE dedupe_key = $1`, [`payment_past_due:${rid}`])).rows[0].n), 1);

  // The payment is made: the alert closes by itself and says so on the restaurant's chain.
  await q(`UPDATE public.restaurants SET plan_status = 'active' WHERE id = $1`, [rid]);
  out = await runPass(worker);
  assert.ok(out.closed >= 1);
  assert.equal((await status()).status, 'resolved');
  assert.equal(await events('alert_resolved'), 1);

  // It goes wrong again: the same alert opens again (a second event, with a reference of its own).
  await q(`UPDATE public.restaurants SET plan_status = 'past_due' WHERE id = $1`, [rid]);
  await runPass(worker);
  assert.equal((await status()).status, 'open');
  assert.equal(await events('alert_opened'), 2);

  // The chain of events is intact after all of it.
  const [chain] = (await q(`SELECT * FROM public.tenant_events_verify($1)`, [rid])).rows;
  assert.equal(chain.ok, true);
});

test('an alert someone has acknowledged stays acknowledged while the condition lasts', async () => {
  const rid = T.B.restaurant;
  await q(`UPDATE public.restaurants SET plan_status = 'past_due' WHERE id = $1`, [rid]);
  await runPass(worker);
  await q(`UPDATE public.admin_alerts SET status = 'acked', acked_at = now() WHERE dedupe_key = $1`, [`payment_past_due:${rid}`]);
  await runPass(worker);
  const [row] = (await q(`SELECT status FROM public.admin_alerts WHERE dedupe_key = $1`, [`payment_past_due:${rid}`])).rows;
  assert.equal(row.status, 'acked');
});
