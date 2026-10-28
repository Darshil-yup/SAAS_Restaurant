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
  await q(`INSERT INTO public.admin_users (user_id, email, display_name, active) VALUES ($1, 'aman@example.test', 'Aman', true)`, [F1]);
});

after(async () => {
  await cloud?.close();
});

test('onboarding authorization: unauthenticated, non-MFA, and non-admin calls are denied', async () => {
  // 1. Non-admin owner
  await rejected(
    () => cloud.as('authenticated', null, () => q('SELECT public.admin_get_onboarding($1)', [T.A.restaurant])),
    /permission denied/i
  );

  // 2. Kitchen role
  await rejected(
    () => asKitchen(T.A.restaurant, 'SELECT public.admin_get_onboarding($1)', [T.A.restaurant]),
    /permission denied/i
  );

  // 3. Admin without MFA (aal1)
  await rejected(
    () => asAdmin(aal1(F1), 'SELECT public.admin_get_onboarding($1)', [T.A.restaurant]),
    /admin access denied/i
  );

  await rejected(
    () => asAdmin(aal1(F1), 'SELECT public.admin_update_onboarding_item($1, $2, $3, $4, $5)', [
      T.A.restaurant, 'hub_installed', true, 'Installed on NUC', 'Completed by engineer on site'
    ]),
    /admin access denied/i
  );

  await rejected(
    () => asAdmin(aal1(F1), 'SELECT * FROM public.admin_list_onboarding()'),
    /admin access denied/i
  );

  await rejected(
    () => asAdmin(aal1(F1), 'SELECT public.admin_partner_report()'),
    /admin access denied/i
  );
});

test('admin_get_onboarding: returns default empty checklist and counts for uninitialized tenant', async () => {
  const [row] = await asAdmin(aal2(F1), 'SELECT public.admin_get_onboarding($1) AS res', [T.A.restaurant]);
  const data = row.res;

  assert.equal(data.restaurant_id, T.A.restaurant);
  assert.equal(data.restaurant_name, 'Restaurant A');
  assert.equal(data.completed_count, 0);
  assert.equal(data.total_count, 8);
  assert.equal(data.ready_for_golive, false);
  assert.ok(data.checklist);
  assert.equal(Object.keys(data.checklist).length, 0);
  assert.equal(data.hub.state, 'never');
});

test('admin_update_onboarding_item: validates key and audit reason length', async () => {
  // Invalid key
  await rejected(
    () => asAdmin(aal2(F1), 'SELECT public.admin_update_onboarding_item($1, $2, $3, $4, $5)', [
      T.A.restaurant, 'invalid_key', true, 'note', 'Valid reason over 10 chars'
    ]),
    /Invalid onboarding checklist item/i
  );

  // Short reason (< 10 chars)
  await rejected(
    () => asAdmin(aal2(F1), 'SELECT public.admin_update_onboarding_item($1, $2, $3, $4, $5)', [
      T.A.restaurant, 'hub_installed', true, 'note', 'too short'
    ]),
    /reason of at least 10 characters/i
  );
});

test('admin_update_onboarding_item: updates checklist items, records event on spine, updates ready status', async () => {
  const steps = [
    ['hub_installed', 'NUC configured on LAN 192.168.1.100'],
    ['pairing_done', '3 waiter devices paired and tested'],
    ['menu_imported', 'Imported 45 items from Petpooja CSV'],
    ['printers_mapped', 'Kitchen printer TSP100 mapped to station 1'],
    ['gst_verified', 'GSTIN verified on portal: 27AAAAA0000A1Z5'],
    ['test_bill_settled', 'Settled Rs 150 test bill with UPI QR'],
    ['staff_invited', 'Captain and 2 waiters onboarded with PINs'],
    ['owner_trained', 'Conducted 30-min training session with owner']
  ];

  // Update first 7 steps
  for (let i = 0; i < 7; i++) {
    const [key, notes] = steps[i];
    const [res] = await asAdmin(aal2(F1), 'SELECT public.admin_update_onboarding_item($1, $2, $3, $4, $5) AS res', [
      T.A.restaurant, key, true, notes, `Step ${key} verified during onboarding run`
    ]);
    assert.equal(res.res.success, true);
    assert.equal(res.res.key, key);
  }

  // Check state: 7 of 8 completed, not yet ready
  let [row] = await asAdmin(aal2(F1), 'SELECT public.admin_get_onboarding($1) AS res', [T.A.restaurant]);
  assert.equal(row.res.completed_count, 7);
  assert.equal(row.res.ready_for_golive, false);
  assert.equal(row.res.checklist.hub_installed.completed, true);
  assert.equal(row.res.checklist.hub_installed.notes, 'NUC configured on LAN 192.168.1.100');

  // Update last step
  const [key, notes] = steps[7];
  await asAdmin(aal2(F1), 'SELECT public.admin_update_onboarding_item($1, $2, $3, $4, $5) AS res', [
    T.A.restaurant, key, true, notes, `Step ${key} completed by support lead`
  ]);

  // Check state: 8 of 8 completed, ready for go-live
  [row] = await asAdmin(aal2(F1), 'SELECT public.admin_get_onboarding($1) AS res', [T.A.restaurant]);
  assert.equal(row.res.completed_count, 8);
  assert.equal(row.res.ready_for_golive, true);

  // Verify spine chain is intact
  const [chain] = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_verify_chain($1)', [T.A.restaurant]);
  assert.equal(chain.ok, true);
  assert.ok(chain.checked >= 8);
});

test('admin_list_onboarding: lists all tenants ordered by go-live readiness', async () => {
  const rows = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_list_onboarding(10)');
  assert.ok(rows.length >= 2);

  // Tenant B has 0 completed steps, Tenant A has 8
  // Since order is `ready_for_golive ASC, created_at DESC`, non-ready tenants appear first
  const b = rows.find(r => r.restaurant_id === T.B.restaurant);
  const a = rows.find(r => r.restaurant_id === T.A.restaurant);

  assert.ok(b);
  assert.ok(a);
  assert.equal(b.completed_count, 0);
  assert.equal(b.ready_for_golive, false);
  assert.equal(a.completed_count, 8);
  assert.equal(a.ready_for_golive, true);
});

test('admin_partner_report: aggregates tenant count and MRR by referral partner', async () => {
  // Set referred_by on metadata
  await q("UPDATE public.tenant_admin_meta SET referred_by = 'Zomato Reseller West' WHERE restaurant_id = $1", [T.A.restaurant]);
  await q("UPDATE public.restaurants SET plan = 'pro', plan_status = 'active' WHERE id = $1", [T.A.restaurant]);

  // Set Tenant B as organic/unassigned
  await q("UPDATE public.tenant_admin_meta SET referred_by = NULL WHERE restaurant_id = $1", [T.B.restaurant]);
  await q("UPDATE public.restaurants SET plan = 'starter', plan_status = 'trialing' WHERE id = $1", [T.B.restaurant]);

  const [row] = await asAdmin(aal2(F1), 'SELECT public.admin_partner_report() AS report');
  const report = row.report;

  assert.ok(Array.isArray(report));
  const partnerA = report.find(p => p.partner_name === 'Zomato Reseller West');
  const organic = report.find(p => p.partner_name === 'Direct / Organic');

  assert.ok(partnerA, 'partnerA found');
  assert.equal(partnerA.total_referrals, 1);
  assert.equal(partnerA.active_tenants, 1);
  assert.equal(partnerA.mrr_inr, 2499);

  assert.ok(organic, 'organic found');
  assert.ok(organic.total_referrals >= 1);
  assert.ok(organic.trialing_tenants >= 1);
});
