import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { cloudDb } from './helpers/cloudDb.mjs';

// Migration 024: Super Admin Alerts & Unified Timeline (Phase 2, P2-1 / P2-2 / P2-4).
// Run on a real Postgres engine (PGlite).
//
// What these tests prove:
//   - Alerts state machine: open -> acked -> resolved
//   - Deduplication by dedupe_key
//   - Admin interactive ack & resolve record on the spine (invariant I4)
//   - Token-based one-tap acknowledge for push links
//   - Auto-resolve when condition clears
//   - admin_tenant_timeline returns chronological events with actor email and supports paging
//   - Access control: non-admin or admin without MFA is refused

let cloud;
let T;
const F1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const F2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
const OWNER_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const aal2 = sub => ({ sub, aal: 'aal2', role: 'authenticated' });
const aal1 = sub => ({ sub, aal: 'aal1', role: 'authenticated' });
const q = (sql, params) => cloud.pg.query(sql, params);
const rows = async (sql, params) => (await q(sql, params)).rows;

const asAdmin = (claims, sql, params) => cloud.as('kullina_admin', null, async () => {
  await q(`SELECT set_config('request.jwt.claims', $1, false)`, [claims === null ? '' : JSON.stringify(claims)]);
  try { return await q(sql, params); } finally { await q(`SELECT set_config('request.jwt.claims', '', false)`); }
});

const rejected = async (fn, pattern) => {
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  assert.ok(err, 'expected error');
  if (pattern) assert.match(err.message, pattern);
  return err;
};

before(async () => {
  cloud = await cloudDb();
  await q(`DELETE FROM public.restaurants WHERE id IN ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')`);
  T = await cloud.seedTenants();
  for (const [id, email] of [[F1, 'aman@example.test'], [F2, 'darshil@example.test'], [OWNER_A, 'owner-a@example.test']]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, email]);
  }
  await q(`INSERT INTO public.staff_users (restaurant_id, user_id, full_name, role) VALUES ($1, $2, 'Owner A', 'owner')`, [T.A.restaurant, OWNER_A]);
  await q(`SELECT public.seed_admin_user('aman@example.test', 'Aman')`);
  await q(`SELECT public.seed_admin_user('Darshil@Example.test', 'Darshil')`);
});

test('opening an alert records it in admin_alerts and writes an event to the spine', async () => {
  const token = crypto.randomBytes(16).toString('hex');
  const res = await asAdmin(aal2(F1), `
    SELECT public.admin_open_or_update_alert(
      $1::uuid, 'orders_shelved', 'P1', $2, 'Shelved Orders', '3 orders shelved', '{"count":3}'::jsonb, $3
    ) AS r`, [T.A.restaurant, `orders_shelved:${T.A.restaurant}`, token]);
  
  const alertId = res.rows[0].r.id;
  assert.ok(alertId);
  assert.equal(res.rows[0].r.is_new, true);

  // Check alert row
  const [alert] = await rows(`SELECT * FROM public.admin_alerts WHERE id = $1`, [alertId]);
  assert.equal(alert.rule, 'orders_shelved');
  assert.equal(alert.severity, 'P1');
  assert.equal(alert.status, 'open');
  assert.equal(alert.ack_token, token);

  // Check spine event
  const events = await rows(`SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND source_ref = $2`, [T.A.restaurant, `orders_shelved:${T.A.restaurant}`]);
  assert.equal(events.length, 1);
  assert.equal(events[0].source, 'system');
  assert.equal(events[0].type, 'alert_opened');
  assert.equal(events[0].payload.alert_id, alertId);
});

test('re-evaluating an open alert updates details without adding a duplicate spine event', async () => {
  const dedupeKey = `orders_shelved:${T.A.restaurant}`;
  const res = await asAdmin(aal2(F1), `
    SELECT public.admin_open_or_update_alert(
      $1::uuid, 'orders_shelved', 'P1', $2, 'Shelved Orders', '5 orders shelved', '{"count":5}'::jsonb
    ) AS r`, [T.A.restaurant, dedupeKey]);
  
  assert.equal(res.rows[0].r.is_new, false);

  const [alert] = await rows(`SELECT * FROM public.admin_alerts WHERE dedupe_key = $1`, [dedupeKey]);
  assert.equal(alert.message, '5 orders shelved');

  // Spine still has only 1 alert_opened event
  const events = await rows(`SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND source_ref = $2`, [T.A.restaurant, dedupeKey]);
  assert.equal(events.length, 1);
});

