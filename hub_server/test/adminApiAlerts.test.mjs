import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { createAdminApp } from '../../admin_api/lib/app.js';
import { makeAdminDb } from '../../admin_api/lib/db.js';
import { hsKeys } from '../../admin_api/lib/keys.js';
import { cloudDb } from './helpers/cloudDb.mjs';

// Phase 2 Admin API Tests (P2-1 / P2-3 / P2-4):
// - GET /api/tenants/:id/timeline
// - GET /api/alerts
// - POST /api/alerts/:id/ack
// - POST /api/alerts/:id/resolve
// - GET /alerts/:id/ack (one-tap signed link)

const SECRET = 'a'.repeat(64);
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
  const res = await fetch(base + path, {
    method,
    headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers },
    body,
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

  const served = await serve(app);
  server = served.server;
  base = served.url;
});

after(async () => {
  if (server) await stop(server);
  await cloud?.close();
});

test('GET /api/tenants/:id/timeline returns chronological spine events with actor email', async () => {
  const tok = token(F1);

  // Open an alert directly on DB
  await cloud.as('kullina_admin', null, async () => {
    await q(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: F1, aal: 'aal2' })]);
    await q(`
      SELECT public.admin_open_or_update_alert(
        $1::uuid, 'orders_shelved', 'P1', $2, 'Shelved Orders', '4 orders shelved', '{"count":4}'::jsonb
      )`, [T.A.restaurant, `orders_shelved:${T.A.restaurant}`]);
    await q(`SELECT set_config('request.jwt.claims', '', false)`);
  });

  const res = await call('GET', `/api/tenants/${T.A.restaurant}/timeline`, { tok });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.ok(Array.isArray(res.json.timeline));
  assert.ok(res.json.timeline.length >= 1);
  assert.equal(res.json.timeline[0].type, 'alert_opened');
});

test('GET /api/alerts lists alerts with status and severity filters', async () => {
  const tok = token(F1);

  const res = await call('GET', '/api/alerts?severity=P1', { tok });
  assert.equal(res.status, 200);
  assert.equal(res.json.success, true);
  assert.ok(Array.isArray(res.json.alerts));
  assert.ok(res.json.alerts.length >= 1);
  assert.equal(res.json.alerts[0].severity, 'P1');
  assert.equal(res.json.alerts[0].restaurant_name, 'Restaurant A');
});

test('POST /api/alerts/:id/ack marks alert as acked with note', async () => {
  const tok = token(F2);
  const [alert] = (await q(`SELECT id FROM public.admin_alerts WHERE rule = 'orders_shelved'`)).rows;

  const res = await call('POST', `/api/alerts/${alert.id}/ack`, {
    tok,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: 'Investigating network drop' })
  });

  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'acked');

  // Verify in DB
  const [updated] = (await q(`SELECT status, ack_note, acked_by_email FROM public.admin_alerts WHERE id = $1`, [alert.id])).rows;
  assert.equal(updated.status, 'acked');
  assert.equal(updated.ack_note, 'Investigating network drop');
  assert.equal(updated.acked_by_email, 'darshil@example.test');
});

test('POST /api/alerts/:id/resolve resolves an alert with reason', async () => {
  const tok = token(F1);
  const [alert] = (await q(`SELECT id FROM public.admin_alerts WHERE rule = 'orders_shelved'`)).rows;

  const res = await call('POST', `/api/alerts/${alert.id}/resolve`, {
    tok,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Queue drained and verified' })
  });

  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'resolved');

  // Verify in DB
  const [updated] = (await q(`SELECT status, resolved_reason, resolved_by_email FROM public.admin_alerts WHERE id = $1`, [alert.id])).rows;
  assert.equal(updated.status, 'resolved');
  assert.equal(updated.resolved_reason, 'Queue drained and verified');
  assert.equal(updated.resolved_by_email, 'aman@example.test');
});

test('GET /alerts/:id/ack one-tap link acknowledges with signed token without bearer auth', async () => {
  const ackToken = crypto.randomBytes(16).toString('hex');
  // Create a fresh alert with ack_token
  let alertId;
  await cloud.as('kullina_admin', null, async () => {
    await q(`SELECT set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: F1, aal: 'aal2' })]);
    const r = await q(`
      SELECT public.admin_open_or_update_alert(
        $1::uuid, 'sync_backlog', 'P2', 'sync_backlog:test', 'Backlog', '60 bills queued', '{}'::jsonb, $2
      ) AS r`, [T.A.restaurant, ackToken]);
    alertId = r.rows[0].r.id;
    await q(`SELECT set_config('request.jwt.claims', '', false)`);
  });

  // Call one-tap link without bearer token
  const res = await call('GET', `/alerts/${alertId}/ack?token=${ackToken}`);

  assert.equal(res.status, 200);
  assert.match(res.text, /Alert Acknowledged/);

  // DB reflects status acked
  const [updated] = (await q(`SELECT status, acked_by_email FROM public.admin_alerts WHERE id = $1`, [alertId])).rows;
  assert.equal(updated.status, 'acked');
  assert.equal(updated.acked_by_email, 'one-tap-link');
});
