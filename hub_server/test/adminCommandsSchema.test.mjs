import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { cloudDb } from './helpers/cloudDb.mjs';

// Migration 026: Super Admin Hub Commands & Acknowledgement (Phase 4, P4-1).
// Run on a real Postgres engine (PGlite).
//
// What these tests prove:
//   - admin_create_command: creates command with status 'requested', reason >= 10 chars (I4), spine event
//   - allowlist enforcement: only 'force_resync' and 'request_diagnostics' allowed
//   - hub_poll_commands: transitions 'requested' to 'delivered', records spine event, enforces tenant isolation
//   - hub_ack_command: transitions to 'acked' or 'failed', stores result, records spine event
//   - admin_expire_commands: sweeps timed-out commands to 'expired' and writes spine event
//   - admin_list_commands: lists commands with actor email and status filtering
//   - Access control: MFA enforcement for admin RPCs; table privilege denial for kullina_admin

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

const asKitchen = (restaurantId, sql, params) => cloud.as('authenticated', null, async () => {
  const claims = { role: 'kitchen', restaurant_id: restaurantId, sub: 'kitchen-device-1' };
  await q(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]);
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
  await q(`INSERT INTO public.admin_users (user_id, email, display_name, active) VALUES ($1, 'aman@example.test', 'Aman', true)`, [F1]);
});

after(async () => {
  if (cloud?.pg) await cloud.pg.close();
});

test('admin_create_command: enforces reason length >= 10 chars (Invariant I4)', async () => {
  await rejected(
    () => asAdmin(aal2(F1), `SELECT public.admin_create_command($1, 'force_resync', '{}'::jsonb, 'Too short')`, [T.A.restaurant]),
    /at least 10 characters/i
  );
});

test('admin_create_command: enforces allowlist (rejects unknown commands)', async () => {
  await rejected(
    () => asAdmin(aal2(F1), `SELECT public.admin_create_command($1, 'drop_database', '{}'::jsonb, 'Valid audit reason for test')`, [T.A.restaurant]),
    /not in the allowed command set/i
  );
});

test('admin_create_command: creates command with status requested and writes to spine', async () => {
  const reason = 'Operator requested full sync flush';
  const res = await asAdmin(
    aal2(F1),
    `SELECT public.admin_create_command($1, 'force_resync', '{"trigger":"manual"}'::jsonb, $2) AS val`,
    [T.A.restaurant, reason]
  );
  const val = res.rows[0].val;

  assert.equal(val.success, true);
  assert.equal(val.status, 'requested');
  assert.ok(val.command_id);
  assert.ok(val.event_id);
  assert.ok(val.expires_at);

  // Verify row in admin_commands
  const cmd = (await rows(`SELECT * FROM public.admin_commands WHERE id = $1`, [val.command_id]))[0];
  assert.equal(cmd.restaurant_id, T.A.restaurant);
  assert.equal(cmd.command, 'force_resync');
  assert.equal(cmd.status, 'requested');
  assert.equal(cmd.reason, reason);
  assert.equal(cmd.requested_by, F1);

  // Verify spine event
  const event = (await rows(`SELECT type, actor_id, payload FROM public.tenant_events WHERE id = $1`, [val.event_id]))[0];
  assert.equal(event.type, 'command_requested');
  assert.equal(event.actor_id, F1);
  assert.equal(event.payload.command, 'force_resync');
  assert.equal(event.payload.reason, reason);
});

test('hub_poll_commands: transitions requested command to delivered, logs spine event, and returns pending commands', async () => {
  // Hub for restaurant A polls
  const polled = (await asKitchen(T.A.restaurant, `SELECT * FROM public.hub_poll_commands($1)`, [T.A.restaurant])).rows;
  assert.ok(polled.length >= 1);
  const latest = polled[polled.length - 1];
  assert.equal(latest.command, 'force_resync');

  // Verify status is now 'delivered'
  const cmd = (await rows(`SELECT status, delivered_at FROM public.admin_commands WHERE id = $1`, [latest.id]))[0];
  assert.equal(cmd.status, 'delivered');
  assert.ok(cmd.delivered_at);

  // Verify spine event 'command_delivered' was recorded
  const events = await rows(
    `SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'command_delivered' AND payload->>'command_id' = $2`,
    [T.A.restaurant, latest.id]
  );
  assert.equal(events.length, 1);
});

test('hub_poll_commands: enforces tenant isolation (restaurant B cannot poll restaurant A)', async () => {
  await rejected(
    () => asKitchen(T.B.restaurant, `SELECT * FROM public.hub_poll_commands($1)`, [T.A.restaurant]),
    /access denied/i
  );
});

