import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createAdminApp } from '../../admin_api/lib/app.js';
import { makeAdminDb } from '../../admin_api/lib/db.js';
import { hsKeys } from '../../admin_api/lib/keys.js';
import { cloudDb } from './helpers/cloudDb.mjs';

// Phase 4 Admin API Tests:
// - POST /api/tenants/:id/commands
// - GET /api/tenants/:id/commands

const SECRET = 'c'.repeat(64);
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

  const db = makeAdminDb({ transaction: fn => cloud.pg.transaction(fn) });
  const app = createAdminApp({
    db,
    keys: hsKeys(SECRET),
    config: { webOrigins: ['https://admin.kullina.test'], ipAllowlist: [], trustProxy: 0, audience: 'authenticated' },
    now: () => clock,
    log: { warn() {}, error() {}, log() {} }
  });
  const s = await serve(app);
  server = s.server;
  base = s.url;
});

after(async () => {
  if (server) await stop(server);
  if (cloud?.pg) await cloud.pg.close();
});

test('POST /api/tenants/:id/commands: validates reason >= 10 chars (Invariant I4)', async () => {
  const res = await call('POST', `/api/tenants/${T.A.restaurant}/commands`, {
    tok: token(F1),
    body: { command: 'force_resync', reason: 'Short' }
  });
  assert.equal(res.status, 400);
  assert.match(res.json.error, /at least 10 characters/i);
});

test('POST /api/tenants/:id/commands: rejects non-MFA caller', async () => {
  const res = await call('POST', `/api/tenants/${T.A.restaurant}/commands`, {
    tok: token(F1, { aal: 'aal1' }),
    body: { command: 'force_resync', reason: 'Valid reason for test' }
  });
  assert.equal(res.status, 403);
});

test('POST /api/tenants/:id/commands: creates command and returns event attribution', async () => {
  const reason = 'Operator triggered emergency sync check';
  const res = await call('POST', `/api/tenants/${T.A.restaurant}/commands`, {
    tok: token(F1),
    body: {
      command: 'force_resync',
      payload: { source: 'admin_console' },
      reason
    }
  });

  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.equal(res.json.status, 'requested');
  assert.ok(res.json.command_id);
  assert.ok(res.json.event_id);
  assert.ok(res.json.generated_at);
});

test('GET /api/tenants/:id/commands: lists commands with actor email and filters', async () => {
  const res = await call('GET', `/api/tenants/${T.A.restaurant}/commands`, {
    tok: token(F1)
  });

  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.ok(Array.isArray(res.json.commands));
  assert.ok(res.json.commands.length >= 1);
  assert.equal(res.json.commands[0].command, 'force_resync');
  assert.equal(res.json.commands[0].requested_by_email, 'aman@example.test');
});
