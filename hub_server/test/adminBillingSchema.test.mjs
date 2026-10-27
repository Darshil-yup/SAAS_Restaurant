import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

import { cloudDb } from './helpers/cloudDb.mjs';

const F1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const F2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
const OWNER_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let cloud;
let T;

const aal2 = sub => ({ sub, aal: 'aal2', role: 'authenticated' });
const aal1 = sub => ({ sub, aal: 'aal1', role: 'authenticated' });

const q = (sql, params) => cloud.pg.query(sql, params);
const rows = async (sql, params) => (await q(sql, params)).rows;

const asAdmin = (claims, sql, params) => cloud.as('kullina_admin', null, async () => {
  await q(`SELECT set_config('request.jwt.claims', $1, false)`, [claims === null ? '' : JSON.stringify(claims)]);
  try { return (await q(sql, params)).rows; } finally { await q(`SELECT set_config('request.jwt.claims', '', false)`); }
});

const asKitchen = (restaurantId, sql, params) => cloud.as('authenticated', null, async () => {
  const claims = { role: 'kitchen', restaurant_id: restaurantId, sub: 'kitchen-device-1' };
  await q(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]);
  try { return (await q(sql, params)).rows; } finally { await q(`SELECT set_config('request.jwt.claims', '', false)`); }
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
  await cloud?.close();
});

test('admin_billing_metrics: returns aggregate metrics and explicit formula definitions', async () => {
  // Setup baseline states:
  // Tenant A: pro, active
  // Tenant B: starter, trialing
  await q("UPDATE public.restaurants SET plan = 'pro', plan_status = 'active' WHERE id = $1", [T.A.restaurant]);
  await q("UPDATE public.restaurants SET plan = 'starter', plan_status = 'trialing' WHERE id = $1", [T.B.restaurant]);

  const metricsRows = await asAdmin(aal2(F1), 'SELECT public.admin_billing_metrics() AS metrics');
  assert.equal(metricsRows.length, 1);
  const m = metricsRows[0].metrics;

  assert.ok(typeof m.mrr_inr === 'number');
  assert.ok(typeof m.arr_inr === 'number');
  assert.equal(m.arr_inr, m.mrr_inr * 12);
  assert.ok(m.active_count >= 1);
  assert.ok(m.trialing_count >= 1);
  assert.equal(m.paid_active_count, 1);
  assert.equal(m.mrr_inr, 2499); // Pro plan rate

  // Formula definitions
  assert.ok(m.definitions);
  assert.match(m.definitions.mrr, /Pro \(Rs 2,499\/mo\) and Enterprise/i);
  assert.match(m.definitions.churn_rate, /churned \/ \(paid_active \+ churned\)/i);
  assert.match(m.definitions.conversion_rate, /converted \/ total_matured_trials/i);
  assert.match(m.definitions.dunning_grace_days, /7-day standard grace window/i);
});

test('admin_billing_metrics: excludes comped plans from MRR calculation', async () => {
  // Grant Tenant A a comped plan override
  await asAdmin(
    aal2(F1),
    "SELECT public.admin_grant_comp_plan($1, 'pro', now() + interval '30 days', 'Partner pilot promotional override')",
    [T.A.restaurant]
  );

  const metricsRows = await asAdmin(aal2(F1), 'SELECT public.admin_billing_metrics() AS metrics');
  const m = metricsRows[0].metrics;

  assert.equal(m.comped_count, 1);
  assert.equal(m.paid_active_count, 0); // Excluded because of active override
  assert.equal(m.mrr_inr, 0); // No paying revenue from comped tenant

  // Revoke comp plan to restore
  await asAdmin(
    aal2(F1),
    "SELECT public.admin_revoke_comp_plan($1, 'Promotion ended revert to paid')",
    [T.A.restaurant]
  );
  await q("UPDATE public.restaurants SET plan = 'pro', plan_status = 'active' WHERE id = $1", [T.A.restaurant]);
});

test('admin_dunning_queue: lists past_due tenants with days in grace and actionable status', async () => {
  // Put Tenant B in past_due with current_period_end 4 days ago
  await q(
    "UPDATE public.restaurants SET plan = 'pro', plan_status = 'past_due', current_period_end = now() - interval '4 days' WHERE id = $1",
    [T.B.restaurant]
  );

  // Add a failed subscription event
  await q(
    `INSERT INTO public.subscription_events (restaurant_id, event, applied_plan_status, payload, received_at)
     VALUES ($1, 'subscription.payment.failed', 'past_due', '{"error":{"description":"Card expired"}}'::jsonb, now() - interval '4 days')`,
    [T.B.restaurant]
  );

  const dunning = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_dunning_queue(10)');
  const tenantB = dunning.find(d => d.restaurant_id === T.B.restaurant);

  assert.ok(tenantB, 'Tenant B should appear in dunning queue');
  assert.equal(tenantB.plan_status, 'past_due');
  assert.equal(tenantB.plan, 'pro');
  assert.equal(tenantB.grace_period_days, 7);
  assert.ok(tenantB.days_in_grace >= 4);
  assert.equal(tenantB.in_grace, true); // 4 days <= 7 days
  assert.match(tenantB.last_payment_event, /fail|past_due/i);
  assert.match(tenantB.next_action, /Manual follow-up required/i);
});

test('admin_dunning_queue: marks tenants past 7 days as degraded to Starter limits', async () => {
  // Update Tenant B period end to 10 days ago
  await q(
    "UPDATE public.restaurants SET plan_status = 'past_due', current_period_end = now() - interval '10 days' WHERE id = $1",
    [T.B.restaurant]
  );

  const dunning = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_dunning_queue(10)');
  const tenantB = dunning.find(d => d.restaurant_id === T.B.restaurant);

  assert.ok(tenantB);
  assert.ok(tenantB.days_in_grace >= 10);
  assert.equal(tenantB.in_grace, false); // 10 days > 7 days
  assert.match(tenantB.next_action, /Grace expired - degraded to Starter limits/i);

  // Restore Tenant B
  await q("UPDATE public.restaurants SET plan_status = 'trialing', current_period_end = NULL WHERE id = $1", [T.B.restaurant]);
});

test('Access Control: non-admin and non-MFA callers are denied from billing RPCs', async () => {
  // Non-MFA caller denied
  await rejected(
    () => asAdmin(aal1(F1), 'SELECT public.admin_billing_metrics()'),
    /access denied/i
  );
  await rejected(
    () => asAdmin(aal1(F1), 'SELECT * FROM public.admin_dunning_queue(10)'),
    /access denied/i
  );

  // Tenant staff denied
  await rejected(
    () => asKitchen(T.A.restaurant, 'SELECT public.admin_billing_metrics()'),
    /permission denied/i
  );
  await rejected(
    () => asKitchen(T.A.restaurant, 'SELECT * FROM public.admin_dunning_queue(10)'),
    /permission denied/i
  );
});
