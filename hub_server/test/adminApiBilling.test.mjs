import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

import { createAdminApp } from '../../admin_api/lib/app.js';
import { makeAdminDb } from '../../admin_api/lib/db.js';
import { hsKeys } from '../../admin_api/lib/keys.js';
import { cloudDb } from './helpers/cloudDb.mjs';
import { createApp as createOperatorApp } from '../../signup_server/server.js';
import { pgrestServiceClient } from './helpers/pgrest.mjs';
import { signInternalRequest } from '../../signup_server/lib/internalAdminRoutes.js';

// Phase 5 Admin API & Internal Signed Route Tests:
// - GET /api/billing/metrics
// - GET /api/billing/dunning
// - POST /api/tenants/:id/subscription/cancel (signed internal call)
// - POST /api/tenants/:id/subscription/change-plan (signed internal call)
// - Internal route verification: replay protection, bad signature rejection

const SECRET = 's'.repeat(64);
const OPERATOR_SECRET = 'internal_admin_secret_test_12345';
const F1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const F2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';

let cloud;
let T;
let adminServer;
let adminBase;
let operatorServer;
let operatorBase;
let clock = Date.parse('2026-10-28T00:30:00.000Z');
const razorpayCalls = [];

const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
function token(sub, over = {}) {
  const sec = Math.floor(clock / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub, aal: 'aal2', aud: 'authenticated', role: 'authenticated', iat: sec - 10, exp: sec + 900, email: 'founder@example.test', ...over });
  return `${head}.${body}.${crypto.createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url')}`;
}

async function serve(app) {
  const s = await new Promise(resolve => { const srv = app.listen(0, '127.0.0.1', () => resolve(srv)); });
  return { server: s, url: `http://127.0.0.1:${s.address().port}` };
}
const stop = s => new Promise(resolve => s.close(resolve));

async function callAdmin(method, path, { tok, headers = {}, body } = {}) {
  const reqHeaders = { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers };
  if (body && !reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(adminBase + path, {
    method,
    headers: reqHeaders,
    body: typeof body === 'object' ? JSON.stringify(body) : body,
    redirect: 'manual'
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  cloud = await cloudDb();
  const q = (sql, params) => cloud.pg.query(sql, params);
  await q(`DELETE FROM public.restaurants WHERE id IN ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')`);
  T = await cloud.seedTenants();

  for (const [id, email] of [[F1, 'aman@example.test'], [F2, 'darshil@example.test']]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, email]);
  }
  await q(`SELECT public.seed_admin_user('aman@example.test', 'Aman')`);
  await q(`SELECT public.seed_admin_user('darshil@example.test', 'Darshil')`);

  // Set up mock Razorpay
  const razorpay = {
    configured: () => true,
    createSubscription: async payload => { razorpayCalls.push(['create', payload]); return { ok: true, data: { id: 'sub_test_1', status: 'created' } }; },
    cancelSubscription: async (id, opts) => { razorpayCalls.push(['cancel', id, opts]); return { ok: true, data: { id, status: 'cancelled' } }; },
    changePlan: async (id, opts) => { razorpayCalls.push(['change', id, opts]); return { ok: true, data: { id, plan_id: opts.planId } }; },
    fetchSubscription: async id => ({ ok: true, data: { id, status: 'active', current_start: 1792000000, current_end: 1795000000 } })
  };

  // Start operator service
  const service = pgrestServiceClient(cloud);
  const operatorCloud = {
    from: service.from,
    auth: { getUser: async () => ({ data: { user: null }, error: { message: 'not used' } }) }
  };
  const opApp = createOperatorApp({
    cloud: operatorCloud,
    razorpay,
    env: { RAZORPAY_PLAN_PRO: 'plan_pro_live', RAZORPAY_PLAN_ENTERPRISE: 'plan_ent_live', INTERNAL_ADMIN_SECRET: OPERATOR_SECRET },
    operatorToken: 'op_token',
    internalAdminSecret: OPERATOR_SECRET,
    now: () => clock,
    minGapMs: 0
  });
  const opSrv = await serve(opApp);
  operatorServer = opSrv.server;
  operatorBase = opSrv.url;

  // Start admin API pointing to operator service
  const db = makeAdminDb({ transaction: fn => cloud.pg.transaction(fn) });
  const keys = hsKeys(SECRET, 'authenticated');
  const app = createAdminApp({
    db,
    keys,
    config: {
      webOrigins: ['https://admin.kullina.test'],
      ipAllowlist: null,
      operatorServiceUrl: operatorBase,
      operatorServiceSecret: OPERATOR_SECRET
    },
    now: () => clock
  });
  const admSrv = await serve(app);
  adminServer = admSrv.server;
  adminBase = admSrv.url;
});

after(async () => {
  if (adminServer) await stop(adminServer);
  if (operatorServer) await stop(operatorServer);
  await cloud?.close();
});

