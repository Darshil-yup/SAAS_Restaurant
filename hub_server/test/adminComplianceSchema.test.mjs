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

test('compliance access control: non-admin and non-MFA callers are denied', async () => {
  // Non-admin owner
  await rejected(
    () => cloud.as('authenticated', null, () => q('SELECT * FROM public.admin_list_data_requests()')),
    /permission denied/i
  );

  // Kitchen role
  await rejected(
    () => asKitchen(T.A.restaurant, 'SELECT * FROM public.admin_list_data_requests()'),
    /permission denied/i
  );

  // Admin without MFA (aal1)
  await rejected(
    () => asAdmin(aal1(F1), 'SELECT * FROM public.admin_list_data_requests()'),
    /admin access denied/i
  );

  await rejected(
    () => asAdmin(aal1(F1), 'SELECT public.admin_get_access_review_data()'),
    /admin access denied/i
  );

  await rejected(
    () => asAdmin(aal1(F1), 'SELECT public.admin_get_backup_status()'),
    /admin access denied/i
  );
});

test('guest data request workflow (P7-1): logs request, enforces reason, transitions status, verifies spine', async () => {
  // 1. Rejects short reason
  await rejected(
    () => asAdmin(aal2(F1), 'SELECT public.admin_log_data_request($1, $2, $3, $4, $5, $6)', [
      T.A.restaurant, 'erasure', 'sha256_hash_9876543210', 'email', 'Guest requested erasure', 'short'
    ]),
    /reason of at least 10 characters/i
  );

  // 2. Rejects invalid type
  await rejected(
    () => asAdmin(aal2(F1), 'SELECT public.admin_log_data_request($1, $2, $3, $4, $5, $6)', [
      T.A.restaurant, 'invalid_type', 'sha256_hash_9876543210', 'email', 'Guest requested erasure', 'Valid reason over 10 chars'
    ]),
    /Invalid request_type/i
  );

  // 3. Log request
  const [logRes] = await asAdmin(aal2(F1), 'SELECT public.admin_log_data_request($1, $2, $3, $4, $5, $6) AS res', [
    T.A.restaurant, 'erasure', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'email',
    'Customer requested erasure of phone and feedback history', 'Received DPDP request via support email'
  ]);
  assert.equal(logRes.res.success, true);
  const reqId = logRes.res.id;
  assert.ok(reqId);

  // 4. List data requests
  const listRows = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_list_data_requests()');
  const req = listRows.find(r => r.id === reqId);
  assert.ok(req);
  assert.equal(req.restaurant_id, T.A.restaurant);
  assert.equal(req.request_type, 'erasure');
  assert.equal(req.status, 'received');
  assert.equal(req.completed_at, null);
  assert.ok(req.due_at); // 30-day SLA

  // 5. Update status to forwarded_to_hub
  const [fwdRes] = await asAdmin(aal2(F1), 'SELECT public.admin_update_data_request_status($1, $2, $3, $4) AS res', [
    reqId, 'forwarded_to_hub', 'Forwarded to restaurant manager for hub database scrub', 'Forwarded to tenant on-site hub'
  ]);
  assert.equal(fwdRes.res.success, true);
  assert.equal(fwdRes.res.status, 'forwarded_to_hub');

  // 6. Complete request
  const [compRes] = await asAdmin(aal2(F1), 'SELECT public.admin_update_data_request_status($1, $2, $3, $4) AS res', [
    reqId, 'completed', 'Manager confirmed phone number scrubbed from local and cloud databases', 'Hub scrub completed within 48h'
  ]);
  assert.equal(compRes.res.success, true);
  assert.equal(compRes.res.status, 'completed');

  // Check completed_at is stamped
  const [updatedReq] = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_list_data_requests() WHERE id = $1', [reqId]);
  assert.ok(updatedReq.completed_at);
  assert.equal(updatedReq.status, 'completed');

  // Verify chain
  const [chain] = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_verify_chain($1)', [T.A.restaurant]);
  assert.equal(chain.ok, true);
});

