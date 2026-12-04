import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

import { startHub, call, RESTAURANT_ID } from './helpers/spawnHub.mjs';

// A manager's PIN in front of reception's money decisions (§4.7). Reception-only stops a handset; it does not stop whoever is
// standing at the reception laptop. Once the restaurant has a manager with a PIN, voiding or refunding a bill, cancelling the
// subscription and changing the staff list all need that PIN. Staff changes are in the list because otherwise the person at
// the laptop could make themselves a manager and approve their own void.

const MENU = {
  restaurant_id: RESTAURANT_ID, categories: ['Mains'],
  items: [{ id: 'dal', name: 'Dal', price: 200, category: 'Mains', isVeg: true, available: true, station: 'hot' }]
};
const TABLES = { restaurant_id: RESTAURANT_ID, tables: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(id => ({ id, name: `T${id}`, section: 'Main', capacity: 4 })) };

const MANAGER_PIN = '4826';
const as = pin => ({ 'X-Manager-Pin': pin });

let hub;
before(async () => {
  hub = await startHub({ trustLoopback: true, menu: MENU, tables: TABLES, enrollmentCode: 'MGRPIN01', config: { plan: 'enterprise' } });
});
after(() => hub?.stop());

const json = r => r.json();
let nextTable = 0;

async function bill() {
  const table = ++nextTable;
  const o = await call(hub, '/orders', { method: 'POST', body: { table_id: table, table_name: `T${table}`, items: [{ id: 'dal', qty: 1 }], order_request_id: `req-${Math.random()}` } });
  assert.equal(o.status, 201, JSON.stringify(await o.clone().json()));
  const cleared = await call(hub, `/tables/${table}/clear`, { method: 'POST' });
  assert.equal(cleared.status, 200, JSON.stringify(await cleared.clone().json()));
  return (await json(cleared)).invoice;
}
async function paidBill() {
  const invoice = await bill();
  const paid = await call(hub, `/invoices/${invoice.id}/mark-paid`, { method: 'POST', body: { payment_method: 'cash' } });
  assert.equal(paid.status, 200, 'settling never asks for a PIN');
  return invoice;
}
const invoiceOf = async id => (await json(await call(hub, `/invoices/${id}`))).invoice;

async function needsPin(res, code = 'MANAGER_PIN_REQUIRED') {
  const body = await json(res);
  assert.equal(res.status, 403, JSON.stringify(body));
  assert.equal(body.code, code);
  return body;
}

async function addStaff(name, role, pin, headers) {
  const invited = await call(hub, '/admin/staff', { method: 'POST', body: { name, role }, headers });
  assert.equal(invited.status, 201, JSON.stringify(await invited.clone().json()));
  const { invite_code, waiter } = await json(invited);
  const redeemed = await call(hub, '/waiters/redeem-invite', { method: 'POST', body: { code: invite_code, pin } });
  assert.equal(redeemed.status, 200, JSON.stringify(await redeemed.clone().json()));
  return waiter;
}

// --- before anyone is a manager, there is nobody to ask --------------------------------------------

test('with no manager on the staff list, reception voids as it always has', async () => {
  const invoice = await bill();
  assert.equal((await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'mistake' } })).status, 200);
});

let manager;
test('the first manager is added without a PIN, because there is no manager yet to give one', async () => {
  manager = await addStaff('Meera', 'manager', MANAGER_PIN);
  assert.equal(manager.role, 'manager');
});

// --- once there is one -----------------------------------------------------------------------------

test('voiding a bill without a manager PIN is refused, and the bill is left as it was', async () => {
  const invoice = await bill();
  const body = await needsPin(await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'mistake' } }));
  assert.match(body.error, /Voiding a bill needs a manager's PIN/);
  const after = await invoiceOf(invoice.id);
  assert.equal(after.voided_at ?? null, null);
  assert.equal(after.payment_status, 'pending');
});

test("a waiter's PIN is not a manager's PIN", async () => {
  await addStaff('Ravi', 'waiter', '7351', as(MANAGER_PIN));
  const invoice = await bill();
  await needsPin(await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'x' }, headers: as('7351') }), 'MANAGER_PIN_WRONG');
  assert.equal((await invoiceOf(invoice.id)).voided_at ?? null, null);
});

test("with the manager's PIN the void goes through, and the bill records the manager, not what the screen said", async () => {
  const invoice = await bill();
  const res = await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'mistake', actor: 'someone else' }, headers: as(MANAGER_PIN) });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.equal((await json(res)).invoice.voided_by, 'Meera');
});

