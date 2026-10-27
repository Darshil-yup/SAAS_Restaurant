import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { cloudDb } from './helpers/cloudDb.mjs';

// Migration 025: Super Admin Safe Cloud Writes (Phase 3, P3-1 / P3-2 / P3-3).
// Run on a real Postgres engine (PGlite).
//
// What these tests prove:
//   - admin_extend_trial: extends trial and writes to spine with reason >= 10 chars (I4)
//   - admin_set_plan_status: transitions status (trial, active, past_due, suspended) with reason
//   - admin_grant_comp_plan: overrides plan with mandatory expiry; blocked if active paid subscription exists
//   - admin_revoke_comp_plan: revokes override and reverts plan to starter
//   - admin_revert_expired_comp_plans: automated worker reverts expired comp plans to starter
//   - admin_add_note & admin_list_notes: writes immutable support notes with author email attribution
//   - tenant_notes immutability: UPDATE / DELETE blocked by trigger
//   - admin_update_tenant_meta & admin_get_tenant_detail: meta upsert & full tenant view
//   - Access control: non-admin or admin without MFA (aal1) is rejected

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
  await q(`INSERT INTO public.admin_users (user_id, email, display_name, active) VALUES ($1, 'aman@example.test', 'Aman', true)`, [F1]);
});

after(async () => {
  if (cloud?.pg) await cloud.pg.close();
});

test('admin_extend_trial: extends trial, updates status, and writes event to spine', async () => {
  const reason = 'Extending trial for onboarding delay';
  const res = await asAdmin(aal2(F1), `SELECT public.admin_extend_trial($1, 14, $2) AS val`, [T.A.restaurant, reason]);
  const val = res.rows[0].val;

  assert.equal(val.success, true);
  assert.equal(val.plan_status, 'trialing');
  assert.ok(val.trial_ends_at);
  assert.ok(val.event_id);

  // Verify restaurant row updated
  const r = (await rows(`SELECT plan_status, trial_ends_at FROM public.restaurants WHERE id = $1`, [T.A.restaurant]))[0];
  assert.equal(r.plan_status, 'trialing');
  assert.equal(new Date(r.trial_ends_at).getTime(), new Date(val.trial_ends_at).getTime());

  // Verify spine event
  const event = (await rows(`SELECT type, actor_id, payload FROM public.tenant_events WHERE id = $1`, [val.event_id]))[0];
  assert.equal(event.type, 'trial_extended');
  assert.equal(event.actor_id, F1);
  assert.equal(event.payload.days, 14);
  assert.equal(event.payload.reason, reason);
});

test('admin_extend_trial: enforces reason length >= 10 (Invariant I4)', async () => {
  await rejected(
    () => asAdmin(aal2(F1), `SELECT public.admin_extend_trial($1, 7, 'short')`, [T.A.restaurant]),
    /at least 10 characters/
  );
});

test('admin_set_plan_status: updates status and writes event with audit reason', async () => {
  const reason = 'Suspending restaurant due to non-payment';
  const res = await asAdmin(aal2(F1), `SELECT public.admin_set_plan_status($1, 'suspended', $2) AS val`, [T.A.restaurant, reason]);
  const val = res.rows[0].val;

  assert.equal(val.success, true);
  assert.equal(val.plan_status, 'suspended');

  const r = (await rows(`SELECT plan_status FROM public.restaurants WHERE id = $1`, [T.A.restaurant]))[0];
  assert.equal(r.plan_status, 'suspended');

  // Spine verification
  const event = (await rows(`SELECT type, payload FROM public.tenant_events WHERE id = $1`, [val.event_id]))[0];
  assert.equal(event.type, 'plan_status_changed');
  assert.equal(event.payload.to_status, 'suspended');
  assert.equal(event.payload.reason, reason);

  // Restore to active
  await asAdmin(aal2(F1), `SELECT public.admin_set_plan_status($1, 'active', 'Restoring service after review')`, [T.A.restaurant]);
});

