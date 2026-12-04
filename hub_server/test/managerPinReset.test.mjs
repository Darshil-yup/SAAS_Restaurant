import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { cloudDb } from './helpers/cloudDb.mjs';
import { pgrestClient } from './helpers/pgrest.mjs';

// Migration 026 and lib/pinResets.js: the owner resets a manager's forgotten PIN from the owner view (§4.7).
//
// The owner's page makes a one-time code, shows it to the owner and sends only its hash. The hub collects the request, clears that
// manager's PIN and puts the hash on them as an invite; the manager types the code on a handset and chooses a new PIN. No PIN ever
// leaves the hub, and the hash is for the hub alone: no login can read it back, so another manager cannot work the code out from it.

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-reset-'));
process.env.HUB_DATA_DIR = dataDir;
process.env.SUPABASE_URL = 'https://example.supabase.co';
const { waiterStore } = await import('../lib/waiterStore.js');
const { pullPinResets } = await import('../lib/pinResets.js');

const OWNER_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MANAGER_A = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OWNER_B = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

let cloud;
let T;
let ownerA;
let managerA;
let ownerB;
let hubA;
let hubB;
before(async () => {
  cloud = await cloudDb();
  T = await cloud.seedTenants();
  for (const [id, rid, role] of [[OWNER_A, T.A.restaurant, 'owner'], [MANAGER_A, T.A.restaurant, 'manager'], [OWNER_B, T.B.restaurant, 'owner']]) {
    await cloud.pg.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, `${role}-${id.slice(0, 4)}@example.test`]);
    await cloud.pg.query(`INSERT INTO public.staff_users (restaurant_id, user_id, full_name, role) VALUES ($1, $2, $3, $4)`, [rid, id, `${role} ${id.slice(0, 4)}`, role]);
  }
  ownerA = pgrestClient(cloud, OWNER_A);
  managerA = pgrestClient(cloud, MANAGER_A);
  ownerB = pgrestClient(cloud, OWNER_B);
  hubA = pgrestClient(cloud, T.A.user);
  hubB = pgrestClient(cloud, T.B.user);
});
after(async () => {
  await cloud?.close();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const NOW = new Date('2026-12-04T10:00:00.000Z');
const hashOf = code => crypto.createHash('sha256').update(code).digest('hex');
const ask = (client, rid, name, code = 'K7M2QX9P') => client.from('manager_pin_resets').insert({ restaurant_id: rid, manager_name: name, code_hash: hashOf(code) });
const rows = async () => (await cloud.pg.query('SELECT * FROM public.manager_pin_resets ORDER BY created_at')).rows;
const clear = () => cloud.pg.query('DELETE FROM public.manager_pin_resets');
const PERMISSION_DENIED = '42501';

// --- who may ask, and who may see what ----------------------------------------------------------------

test("an owner may ask for their own restaurant; a manager, the hub and another restaurant's owner may not", async () => {
  assert.equal((await ask(ownerA, T.A.restaurant, 'Meera')).error, null);
  for (const [who, client] of [['a manager', managerA], ['the hub', hubA], ["B's owner", ownerB]]) {
    assert.ok((await ask(client, T.A.restaurant, 'Meera')).error, `${who} was let in`);
  }
  const all = await rows();
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'pending');
  assert.equal(all[0].requested_by, OWNER_A, 'who asked is recorded by the database, not by the page');
  await clear();
});

test('a request needs a name and a real hash; nothing else can be set by the page', async () => {
  for (const bad of [{ manager_name: '' }, { manager_name: '   ' }, { code_hash: 'K7M2QX9P' }, { code_hash: 'z'.repeat(64) }]) {
    assert.ok((await ownerA.from('manager_pin_resets').insert({ restaurant_id: T.A.restaurant, manager_name: 'Meera', code_hash: hashOf('X'), ...bad })).error, JSON.stringify(bad));
  }
  assert.equal((await ownerA.from('manager_pin_resets').insert({ restaurant_id: T.A.restaurant, manager_name: 'Meera', code_hash: hashOf('X'), status: 'done' })).error?.code, PERMISSION_DENIED, 'a page cannot mark its own request done');
  assert.equal((await rows()).length, 0);
});

test('no login can read the hash back: the owner and managers see the name and how it went', async () => {
  await ask(ownerA, T.A.restaurant, 'Meera');
  for (const client of [ownerA, managerA, hubA]) {
    assert.equal((await client.from('manager_pin_resets').select('code_hash')).error?.code, PERMISSION_DENIED);
    assert.equal((await client.from('manager_pin_resets').select('*')).error?.code, PERMISSION_DENIED);
  }
  const seen = await managerA.from('manager_pin_resets').select('manager_name, status, result, created_at, handled_at');
  assert.deepEqual(seen.data.map(r => [r.manager_name, r.status]), [['Meera', 'pending']]);
  assert.deepEqual((await ownerB.from('manager_pin_resets').select('manager_name')).data, [], "B's owner sees nothing of A's");
  await clear();
});

test("only the restaurant's own hub is handed the hash, and only of its own restaurant's requests", async () => {
  await ask(ownerA, T.A.restaurant, 'Meera');
  const fromHub = await hubA.rpc('pending_manager_pin_resets');
  assert.equal(fromHub.error, null, JSON.stringify(fromHub.error));
  assert.deepEqual(fromHub.data.map(r => [r.manager_name, r.code_hash]), [['Meera', hashOf('K7M2QX9P')]]);
  for (const client of [ownerA, managerA, hubB]) assert.deepEqual((await client.rpc('pending_manager_pin_resets')).data ?? [], []);
  await ownerA.from('manager_pin_resets').update({ status: 'done' }).eq('restaurant_id', T.A.restaurant);
  assert.equal((await rows())[0].status, 'pending', 'an owner cannot mark it done');
  await clear();
});

// --- the hub applying it ------------------------------------------------------------------------------

const staff = (name, role, pin) => {
  const made = waiterStore.invite({ name, role }, NOW);
  return waiterStore.redeemInvite(made.invite_code, pin, NOW).waiter;
};

test("a reset clears the manager's PIN at once; the code from the owner sets a new one; the cloud is told and keeps no hash", async () => {
  waiterStore.waiters = [];
  const meera = staff('Meera', 'manager', '4826');
  await ask(ownerA, T.A.restaurant, 'meera');   // the owner need not match the capitals

  const pulled = await pullPinResets(hubA, T.A.restaurant, waiterStore, { now: NOW });
  assert.deepEqual(pulled, { ok: true, applied: 1 });
  assert.equal(waiterStore.verify(meera.id, '4826').ok, false, 'the forgotten PIN stops working straight away');
  assert.equal(waiterStore.hasManager(NOW), true, 'and the manager PIN gate stays shut while they set a new one');

  const [row] = await rows();
  assert.equal(row.status, 'done');
  assert.equal(row.code_hash, null);
  assert.match(row.result, /Meera's old PIN no longer works/);
  assert.ok(row.handled_at);

  assert.equal(waiterStore.redeemInvite('k7m2qx9p', '5173', NOW).ok, true, 'the manager types the code the owner gave them');
  assert.equal(waiterStore.managerWithPin('5173')?.name, 'Meera');
  assert.deepEqual(await pullPinResets(hubA, T.A.restaurant, waiterStore, { now: NOW }), { ok: true, applied: 0 }, 'nothing is applied twice');
  await clear();
});

test('a name nobody has becomes a new manager, and someone who was a waiter becomes a manager', async () => {
  waiterStore.waiters = [];
  const ravi = staff('Ravi', 'waiter', '7351');
  await ask(ownerA, T.A.restaurant, 'Ravi', 'RAVICODE');
  await ask(ownerA, T.A.restaurant, 'Kabir', 'KABIRCOD');

  assert.equal((await pullPinResets(hubA, T.A.restaurant, waiterStore, { now: NOW })).applied, 2);
  assert.equal(waiterStore.getById(ravi.id).role, 'manager');
  assert.equal(waiterStore.waiters.find(w => w.name === 'Kabir').role, 'manager');
  assert.match((await rows()).find(r => r.manager_name === 'Kabir').result, /Kabir was added as a manager/);
  assert.equal(waiterStore.redeemInvite('KABIRCOD', '6284', NOW).ok, true);
  await clear();
});

test('a failing cloud changes nothing and says so', async () => {
  waiterStore.waiters = [];
  staff('Meera', 'manager', '4826');
  const broken = { rpc: async () => ({ data: null, error: { message: 'offline' } }), from: () => { throw new Error('not reached'); } };
  const pulled = await pullPinResets(broken, T.A.restaurant, waiterStore, { now: NOW });
  assert.equal(pulled.ok, false);
  assert.equal(waiterStore.managerWithPin('4826')?.name, 'Meera');
});

test("an owner's pending reset counts as a manager only until it lapses", async () => {
  waiterStore.waiters = [];
  const meera = staff('Meera', 'manager', '4826');
  assert.equal(waiterStore.resetByOwner({ name: 'Meera', codeHash: hashOf('LAPSECOD') }, NOW).ok, true);
  assert.equal(waiterStore.hasManager(NOW), true);
  assert.equal(waiterStore.hasManager(new Date(NOW.getTime() + 8 * 24 * 3600 * 1000)), false, 'after a week unredeemed, reception is no longer locked out');
  assert.equal(waiterStore.verify(meera.id, '4826').ok, false);
  assert.equal(waiterStore.resetByOwner({ name: 'Meera', codeHash: 'not-a-hash' }, NOW).ok, false);
});
