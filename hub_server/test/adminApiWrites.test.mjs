import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createAdminApp } from '../../admin_api/lib/app.js';
import { makeAdminDb } from '../../admin_api/lib/db.js';
import { hsKeys } from '../../admin_api/lib/keys.js';
import { cloudDb } from './helpers/cloudDb.mjs';

// Phase 3 Admin API Tests (P3-1 / P3-2 / P3-3):
// - POST /api/tenants/:id/trial
// - POST /api/tenants/:id/plan-status
// - POST /api/tenants/:id/comp-plan
// - DELETE /api/tenants/:id/comp-plan
// - GET /api/tenants/:id/notes
// - POST /api/tenants/:id/notes
// - GET /api/tenants/:id/detail
// - PUT /api/tenants/:id/meta

const SECRET = 'b'.repeat(64);
const F1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const F2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';

let cloud;
let T;
let server;
let base;
let clock = Date.parse('2026-10-27T10:00:00.000Z');

const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
function token(sub, over = {}) {
  const sec = Math.floor(clock / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub, aal: 'aal2', aud: 'authenticated', role: 'authenticated', iat: sec - 10, exp: sec + 900, email: 'x@example.test', ...over });
  return `${head}.${body}.${crypto.createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url')}`;
}

async function serve(app) {
  const s = await new Promise(resolve => { const srv = app.listen(0, '127.0.0.1', () => resolve(srv)); });
  return { server: s, url: `http://127.0.0.1:${s.address().port}` };
}
const stop = s => new Promise(resolve => s.close(resolve));

async function call(method, path, { tok, headers = {}, body } = {}) {
  const reqHeaders = { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers };
  if (body && !reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(base + path, {
    method,
    headers: reqHeaders,
    body: typeof body === 'object' ? JSON.stringify(body) : body,
    redirect: 'manual'
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, text, json };
}

const q = (sql, params) => cloud.pg.query(sql, params);

before(async () => {
  cloud = await cloudDb();
  await q(`DELETE FROM public.restaurants WHERE id IN ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')`);
  T = await cloud.seedTenants();
  for (const [id, email] of [[F1, 'aman@example.test'], [F2, 'darshil@example.test']]) {
    await q(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, email]);
  }
  await q(`SELECT public.seed_admin_user('aman@example.test', 'Aman')`);
  await q(`SELECT public.seed_admin_user('darshil@example.test', 'Darshil')`);

  const app = createAdminApp({
    db: makeAdminDb({ transaction: fn => cloud.pg.transaction(fn) }),
    keys: hsKeys(SECRET),
    config: { webOrigins: ['https://admin.kullina.test'], ipAllowlist: [], trustProxy: 0, audience: 'authenticated' },
    now: () => clock,
    log: { warn() {}, error() {}, log() {} }
  });

  const bound = await serve(app);
  server = bound.server;
  base = bound.url;
});

after(async () => {
  if (server) await stop(server);
  if (cloud?.pg) await cloud.pg.close();
});

test('POST /api/tenants/:id/trial extends trial and enforces minimum 10 char reason', async () => {
  const tok = token(F1);

  // Short reason rejected (Invariant I4)
  const bad = await call('POST', `/api/tenants/${T.A.restaurant}/trial`, {
    tok,
    body: { days: 14, reason: 'too short' }
  });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /at least 10 characters/);

  // Valid trial extension
  const good = await call('POST', `/api/tenants/${T.A.restaurant}/trial`, {
    tok,
    body: { days: 21, reason: 'Extended trial by 3 weeks for festival preparation' }
  });
  assert.equal(good.status, 200);
  assert.equal(good.json.success, true);
  assert.equal(good.json.plan_status, 'trialing');
  assert.ok(good.json.trial_ends_at);
  assert.ok(good.json.event_id);
});

test('POST /api/tenants/:id/plan-status changes plan status with reason', async () => {
  const tok = token(F1);

  const res = await call('POST', `/api/tenants/${T.A.restaurant}/plan-status`, {
    tok,
    body: { status: 'suspended', reason: 'Temporary suspension pending KYC documentation' }
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.equal(res.json.plan_status, 'suspended');

  // Restore back to active
  const restore = await call('POST', `/api/tenants/${T.A.restaurant}/plan-status`, {
    tok,
    body: { status: 'active', reason: 'KYC verified and account restored' }
  });
  assert.equal(restore.status, 200);
  assert.equal(restore.json.plan_status, 'active');
});

test('POST /api/tenants/:id/comp-plan grants comp plan and DELETE revokes it', async () => {
  const tok = token(F1);
  const futureDate = new Date(clock + 90 * 24 * 3600 * 1000).toISOString();

  // Grant comp plan
  const grant = await call('POST', `/api/tenants/${T.A.restaurant}/comp-plan`, {
    tok,
    body: {
      plan: 'pro',
      expires_at: futureDate,
      reason: 'Partner beta sponsorship grant for 90 days'
    }
  });
  assert.equal(grant.status, 200);
  assert.equal(grant.json.success, true);
  assert.equal(grant.json.plan, 'pro');
  assert.ok(grant.json.override_id);

  // Check tenant detail reflects override
  const detail = await call('GET', `/api/tenants/${T.A.restaurant}/detail`, { tok });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.tenant.plan, 'pro');
  assert.equal(detail.json.tenant.active_override_plan, 'pro');

  // Revoke comp plan
  const revoke = await call('DELETE', `/api/tenants/${T.A.restaurant}/comp-plan`, {
    tok,
    body: { reason: 'Revoking early due to plan upgrade transition' }
  });
  assert.equal(revoke.status, 200);
  assert.equal(revoke.json.success, true);
  assert.equal(revoke.json.reverted_to, 'starter');
});

test('POST & GET /api/tenants/:id/notes manages immutable notes', async () => {
  const tok = token(F1);

  // Add a note
  const add = await call('POST', `/api/tenants/${T.A.restaurant}/notes`, {
    tok,
    body: { body: 'Important operational note: kitchen uses LAN static IP 192.168.1.50', pinned: true }
  });
  assert.equal(add.status, 200);
  assert.equal(add.json.success, true);
  assert.equal(add.json.pinned, true);

  // List notes
  const list = await call('GET', `/api/tenants/${T.A.restaurant}/notes`, { tok });
  assert.equal(list.status, 200);
  assert.ok(list.json.notes.length >= 1);
  assert.equal(list.json.notes[0].pinned, true);
  assert.match(list.json.notes[0].body, /192\.168\.1\.50/);
});

test('PUT /api/tenants/:id/meta updates admin metadata', async () => {
  const tok = token(F1);

  const res = await call('PUT', `/api/tenants/${T.A.restaurant}/meta`, {
    tok,
    body: {
      meta: {
        timezone: 'Asia/Kolkata',
        referred_by: 'Mumbai Restro Alliance',
        contact_person: 'Amit Sharma',
        contact_phone: '+919988776655'
      },
      reason: 'Updated contact details and referral partner'
    }
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);

  // Check detail
  const detail = await call('GET', `/api/tenants/${T.A.restaurant}/detail`, { tok });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.tenant.meta.referred_by, 'Mumbai Restro Alliance');
  assert.equal(detail.json.tenant.meta.contact_person, 'Amit Sharma');
});