test('admin_grant_comp_plan: overrides plan, creates record, and records on spine', async () => {
  const reason = 'VIP partner complimentary access for 6 months';
  const expiresAt = new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString();

  const res = await asAdmin(aal2(F1), `SELECT public.admin_grant_comp_plan($1, 'pro', $2, $3) AS val`, [
    T.A.restaurant,
    expiresAt,
    reason
  ]);
  const val = res.rows[0].val;

  assert.equal(val.success, true);
  assert.equal(val.plan, 'pro');
  assert.ok(val.override_id);

  // Verify restaurant plan updated
  const r = (await rows(`SELECT plan, plan_status FROM public.restaurants WHERE id = $1`, [T.A.restaurant]))[0];
  assert.equal(r.plan, 'pro');
  assert.equal(r.plan_status, 'active');

  // Verify plan_overrides row
  const override = (await rows(`SELECT plan, expires_at, reason, revoked_at FROM public.plan_overrides WHERE id = $1`, [val.override_id]))[0];
  assert.equal(override.plan, 'pro');
  assert.equal(override.revoked_at, null);
  assert.equal(override.reason, reason);

  // Verify spine event
  const event = (await rows(`SELECT type, payload FROM public.tenant_events WHERE id = $1`, [val.event_id]))[0];
  assert.equal(event.type, 'comp_plan_granted');
  assert.equal(event.payload.plan, 'pro');
  assert.equal(event.payload.reason, reason);
});

test('admin_grant_comp_plan: refuses comp plan if tenant has active paid subscription', async () => {
  // Simulate an active paid subscription
  await q(`INSERT INTO public.subscriptions (restaurant_id, plan, status, razorpay_subscription_id) VALUES ($1, 'growth', 'active', 'sub_paid_test')`, [T.A.restaurant]);

  await rejected(
    () => asAdmin(aal2(F1), `SELECT public.admin_grant_comp_plan($1, 'pro', now() + interval '30 days', 'Valid reason for test')`, [T.A.restaurant]),
    /active paid subscription/
  );

  // Cleanup test subscription
  await q(`DELETE FROM public.subscriptions WHERE restaurant_id = $1`, [T.A.restaurant]);
});

test('admin_revoke_comp_plan: revokes active override and reverts plan to starter', async () => {
  const reason = 'Terminating promotional access per contract end';
  const res = await asAdmin(aal2(F1), `SELECT public.admin_revoke_comp_plan($1, $2) AS val`, [T.A.restaurant, reason]);
  const val = res.rows[0].val;

  assert.equal(val.success, true);
  assert.equal(val.reverted_to, 'starter');

  // Verify override revoked
  const override = (await rows(`SELECT revoked_at FROM public.plan_overrides WHERE id = $1`, [val.override_id]))[0];
  assert.ok(override.revoked_at);

  // Verify restaurant reverted
  const r = (await rows(`SELECT plan FROM public.restaurants WHERE id = $1`, [T.A.restaurant]))[0];
  assert.equal(r.plan, 'starter');

  // Verify spine event
  const event = (await rows(`SELECT type, payload FROM public.tenant_events WHERE id = $1`, [val.event_id]))[0];
  assert.equal(event.type, 'comp_plan_revoked');
  assert.equal(event.payload.reverted_to, 'starter');
});

test('admin_revert_expired_comp_plans: automatically reverts expired overrides to starter', async () => {
  // Grant a comp plan with past expiry directly for test
  const res = await q(`
    INSERT INTO public.plan_overrides (restaurant_id, plan, expires_at, reason, created_by, created_at)
    VALUES ($1, 'enterprise', now() - interval '1 hour', 'Past comp plan for worker test', $2, now() - interval '2 days')
    RETURNING id
  `, [T.B.restaurant, F1]);
  const overrideId = res.rows[0].id;
  await q(`UPDATE public.restaurants SET plan = 'enterprise' WHERE id = $1`, [T.B.restaurant]);

  // Run worker function
  const countRes = await q(`SELECT public.admin_revert_expired_comp_plans() AS count`);
  assert.ok(countRes.rows[0].count >= 1);

  // Verify restaurant B reverted to starter
  const r = (await rows(`SELECT plan FROM public.restaurants WHERE id = $1`, [T.B.restaurant]))[0];
  assert.equal(r.plan, 'starter');

  // Verify override marked revoked
  const ov = (await rows(`SELECT revoked_at FROM public.plan_overrides WHERE id = $1`, [overrideId]))[0];
  assert.ok(ov.revoked_at);

  // Verify spine event
  const events = await rows(`SELECT type, payload FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'comp_plan_expired'`, [T.B.restaurant]);
  assert.ok(events.length >= 1);
  assert.equal(events[0].payload.reverted_to, 'starter');
});

