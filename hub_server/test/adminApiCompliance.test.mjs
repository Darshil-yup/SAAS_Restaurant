import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createAdminApp } from '../../admin_api/lib/app.js';
import { makeAdminDb } from '../../admin_api/lib/db.js';
import { hsKeys } from '../../admin_api/lib/keys.js';
import { cloudDb } from './helpers/cloudDb.mjs';

const SECRET = 's'.repeat(64);
const F1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const F2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';

let cloud;
let T;
let adminServer;
let adminBase;
let clock = Date.parse('2026-10-28T02:00:00.000Z');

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

  const db = makeAdminDb({
    query: (sql, params) => cloud.pg.query(sql, params),
    transaction: fn => cloud.pg.transaction(fn)
  });
  const keys = hsKeys(SECRET, 'authenticated');
  const app = createAdminApp({
    db,
    keys,
    config: { webOrigins: ['http://localhost:5173'] },
    now: () => clock
  });
  const adm = await serve(app);
  adminServer = adm.server;
  adminBase = adm.url;
});

after(async () => {
  if (adminServer) await stop(adminServer);
  await cloud?.close();
});

test('Guest Data Requests API (P7-1): creates, lists, and updates status with Invariant I4 enforcement', async () => {
  const tok = token(F1);

  // 1. Rejects short reason on POST
  const shortPost = await callAdmin('POST', '/api/compliance/data-requests', {
    tok,
    body: {
      restaurant_id: T.A.restaurant,
      request_type: 'erasure',
      guest_identifier_hash: 'hash_12345678',
      reason: 'too short'
    }
  });
  assert.equal(shortPost.status, 400);

  // 2. Successful creation
  const postRes = await callAdmin('POST', '/api/compliance/data-requests', {
    tok,
    body: {
      restaurant_id: T.A.restaurant,
      request_type: 'erasure',
      guest_identifier_hash: 'd8578edf8458ce06fbc5bb76a58c5ca4',
      channel: 'email',
      notes: 'Customer asked for removal of personal phone and loyalty history',
      reason: 'Formal DPDP erasure request logged by support lead'
    }
  });
  assert.equal(postRes.status, 201);
  assert.equal(postRes.json.success, true);
  const requestId = postRes.json.id;
  assert.ok(requestId);

  // 3. List data requests
  const listRes = await callAdmin('GET', '/api/compliance/data-requests', { tok });
  assert.equal(listRes.status, 200);
  assert.ok(Array.isArray(listRes.json.requests));
  const found = listRes.json.requests.find(r => r.id === requestId);
  assert.ok(found);
  assert.equal(found.status, 'received');
  assert.equal(found.request_type, 'erasure');

  // 4. Update status with short reason rejected
  const shortPut = await callAdmin('PUT', `/api/compliance/data-requests/${requestId}/status`, {
    tok,
    body: { status: 'forwarded_to_hub', reason: 'short' }
  });
  assert.equal(shortPut.status, 400);

  // 5. Update status to completed
  const putRes = await callAdmin('PUT', `/api/compliance/data-requests/${requestId}/status`, {
    tok,
    body: {
      status: 'completed',
      notes: 'Scrubbed customer record on hub local storage and verified sync',
      reason: 'Hub technician executed local sqlite purge'
    }
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.json.status, 'completed');
});

test('Authority Requests API (P7-2): logs legal requests, lists register, and updates legal review status', async () => {
  const tok = token(F1);

  // 1. Rejects short reason
  const shortRes = await callAdmin('POST', '/api/compliance/authority-requests', {
    tok,
    body: {
      authority_name: 'Commercial Tax Office',
      request_ref: 'REF-2026-101',
      scope_description: 'Audit scope',
      reason: 'short'
    }
  });
  assert.equal(shortRes.status, 400);

  // 2. Log authority request
  const postRes = await callAdmin('POST', '/api/compliance/authority-requests', {
    tok,
    body: {
      authority_name: 'State Tax Department - Investigation Wing',
      request_ref: 'STD/INV/2026/8942',
      scope_description: 'Summons under Sec 70 CGST Act for restaurant transaction summary',
      restaurant_id: T.A.restaurant,
      reason: 'Official summons served at registered office'
    }
  });
  assert.equal(postRes.status, 201);
  const reqId = postRes.json.id;
  assert.ok(reqId);

  // 3. List authority requests
  const listRes = await callAdmin('GET', '/api/compliance/authority-requests', { tok });
  assert.equal(listRes.status, 200);
  const item = listRes.json.requests.find(r => r.id === reqId);
  assert.ok(item);
  assert.equal(item.authority_name, 'State Tax Department - Investigation Wing');
  assert.equal(item.status, 'received');

  // 4. Update status to counsel_cleared
  const putRes = await callAdmin('PUT', `/api/compliance/authority-requests/${reqId}`, {
    tok,
    body: {
      status: 'counsel_cleared',
      outcome_summary: 'Legal counsel confirmed summons validity and narrow disclosure scope',
      reason: 'Counsel review completed by external advocate'
    }
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.json.status, 'counsel_cleared');
});

test('Access Review & Backup Status API (P7-3 & P7-4): reads review data, certifies quarter, reports backup', async () => {
  const tok = token(F1);

  // 1. Read access review data
  const revRes = await callAdmin('GET', '/api/compliance/access-review', { tok });
  assert.equal(revRes.status, 200);
  assert.ok(Array.isArray(revRes.json.admins));
  assert.ok(revRes.json.admins.length >= 1);

  // 2. Certify quarterly review
  const certRes = await callAdmin('POST', '/api/compliance/access-review/certify', {
    tok,
    body: {
      quarter: '2026-Q4',
      notes: 'Reviewed all active accounts, verified 100% MFA enrollment and no stale logins',
      reason: 'Quarterly compliance security review completed'
    }
  });
  assert.equal(certRes.status, 200);
  assert.equal(certRes.json.quarter, '2026-Q4');

  // 3. Read backup status
  const bkpRes = await callAdmin('GET', '/api/compliance/backup-status', { tok });
  assert.equal(bkpRes.status, 200);
  assert.equal(bkpRes.json.cloud_database.point_in_time_recovery, 'enabled');
  assert.equal(bkpRes.json.cloud_database.retention_days, 7);
  assert.ok(bkpRes.json.unmonitored_aspects.length >= 1);
});
