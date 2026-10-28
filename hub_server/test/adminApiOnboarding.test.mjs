import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createAdminApp } from '../../admin_api/lib/app.js';
import { makeAdminDb } from '../../admin_api/lib/db.js';
import { hsKeys } from '../../admin_api/lib/keys.js';
import { cloudDb } from './helpers/cloudDb.mjs';
import { createApp as createOperatorApp } from '../../signup_server/server.js';
import { pgrestServiceClient } from './helpers/pgrest.mjs';

const SECRET = 's'.repeat(64);
const OPERATOR_TOKEN = 'operator_token_test_12345678901234567890'; // >= 32 chars
const F1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const F2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';

let cloud;
let T;
let adminServer;
let adminBase;
let operatorServer;
let operatorBase;
let clock = Date.parse('2026-10-28T01:00:00.000Z');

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

  // Start operator service with cloud
  const service = pgrestServiceClient(cloud);
  const operatorCloud = {
    ...service,
    rpc: async (fn, args) => {
      const keys = Object.keys(args);
      const params = keys.map(k => args[k]);
      const call = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
      try {
        const res = await cloud.as('service_role', null, () =>
          cloud.pg.query(`SELECT * FROM public.${fn}(${call})`, params)
        );
        return { data: res.rows, error: null };
      } catch (e) {
        return { data: null, error: e };
      }
    }
  };
  const operatorApp = createOperatorApp({
    cloud: operatorCloud,
    operatorToken: OPERATOR_TOKEN,
    now: () => clock
  });
  const op = await serve(operatorApp);
  operatorServer = op.server;
  operatorBase = op.url;

  // Start admin api app
  const db = makeAdminDb({
    query: (sql, params) => cloud.pg.query(sql, params),
    transaction: fn => cloud.pg.transaction(fn)
  });
  const keys = hsKeys(SECRET, 'authenticated');
  const app = createAdminApp({
    db,
    keys,
    config: {
      webOrigins: ['http://localhost:5173'],
      operatorServiceUrl: operatorBase,
      operatorToken: OPERATOR_TOKEN
    },
    now: () => clock
  });
  const adm = await serve(app);
  adminServer = adm.server;
  adminBase = adm.url;
});

after(async () => {
  if (adminServer) await stop(adminServer);
  if (operatorServer) await stop(operatorServer);
  await cloud?.close();
});

test('POST /api/provision: validates reason, forwards to operator service, attaches metadata', async () => {
  const tok = token(F1);

  // 1. Rejects short reason (< 10 chars)
  const shortRes = await callAdmin('POST', '/api/provision', {
    tok,
    body: { name: 'New Bistro', city: 'Pune', reason: 'too short' }
  });
  assert.equal(shortRes.status, 400);
  assert.match(shortRes.json.error, /reason of at least 10 characters/i);

  // 2. Rejects missing name
  const noNameRes = await callAdmin('POST', '/api/provision', {
    tok,
    body: { city: 'Pune', reason: 'Valid reason of ten plus chars' }
  });
  assert.equal(noNameRes.status, 400);
  assert.match(noNameRes.json.error, /restaurant name is required/i);

  // 3. Successful provision
  const res = await callAdmin('POST', '/api/provision', {
    tok,
    body: {
      name: 'Bombay Brasserie',
      city: 'Mumbai',
      cuisine: 'North Indian',
      plan: 'pro',
      referred_by: 'Zomato Partner West',
      contact_person: 'Rahul Sharma',
      contact_phone: '+919876543210',
      reason: 'Onboarding new enterprise franchise lead'
    }
  });

  assert.equal(res.status, 201);
  assert.ok(res.json.restaurant_id);
  assert.ok(res.json.hub_provisioning_secret);
  assert.ok(res.json.pairing_code);
  assert.ok(res.json.next_steps);

  const restaurantId = res.json.restaurant_id;

  // Verify onboarding state was created and metadata attached
  const onbRes = await callAdmin('GET', `/api/tenants/${restaurantId}/onboarding`, { tok });
  assert.equal(onbRes.status, 200);
  const onb = onbRes.json.onboarding;
  assert.equal(onb.restaurant_name, 'Bombay Brasserie');
  assert.equal(onb.plan, 'pro');
  assert.equal(onb.referred_by, 'Zomato Partner West');
  assert.equal(onb.contact_person, 'Rahul Sharma');
  assert.equal(onb.completed_count, 0);
  assert.equal(onb.ready_for_golive, false);
});

test('GET & PUT /api/tenants/:id/onboarding: updates steps and verifies go-live readiness', async () => {
  const tok = token(F1);

  // 1. 404 for non-existent restaurant
  const notFound = await callAdmin('GET', '/api/tenants/00000000-0000-0000-0000-000000000000/onboarding', { tok });
  assert.equal(notFound.status, 404);

  // 2. Reject short reason on PUT
  const shortReason = await callAdmin('PUT', `/api/tenants/${T.A.restaurant}/onboarding/hub_installed`, {
    tok,
    body: { completed: true, notes: 'NUC active', reason: 'short' }
  });
  assert.equal(shortReason.status, 400);

  // 3. Reject invalid checklist item key
  const badKey = await callAdmin('PUT', `/api/tenants/${T.A.restaurant}/onboarding/invalid_step`, {
    tok,
    body: { completed: true, notes: 'Bad step', reason: 'Legitimate reason for rejection' }
  });
  assert.equal(badKey.status, 400);

  // 4. Update step successfully
  const putRes = await callAdmin('PUT', `/api/tenants/${T.A.restaurant}/onboarding/hub_installed`, {
    tok,
    body: { completed: true, notes: 'Installed on Debian mini PC', reason: 'Field technician completed on-site setup' }
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.json.success, true);
  assert.equal(putRes.json.key, 'hub_installed');

  // 5. Read back onboarding state
  const readRes = await callAdmin('GET', `/api/tenants/${T.A.restaurant}/onboarding`, { tok });
  assert.equal(readRes.status, 200);
  assert.equal(readRes.json.onboarding.completed_count, 1);
  assert.equal(readRes.json.onboarding.checklist.hub_installed.completed, true);
  assert.equal(readRes.json.onboarding.checklist.hub_installed.notes, 'Installed on Debian mini PC');
});

test('GET /api/onboarding and GET /api/partners: returns global boards and reports', async () => {
  const tok = token(F1);

  // Onboarding board list
  const listRes = await callAdmin('GET', '/api/onboarding?limit=50', { tok });
  assert.equal(listRes.status, 200);
  assert.ok(Array.isArray(listRes.json.tenants));
  assert.ok(listRes.json.tenants.length >= 2);

  // Partner report
  const partnerRes = await callAdmin('GET', '/api/partners', { tok });
  assert.equal(partnerRes.status, 200);
  assert.ok(Array.isArray(partnerRes.json.report));
  const zomato = partnerRes.json.report.find(p => p.partner_name === 'Zomato Partner West');
  assert.ok(zomato, 'Zomato Partner West found in partner report');
  assert.equal(zomato.total_referrals, 1);
  assert.equal(zomato.active_tenants, 0); // trial plan
});