test("a refund needs the manager's PIN too, and records who approved it", async () => {
  const invoice = await paidBill();
  await needsPin(await call(hub, `/invoices/${invoice.id}/refund`, { method: 'POST', body: { reason: 'cold' } }));
  assert.equal((await invoiceOf(invoice.id)).payment_status, 'paid');

  const res = await call(hub, `/invoices/${invoice.id}/refund`, { method: 'POST', body: { reason: 'cold' }, headers: as(MANAGER_PIN) });
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  const refunded = (await json(res)).invoice;
  assert.equal(refunded.payment_status, 'refunded');
  assert.equal(refunded.refund_by, 'Meera');
});

test('settling and splitting a bill still do not ask', async () => {
  const invoice = await bill();
  assert.equal((await call(hub, `/invoices/${invoice.id}/split-by-seats`, { method: 'POST', body: { count: 2 } })).status, 200);
  assert.equal((await call(hub, `/invoices/${invoice.id}/splits/0/mark-paid`, { method: 'POST', body: { payment_method: 'cash' } })).status, 200);
});

test("cancelling the subscription needs the manager's PIN; starting or switching does not", async () => {
  await needsPin(await call(hub, '/admin/billing/cancel', { method: 'POST', body: {} }));
  // Past the PIN, this hub has no operator service, so it says billing is not connected: the PIN was accepted.
  assert.equal((await call(hub, '/admin/billing/cancel', { method: 'POST', body: {}, headers: as(MANAGER_PIN) })).status, 503);
  assert.equal((await call(hub, '/admin/billing/subscribe', { method: 'POST', body: { plan: 'pro' } })).status, 503);
});

test("changing the staff list needs the manager's PIN, so nobody can make themselves a manager", async () => {
  await needsPin(await call(hub, '/admin/staff', { method: 'POST', body: { name: 'Kabir', role: 'manager' } }));
  const ravi = (await json(await call(hub, '/admin/staff'))).staff.find(s => s.name === 'Ravi');
  await needsPin(await call(hub, `/admin/staff/${ravi.id}/role`, { method: 'PUT', body: { role: 'manager' } }));
  await needsPin(await call(hub, `/admin/staff/${manager.id}/pin`, { method: 'POST', body: { pin: '0000' } }));
  await needsPin(await call(hub, `/admin/staff/${manager.id}`, { method: 'DELETE' }));
  await needsPin(await call(hub, `/admin/staff/${ravi.id}/reinvite`, { method: 'POST' }));
  await needsPin(await call(hub, '/waiters', { method: 'POST', body: { name: 'Kabir', pin: '1212' } }));
  await needsPin(await call(hub, `/waiters/${manager.id}`, { method: 'DELETE' }));

  const staff = (await json(await call(hub, '/admin/staff'))).staff;
  assert.equal(staff.find(s => s.name === 'Ravi').role, 'waiter');
  assert.equal(staff.some(s => s.name === 'Kabir'), false);
  assert.equal(staff.find(s => s.name === 'Meera').active, true);

  const promoted = await call(hub, `/admin/staff/${ravi.id}/role`, { method: 'PUT', body: { role: 'manager' }, headers: as(MANAGER_PIN) });
  assert.equal(promoted.status, 200);
  assert.equal((await call(hub, `/admin/staff/${ravi.id}/role`, { method: 'PUT', body: { role: 'waiter' }, headers: as('7351') })).status, 200, 'a second manager approves with their own PIN');
});

test("a manager who has been removed can no longer approve anything", async () => {
  const kabir = await addStaff('Kabir', 'manager', '9164', as(MANAGER_PIN));
  assert.equal((await call(hub, `/admin/staff/${kabir.id}`, { method: 'DELETE', headers: as(MANAGER_PIN) })).status, 200);
  const invoice = await bill();
  await needsPin(await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'x' }, headers: as('9164') }), 'MANAGER_PIN_WRONG');
});

test('guessing is slowed down: after five wrong PINs in a minute even the right one waits', async () => {
  const invoice = await bill();
  // The two wrong PINs in the tests above count toward the same minute.
  let wrong = 2;
  for (let i = 0; i < 10; i++) {
    const res = await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'x' }, headers: as(`000${i}`) });
    if (res.status === 429) break;
    await needsPin(res, 'MANAGER_PIN_WRONG');
    wrong++;
  }
  assert.equal(wrong, 5);
  const res = await call(hub, `/invoices/${invoice.id}/void`, { method: 'POST', body: { reason: 'x' }, headers: as(MANAGER_PIN) });
  assert.equal(res.status, 429);
  assert.equal((await json(res)).code, 'RATE_LIMITED');
});
