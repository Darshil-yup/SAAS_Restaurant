import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { startHub, RESTAURANT_ID } from './helpers/spawnHub.mjs';
import { normaliseGstin } from '../lib/gstin.js';
import { renderReceipt } from '../lib/printer.js';

// The restaurant's GSTIN on its bills, and the rounding shown as its own line. The tax rules themselves are untouched.

// --- the number ----------------------------------------------------------------------------------

test('a GSTIN with a good check character is accepted, tidied up, and anything else is refused', () => {
  // Four numbers from public examples, so the check-digit sum is right, not just self-consistent.
  for (const g of ['27AAPFU0939F1ZV', '07AAGFF2194N1Z1', '27AAACR5055K1Z7', '24AAACC1206D1ZM']) {
    assert.deepEqual(normaliseGstin(g), { ok: true, gstin: g }, g);
  }
  assert.equal(normaliseGstin(' 27aapfu 0939f1zv ').gstin, '27AAPFU0939F1ZV', 'case and spaces are tidied');
  assert.deepEqual(normaliseGstin(''), { ok: true, gstin: '' }, 'empty clears it');
  assert.deepEqual(normaliseGstin(undefined), { ok: true, gstin: '' });

  assert.match(normaliseGstin('27AAPFU0939F1ZA').error, /typo/, 'one wrong character in the last place');
  assert.match(normaliseGstin('27AAPFU0939F1ZV1').error, /15 characters/, 'too long');
  assert.match(normaliseGstin('00AAPFU0939F1ZV').error, /15 characters/, 'no such state code');
  assert.match(normaliseGstin('27AAPFU0939F1XV').error, /15 characters/, 'the 14th character is always Z');
});

// --- the bill ------------------------------------------------------------------------------------

const BILL = {
  invoice_number: 'INV-000007', table_name: 'T4', currency: '₹', payment_status: 'paid', payment_method: 'cash',
  items: [{ name: 'Dal Tadka', qty: 1, price: 220, line_total: 220 }],
  subtotal: 220, taxable_base: 220, tax_rows: [{ label: 'CGST', rate_percent: 2.5, amount: 5.5 }, { label: 'SGST', rate_percent: 2.5, amount: 5.5 }],
  tax_total: 11, grand_total: 231
};

test('with a GSTIN the bill says TAX INVOICE and shows the number; without one it is just a bill', () => {
  const withIt = renderReceipt(BILL, { name: 'Test Kitchen', city: 'Pune', gstin: '27AAPFU0939F1ZV' }).preview_text;
  assert.match(withIt, /GSTIN: 27AAPFU0939F1ZV/);
  assert.match(withIt, /TAX INVOICE/);

  const without = renderReceipt(BILL, { name: 'Test Kitchen', city: 'Pune' }).preview_text;
  assert.doesNotMatch(without, /GSTIN|TAX INVOICE/, 'never claims to be a tax invoice on a restaurant that has not given a GSTIN');
});

test('the rounding is shown, so the printed rows add up to the grand total', () => {
  const up = renderReceipt({ ...BILL, tax_rows: [{ label: 'CGST', rate_percent: 2.5, amount: 5.55 }], tax_total: 11.1, grand_total: 231 }, {}).preview_text;
  assert.match(up, /Round off\s+₹-0\.10/, '220 + 11.10 = 231.10, printed total 231');

  const down = renderReceipt({ ...BILL, tax_total: 10.7, grand_total: 231 }, {}).preview_text;
  assert.match(down, /Round off\s+₹\+0\.30/, '220 + 10.70 = 230.70, printed total 231');

  assert.doesNotMatch(renderReceipt(BILL, {}).preview_text, /Round off/, 'nothing to show when it adds up exactly');
});

test('an older invoice without a taxable base prints exactly as it did before', () => {
  const { taxable_base, ...old } = BILL;
  assert.doesNotMatch(renderReceipt({ ...old, grand_total: 999 }, {}).preview_text, /Round off/);
});

test('the ESC/POS bytes carry the GSTIN too', () => {
  const { escpos } = renderReceipt(BILL, { name: 'Test Kitchen', gstin: '27AAPFU0939F1ZV' });
  assert.ok(Buffer.from(escpos).includes('GSTIN: 27AAPFU0939F1ZV'));
});

// --- the hub -------------------------------------------------------------------------------------

const MENU = { restaurant_id: RESTAURANT_ID, categories: ['Mains'], items: [{ id: 'm1', name: 'Dal Tadka', price: 220, category: 'Mains', isVeg: true, available: true }] };
const TABLES = { restaurant_id: RESTAURANT_ID, tables: [{ id: 1, name: 'T1', section: 'Main', capacity: 2 }] };
let hub;
before(async () => { hub = await startHub({ trustLoopback: true, menu: MENU, tables: TABLES }); });
after(() => hub?.stop());

const call = (base, p, { method = 'GET', body, token } = {}) => fetch(`${base}${p}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body)
});

test('hub: a GSTIN is saved, read back, refused when mistyped, and cleared with an empty one', async () => {
  assert.equal((await (await call(hub.base, '/admin/business-details')).json()).gstin, '', 'none until reception sets it');

  const saved = await call(hub.base, '/admin/business-details', { method: 'PUT', body: { gstin: '27aapfu0939f1zv' } });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).gstin, '27AAPFU0939F1ZV');
  assert.equal((await (await call(hub.base, '/admin/business-details')).json()).gstin, '27AAPFU0939F1ZV');

  const refused = await call(hub.base, '/admin/business-details', { method: 'PUT', body: { gstin: '27AAPFU0939F1ZA' } });
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, 'BAD_GSTIN');
  assert.equal((await (await call(hub.base, '/admin/business-details')).json()).gstin, '27AAPFU0939F1ZV', 'a refused change leaves the saved one');

  assert.equal((await call(hub.base, '/admin/business-details', { method: 'PUT', body: { gstin: '' } })).status, 200);
  assert.equal((await (await call(hub.base, '/admin/business-details')).json()).gstin, '');
});

test('hub: only reception may read or change it', async () => {
  const remote = await startHub({ trustLoopback: false, menu: MENU, tables: TABLES, enrollmentCode: 'GSTBILL1' });
  try {
    const enrolled = await (await call(remote.base, '/auth/device', { method: 'POST', body: { enrollment_code: 'GSTBILL1', device_label: 'Handset' } })).json();
    for (const token of [undefined, enrolled.device_token]) {
      for (const [method, body] of [['GET'], ['PUT', { gstin: '27AAPFU0939F1ZV' }]]) {
        const res = await call(remote.base, '/admin/business-details', { method, body, token });
        assert.ok([401, 403].includes(res.status), `${method} status ${res.status}`);
      }
    }
  } finally {
    remote.stop();
  }
});