test('hub_ack_command: transitions status to acked, saves result, and records spine event', async () => {
  const pending = (await rows(`SELECT id FROM public.admin_commands WHERE restaurant_id = $1 AND status = 'delivered' LIMIT 1`, [T.A.restaurant]))[0];
  assert.ok(pending);

  const resultPayload = { ok: true, queued: 0, flushed: 12 };
  const res = await asKitchen(
    T.A.restaurant,
    `SELECT public.hub_ack_command($1, 'acked', $2::jsonb) AS val`,
    [pending.id, JSON.stringify(resultPayload)]
  );
  const val = res.rows[0].val;
  assert.equal(val.success, true);
  assert.equal(val.status, 'acked');

  // Verify table update
  const cmd = (await rows(`SELECT status, acked_at, result FROM public.admin_commands WHERE id = $1`, [pending.id]))[0];
  assert.equal(cmd.status, 'acked');
  assert.ok(cmd.acked_at);
  assert.deepEqual(cmd.result, resultPayload);

  // Verify spine event
  const events = await rows(
    `SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'command_acked' AND payload->>'command_id' = $2`,
    [T.A.restaurant, pending.id]
  );
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].payload.result, resultPayload);
});

test('hub_ack_command: accepts status failed when execution encounters an error', async () => {
  // Create another command
  const createRes = await asAdmin(
    aal2(F1),
    `SELECT public.admin_create_command($1, 'request_diagnostics', '{}'::jsonb, 'Investigate high CPU reported by staff') AS val`,
    [T.A.restaurant]
  );
  const cmdId = createRes.rows[0].val.command_id;

  const failResult = { error: 'TIMEOUT', message: 'Diagnostics probe timed out' };
  const res = await asKitchen(
    T.A.restaurant,
    `SELECT public.hub_ack_command($1, 'failed', $2::jsonb) AS val`,
    [cmdId, JSON.stringify(failResult)]
  );
  assert.equal(res.rows[0].val.status, 'failed');

  const cmd = (await rows(`SELECT status, result FROM public.admin_commands WHERE id = $1`, [cmdId]))[0];
  assert.equal(cmd.status, 'failed');
  assert.deepEqual(cmd.result, failResult);

  const events = await rows(
    `SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'command_failed' AND payload->>'command_id' = $2`,
    [T.A.restaurant, cmdId]
  );
  assert.equal(events.length, 1);
});

test('admin_expire_commands: sweeps timed-out commands to expired and writes spine event', async () => {
  // Insert an already expired command directly (via service_role / owner)
  const expiredId = 'ee00ee00-0000-4000-8000-000000000001';
  await q(
    `INSERT INTO public.admin_commands (id, restaurant_id, command, status, payload, expires_at, reason, requested_by)
     VALUES ($1, $2, 'force_resync', 'requested', '{}'::jsonb, now() - interval '2 hours', 'Expired command test reason', $3)`,
    [expiredId, T.A.restaurant, F1]
  );

  const sweepCount = (await asAdmin(aal2(F1), `SELECT public.admin_expire_commands() AS count`)).rows[0].count;
  assert.ok(sweepCount >= 1);

  const cmd = (await rows(`SELECT status FROM public.admin_commands WHERE id = $1`, [expiredId]))[0];
  assert.equal(cmd.status, 'expired');

  const events = await rows(
    `SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'command_expired' AND payload->>'command_id' = $2`,
    [T.A.restaurant, expiredId]
  );
  assert.equal(events.length, 1);
});

test('admin_list_commands: returns commands newest first with actor email and filters', async () => {
  const list = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_list_commands($1)`, [T.A.restaurant])).rows;
  assert.ok(list.length >= 2);
  assert.equal(list[0].restaurant_id, T.A.restaurant);
  assert.equal(list[0].requested_by_email, 'aman@example.test');

  const onlyAcked = (await asAdmin(aal2(F1), `SELECT * FROM public.admin_list_commands($1, 'acked')`, [T.A.restaurant])).rows;
  assert.ok(onlyAcked.length >= 1);
  assert.ok(onlyAcked.every(c => c.status === 'acked'));
});

test('Access Control: non-admin and non-MFA callers are denied from admin commands RPCs', async () => {
  // Non-admin (restaurant owner)
  await rejected(
    () => asAdmin({ sub: OWNER_A, aal: 'aal2', role: 'authenticated' }, `SELECT public.admin_create_command($1, 'force_resync', '{}'::jsonb, 'Valid reason text for test')`, [T.A.restaurant]),
    /not an active administrator/i
  );

  // Admin without MFA (aal1)
  await rejected(
    () => asAdmin(aal1(F1), `SELECT public.admin_create_command($1, 'force_resync', '{}'::jsonb, 'Valid reason text for test')`, [T.A.restaurant]),
    /multi-factor sign-in \(aal2\) required/i
  );

  // kullina_admin has zero direct table access on admin_commands
  const hasPriv = (await rows(`SELECT has_table_privilege('kullina_admin', 'public.admin_commands', 'SELECT') AS can`))[0].can;
  assert.equal(hasPriv, false, 'kullina_admin must hold zero table privileges on admin_commands');
});