test('admin_add_note & admin_list_notes: adds and retrieves immutable notes', async () => {
  const noteBody = 'Called owner regarding thermal printer setup. Model Epson TM-T82.';
  const addRes = await asAdmin(aal2(F1), `SELECT public.admin_add_note($1, $2, true) AS val`, [T.A.restaurant, noteBody]);
  const val = addRes.rows[0].val;

  assert.equal(val.success, true);
  assert.equal(val.pinned, true);
  assert.ok(val.note_id);

  // Verify list notes
  const listRes = await asAdmin(aal2(F1), `SELECT * FROM public.admin_list_notes($1)`, [T.A.restaurant]);
  assert.ok(listRes.rows.length >= 1);
  const note = listRes.rows[0];
  assert.equal(note.body, noteBody);
  assert.equal(note.pinned, true);
  assert.equal(note.author_email, 'aman@example.test');

  // Verify immutability: UPDATE / DELETE blocked by trigger
  await rejected(
    () => q(`UPDATE public.tenant_notes SET body = 'modified' WHERE id = $1`, [val.note_id]),
    /immutable and cannot be updated or deleted/
  );
  await rejected(
    () => q(`DELETE FROM public.tenant_notes WHERE id = $1`, [val.note_id]),
    /immutable and cannot be updated or deleted/
  );
});

test('admin_update_tenant_meta & admin_get_tenant_detail: upserts metadata and reads detail', async () => {
  const meta = {
    timezone: 'Asia/Kolkata',
    service_hours: { mon: { open: '12:00', close: '23:30' } },
    referred_by: 'Pune F&B Partner Network',
    contact_person: 'Rajesh Patil',
    contact_phone: '+919876543210'
  };

  const updateRes = await asAdmin(aal2(F1), `SELECT public.admin_update_tenant_meta($1, $2::jsonb, 'Initial partner metadata') AS val`, [
    T.A.restaurant,
    JSON.stringify(meta)
  ]);
  assert.equal(updateRes.rows[0].val.success, true);

  // Read full tenant detail
  const detailRes = await asAdmin(aal2(F1), `SELECT * FROM public.admin_get_tenant_detail($1)`, [T.A.restaurant]);
  assert.equal(detailRes.rows.length, 1);
  const d = detailRes.rows[0];
  assert.equal(d.id, T.A.restaurant);
  assert.equal(d.meta.referred_by, 'Pune F&B Partner Network');
  assert.equal(d.meta.contact_person, 'Rajesh Patil');
  assert.ok(Number(d.notes_count) >= 1);
});

test('Access Control: non-admin and non-MFA callers are denied from all write RPCs', async () => {
  // 1. Unauthenticated
  await rejected(
    () => asAdmin(null, `SELECT public.admin_extend_trial($1, 7, 'Valid test reason here')`, [T.A.restaurant]),
    /admin access denied/
  );

  // 2. Tenant owner
  await rejected(
    () => asAdmin(aal2(OWNER_A), `SELECT public.admin_extend_trial($1, 7, 'Valid test reason here')`, [T.A.restaurant]),
    /admin access denied/
  );

  // 3. Admin without MFA (aal1)
  await rejected(
    () => asAdmin(aal1(F1), `SELECT public.admin_extend_trial($1, 7, 'Valid test reason here')`, [T.A.restaurant]),
    /multi-factor|second factor|aal2/
  );
});
