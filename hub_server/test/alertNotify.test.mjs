import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateAckToken,
  verifyAckToken,
  formatAlertMessage,
  sendNtfyAlert,
  sendTelegramAlert,
  pingExternalMonitor
} from '../../admin_api/lib/notify/adapter.js';

const ALERT = {
  id: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
  restaurant_id: 'r1r1r1r1-r1r1-4r1r-8r1r-r1r1r1r1r1r1',
  restaurant_name: 'Spice Bistro',
  rule: 'orders_shelved',
  severity: 'P1',
  title: 'Orders Shelved',
  message: '3 orders shelved at Spice Bistro and have not reached the cloud.',
  opened_at: '2026-10-27T10:00:00.000Z'
};

const ACK_URL = 'https://admin.kullina.test/alerts/a1/ack?token=deadbeef';

test('generateAckToken and verifyAckToken', () => {
  const secret = 'my-test-secret';
  const token = generateAckToken(ALERT.id, secret);
  assert.equal(typeof token, 'string');
  assert.equal(token.length, 64); // SHA-256 hex

  // Valid verification
  assert.equal(verifyAckToken(ALERT.id, token, secret), true);

  // Wrong secret
  assert.equal(verifyAckToken(ALERT.id, token, 'wrong-secret'), false);

  // Tampered alert ID
  assert.equal(verifyAckToken('b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2', token, secret), false);

  // Tampered token
  assert.equal(verifyAckToken(ALERT.id, '0' + token.slice(1), secret), false);
});

test('formatAlertMessage formats human-readable text and preserves privacy', () => {
  const msg = formatAlertMessage(ALERT, ACK_URL);
  assert.match(msg, /🚨 P1 CRITICAL: Orders Shelved/);
  assert.match(msg, /Restaurant: Spice Bistro/);
  assert.match(msg, /Rule: orders_shelved/);
  assert.match(msg, /3 orders shelved/);
  assert.ok(msg.includes(ACK_URL));

  // No secrets or credentials leaked
  assert.doesNotMatch(msg, /password|pin|secret/i);
});

test('sendNtfyAlert sends POST with correct priority and action headers', async () => {
  let recorded = null;
  const fakeFetch = async (url, options) => {
    recorded = { url, options };
    return { ok: true, status: 200 };
  };

  const res = await sendNtfyAlert({
    alert: ALERT,
    ackUrl: ACK_URL,
    topicUrl: 'https://ntfy.sh/kullina-alerts-test',
    fetchImpl: fakeFetch
  });

  assert.equal(res.success, true);
  assert.equal(recorded.url, 'https://ntfy.sh/kullina-alerts-test');
  assert.equal(recorded.options.method, 'POST');
  assert.equal(recorded.options.headers['Priority'], '5');
  assert.match(recorded.options.headers['Actions'], /Acknowledge/);
});

test('sendTelegramAlert sends POST with inline keyboard button', async () => {
  let recorded = null;
  const fakeFetch = async (url, options) => {
    recorded = { url, options };
    return { ok: true, status: 200 };
  };

  const res = await sendTelegramAlert({
    alert: ALERT,
    ackUrl: ACK_URL,
    botToken: '12345:TESTBOT',
    chatId: '-100999999',
    fetchImpl: fakeFetch
  });

  assert.equal(res.success, true);
  assert.equal(recorded.url, 'https://api.telegram.org/bot12345:TESTBOT/sendMessage');
  assert.equal(recorded.options.method, 'POST');
  
  const body = JSON.parse(recorded.options.body);
  assert.equal(body.chat_id, '-100999999');
  assert.match(body.text, /Spice Bistro/);
  assert.equal(body.reply_markup.inline_keyboard[0][0].text, '✅ Acknowledge');
  assert.equal(body.reply_markup.inline_keyboard[0][0].url, ACK_URL);
});

test('pingExternalMonitor emits GET heartbeat or skips gracefully', async () => {
  // Empty url skipped
  const skipped = await pingExternalMonitor(null);
  assert.equal(skipped.skipped, true);

  // Successful heartbeat
  let pinged = null;
  const fakeFetch = async url => {
    pinged = url;
    return { ok: true, status: 200 };
  };
  const res = await pingExternalMonitor('https://hc-ping.com/deadbeef-1234', { fetchImpl: fakeFetch });
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(pinged, 'https://hc-ping.com/deadbeef-1234');

  // Network failure swallowed
  const failFetch = async () => {
    throw new Error('connection reset');
  };
  const failRes = await pingExternalMonitor('https://hc-ping.com/deadbeef-1234', { fetchImpl: failFetch });
  assert.equal(failRes.ok, false);
  assert.match(failRes.error, /connection reset/);
});