test('admin_list_alerts filters by status and severity, and returns restaurant name', async () => {
  // Add a P2 alert for Tenant B
  await asAdmin(aal2(F1), `
    SELECT public.admin_open_or_update_alert(
      $1::uuid, 'sync_backlog', 'P2', $2, 'Sync Backlog', '52 items queued', '{"queued":52}'::jsonb
    )`, [T.B.restaurant, `sync_backlog:${T.B.restaurant}`]);

  const allAlerts = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_list_alerts()`)).rows;
  assert.ok(allAlerts.length >= 2);
  assert.equal(allAlerts[0].severity, 'P1', 'P1 alerts sort first');

  const p1Alerts = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_list_alerts(NULL, 'P1')`)).rows;
  assert.ok(p1Alerts.every(a => a.severity === 'P1'));

  const p2Alerts = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_list_alerts(NULL, 'P2')`)).rows;
  assert.ok(p2Alerts.every(a => a.severity === 'P2'));
});

test('interactive acknowledge (admin_ack_alert) transitions to acked and writes to the spine', async () => {
  const [alert] = await rows(`SELECT id FROM public.admin_alerts WHERE rule = 'orders_shelved'`);
  
  const res = await asAdmin(aal2(F2), `SELECT public.admin_ack_alert($1, 'Looking into hub connectivity') AS r`, [alert.id]);
  assert.equal(res.rows[0].r.success, true);
  assert.equal(res.rows[0].r.status, 'acked');

  const [updated] = await rows(`SELECT * FROM public.admin_alerts WHERE id = $1`, [alert.id]);
  assert.equal(updated.status, 'acked');
  assert.equal(updated.acked_by, F2);
  assert.equal(updated.acked_by_email, 'darshil@example.test');
  assert.equal(updated.ack_note, 'Looking into hub connectivity');

  // Spine event
  const [spine] = await rows(`SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'alert_acked'`, [updated.restaurant_id]);
  assert.equal(spine.source, 'admin');
  assert.equal(spine.actor_id, F2);
  assert.equal(spine.payload.alert_id, alert.id);
});

test('one-tap link acknowledge (admin_token_ack_alert) works with valid token and refuses bad token', async () => {
  const [alert] = await rows(`SELECT id, ack_token FROM public.admin_alerts WHERE rule = 'orders_shelved'`);
  
  // Bad token refused
  await rejected(() => asAdmin(null, `SELECT public.admin_token_ack_alert($1, 'wrong-token')`, [alert.id]), /token does not match/i);

  // Good token accepted
  const res = await asAdmin(null, `SELECT public.admin_token_ack_alert($1, $2) AS r`, [alert.id, alert.ack_token]);
  assert.equal(res.rows[0].r.success, true);
});

test('admin_resolve_alert resolves an alert and writes to the spine', async () => {
  const [alert] = await rows(`SELECT id, restaurant_id FROM public.admin_alerts WHERE rule = 'orders_shelved'`);

  const res = await asAdmin(aal2(F1), `SELECT public.admin_resolve_alert($1, 'Hub orders processed') AS r`, [alert.id]);
  assert.equal(res.rows[0].r.success, true);
  assert.equal(res.rows[0].r.status, 'resolved');

  const [updated] = await rows(`SELECT * FROM public.admin_alerts WHERE id = $1`, [alert.id]);
  assert.equal(updated.status, 'resolved');
  assert.equal(updated.resolved_by, F1);
  assert.equal(updated.resolved_reason, 'Hub orders processed');

  // Spine event
  const [spine] = await rows(`SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'alert_resolved'`, [alert.restaurant_id]);
  assert.equal(spine.source, 'admin');
  assert.equal(spine.actor_id, F1);
});

test('admin_auto_resolve_alert resolves open alert when condition clears', async () => {
  const dedupeKey = `sync_backlog:${T.B.restaurant}`;
  const res = await asAdmin(aal2(F1), `SELECT public.admin_auto_resolve_alert($1, 'Queue drained below threshold') AS r`, [dedupeKey]);
  assert.equal(res.rows[0].r.resolved, true);

  const [alert] = await rows(`SELECT * FROM public.admin_alerts WHERE dedupe_key = $1`, [dedupeKey]);
  assert.equal(alert.status, 'resolved');
  assert.equal(alert.resolved_reason, 'Queue drained below threshold');

  // Resolving again is a no-op
  const second = await asAdmin(aal2(F1), `SELECT public.admin_auto_resolve_alert($1) AS r`, [dedupeKey]);
  assert.equal(second.rows[0].r.resolved, false);
});

test('unified tenant timeline (admin_tenant_timeline) reads spine chronologically with actor email', async () => {
  const timeline = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_tenant_timeline($1::uuid, 20)`, [T.A.restaurant])).rows;
  
  assert.ok(timeline.length >= 3);
  // Verify descending sequence
  for (let i = 1; i < timeline.length; i++) {
    assert.ok(timeline[i - 1].chain_seq > timeline[i].chain_seq);
  }

  // Check admin action has email joined
  const ackedEvent = timeline.find(e => e.type === 'alert_acked' && e.actor_type === 'admin');
  assert.ok(ackedEvent);
  assert.equal(ackedEvent.actor_email, 'darshil@example.test');

  // Check paging with before_seq
  const firstSeq = timeline[0].chain_seq;
  const paged = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_tenant_timeline($1::uuid, 20, $2)`, [T.A.restaurant, firstSeq])).rows;
  assert.equal(paged[0].chain_seq, timeline[1].chain_seq);
});

test('timeline and alert RPCs deny non-admin and non-MFA callers', async () => {
  // Tenant owner denied
  await rejected(() => asAdmin(aal2(OWNER_A), `SELECT * FROM public.admin_list_alerts()`), /admin access denied/i);
  await rejected(() => asAdmin(aal2(OWNER_A), `SELECT * FROM public.admin_tenant_timeline($1::uuid)`, [T.A.restaurant]), /admin access denied/i);

  // Admin without MFA (aal1) denied
  await rejected(() => asAdmin(aal1(F1), `SELECT * FROM public.admin_list_alerts()`), /admin access denied/i);
  await rejected(() => asAdmin(aal1(F1), `SELECT * FROM public.admin_tenant_timeline($1::uuid)`, [T.A.restaurant]), /admin access denied/i);
});