test('authority request register (P7-2): logs notice, updates legal review status, lists register', async () => {
  // 1. Log authority notice
  const [authRes] = await asAdmin(aal2(F1), 'SELECT public.admin_log_authority_request($1, $2, $3, $4, $5) AS res', [
    'State GST Department - Maharashtra',
    'GST/NOT/2026/1094',
    'Notice under Sec 67 CGST Act requesting B2B invoice audit records',
    T.A.restaurant,
    'Received official summon from Dy Commissioner'
  ]);
  assert.equal(authRes.res.success, true);
  const authId = authRes.res.id;
  assert.ok(authId);

  // 2. Read register
  let rows = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_list_authority_requests()');
  const record = rows.find(r => r.id === authId);
  assert.ok(record);
  assert.equal(record.authority_name, 'State GST Department - Maharashtra');
  assert.equal(record.request_ref, 'GST/NOT/2026/1094');
  assert.equal(record.status, 'received');

  // 3. Update status through review lifecycle
  await asAdmin(aal2(F1), 'SELECT public.admin_update_authority_request($1, $2, $3, $4)', [
    authId, 'counsel_cleared', 'Legal counsel confirmed valid statutory scope', 'Reviewed by counsel Darshil'
  ]);

  await asAdmin(aal2(F1), 'SELECT public.admin_update_authority_request($1, $2, $3, $4)', [
    authId, 'fulfilled', 'Delivered audit logs to department with formal acknowledgement', 'Summons compliance completed'
  ]);

  rows = await asAdmin(aal2(F1), 'SELECT * FROM public.admin_list_authority_requests()');
  const finalRecord = rows.find(r => r.id === authId);
  assert.equal(finalRecord.status, 'fulfilled');
  assert.match(finalRecord.outcome_summary, /Delivered audit logs/i);
});

test('quarterly access review & certification (P7-3): reviews admins and records certification', async () => {
  // 1. Read access review data
  const [revData] = await asAdmin(aal2(F1), 'SELECT public.admin_get_access_review_data() AS data');
  assert.ok(Array.isArray(revData.data.admins));
  assert.ok(revData.data.admins.length >= 1);
  const aman = revData.data.admins.find(a => a.email === 'aman@example.test');
  assert.ok(aman);
  assert.equal(aman.active, true);
  assert.equal(aman.mfa_enforced, true);

  // 2. Rejects malformed quarter string
  await rejected(
    () => asAdmin(aal2(F1), 'SELECT public.admin_certify_access_review($1, $2, $3)', [
      '2026-bad', 'notes', 'Valid reason of ten plus chars'
    ]),
    /Quarter format must be YYYY-Q/i
  );

  // 3. Certify access review for 2026-Q4
  const [certRes] = await asAdmin(aal2(F1), 'SELECT public.admin_certify_access_review($1, $2, $3) AS res', [
    '2026-Q4', 'Verified all active admin accounts have TOTP MFA enrolled and active duty needs', 'Quarterly access review completed by security lead'
  ]);
  assert.equal(certRes.res.success, true);
  assert.equal(certRes.res.quarter, '2026-Q4');

  // 4. Verify past reviews contains 2026-Q4
  const [afterData] = await asAdmin(aal2(F1), 'SELECT public.admin_get_access_review_data() AS data');
  const pastReview = afterData.data.past_reviews.find(r => r.quarter === '2026-Q4');
  assert.ok(pastReview);
  assert.equal(pastReview.certified_by, 'aman@example.test');
  assert.ok(pastReview.active_admins_count >= 1);
});

test('backup posture report (P7-4): reports PITR, retention, and unmonitored aspects', async () => {
  const [row] = await asAdmin(aal2(F1), 'SELECT public.admin_get_backup_status() AS status');
  const status = row.status;

  assert.ok(status.generated_at);
  assert.equal(status.cloud_database.point_in_time_recovery, 'enabled');
  assert.equal(status.cloud_database.retention_days, 7);
  assert.ok(status.hub_fleet_persistence);
  assert.ok(Array.isArray(status.unmonitored_aspects));
  assert.ok(status.unmonitored_aspects.length >= 1);
});