test('GET /api/billing/metrics returns aggregate MRR and formula definitions', async () => {
  await cloud.pg.query("UPDATE public.restaurants SET plan = 'pro', plan_status = 'active' WHERE id = $1", [T.A.restaurant]);

  const res = await callAdmin('GET', '/api/billing/metrics', { tok: token(F1) });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.ok(res.json.metrics);
  assert.equal(typeof res.json.metrics.mrr_inr, 'number');
  assert.equal(typeof res.json.metrics.arr_inr, 'number');
  assert.ok(res.json.metrics.definitions.mrr);
  assert.ok(res.json.metrics.definitions.churn_rate);
  assert.ok(res.json.metrics.definitions.conversion_rate);
});

test('GET /api/billing/dunning returns dunning queue with actionable status', async () => {
  await cloud.pg.query(
    "UPDATE public.restaurants SET plan = 'pro', plan_status = 'past_due', current_period_end = now() - interval '3 days' WHERE id = $1",
    [T.B.restaurant]
  );

  const res = await callAdmin('GET', '/api/billing/dunning?limit=10', { tok: token(F1) });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.ok(Array.isArray(res.json.dunning));
  const tenantB = res.json.dunning.find(d => d.restaurant_id === T.B.restaurant);
  assert.ok(tenantB);
  assert.equal(tenantB.plan_status, 'past_due');
  assert.equal(tenantB.in_grace, true);
  assert.match(tenantB.next_action, /auto-retry/i);
});

test('Internal route security: rejects missing, bad, or expired signatures', async () => {
  const path = `/internal/subscriptions/${T.A.restaurant}/cancel`;
  const timestamp = new Date(clock).toISOString();

  // 1. Missing signature
  const res1 = await fetch(`${operatorBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Timestamp': timestamp },
    body: JSON.stringify({ reason: 'testing no sig' })
  });
  assert.equal(res1.status, 401);
  const j1 = await res1.json();
  assert.equal(j1.code, 'MISSING_SIGNATURE');

  // 2. Bad signature
  const res2 = await fetch(`${operatorBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Timestamp': timestamp, 'X-Admin-Signature': 'deadbeef'.repeat(8) },
    body: JSON.stringify({ reason: 'testing bad sig' })
  });
  assert.equal(res2.status, 401);
  const j2 = await res2.json();
  assert.equal(j2.code, 'BAD_SIGNATURE');

  // 3. Expired timestamp (> 5 minutes drift)
  const staleTimestamp = new Date(clock - 600000).toISOString();
  const staleSig = signInternalRequest({ method: 'POST', path, timestamp: staleTimestamp, body: {}, secret: OPERATOR_SECRET });
  const res3 = await fetch(`${operatorBase}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Timestamp': staleTimestamp, 'X-Admin-Signature': staleSig },
    body: '{}'
  });
  assert.equal(res3.status, 401);
  const j3 = await res3.json();
  assert.equal(j3.code, 'TIMESTAMP_OUT_OF_RANGE');
});

test('POST /api/tenants/:id/subscription/cancel executes signed cancel via operator service and logs spine event', async () => {
  // Seed active subscription row for Tenant A
  await cloud.pg.query(
    `INSERT INTO public.subscriptions (restaurant_id, razorpay_subscription_id, razorpay_plan_id, status, plan)
     VALUES ($1, 'sub_active_test_1', 'plan_pro_live', 'active', 'pro')
     ON CONFLICT (razorpay_subscription_id) DO NOTHING`,
    [T.A.restaurant]
  );

  // Enforce reason >= 10 chars
  const shortRes = await callAdmin('POST', `/api/tenants/${T.A.restaurant}/subscription/cancel`, {
    tok: token(F1),
    body: { reason: 'too short' }
  });
  assert.equal(shortRes.status, 400);

  // Valid cancel
  const res = await callAdmin('POST', `/api/tenants/${T.A.restaurant}/subscription/cancel`, {
    tok: token(F1),
    body: { reason: 'Merchant requested immediate cancellation due to store closure' }
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.ok(res.json.subscription);

  // Check that Razorpay was called
  const lastCall = razorpayCalls[razorpayCalls.length - 1];
  assert.equal(lastCall[0], 'cancel');
  assert.equal(lastCall[1], 'sub_active_test_1');

  // Check spine event
  const events = (await cloud.pg.query(
    "SELECT * FROM public.tenant_events WHERE restaurant_id = $1 AND type = 'admin.subscription.cancelled'",
    [T.A.restaurant]
  )).rows;
  assert.ok(events.length >= 1);
});

test('POST /api/tenants/:id/subscription/change-plan executes signed plan change', async () => {
  const res = await callAdmin('POST', `/api/tenants/${T.A.restaurant}/subscription/change-plan`, {
    tok: token(F1),
    body: { plan: 'enterprise', reason: 'Upgraded customer to enterprise tier with custom seating' }
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.equal(res.json.subscription.plan_change_to, 'enterprise');

  const lastCall = razorpayCalls[razorpayCalls.length - 1];
  assert.equal(lastCall[0], 'change');
  assert.equal(lastCall[1], 'sub_active_test_1');
});

test('POST /api/tenants/:id/subscription/sync fetches live status from Razorpay', async () => {
  const res = await callAdmin('POST', `/api/tenants/${T.A.restaurant}/subscription/sync`, {
    tok: token(F1)
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.equal(res.json.subscription.status, 'active');
});
