import test from 'node:test';
import assert from 'node:assert/strict';

import { createTurnstile, SITEVERIFY_URL } from '../../signup_server/lib/turnstile.js';

// The operator service's check that a guest on the public booking page is a person (Cloudflare Turnstile, §4.6). The page shows
// Cloudflare's widget and sends the token it gives; the service asks Cloudflare whether the token is good. What is tested: it is off
// unless both keys are set, it sends what Cloudflare documents, a token that is plainly not one costs no call, and every way the call
// can go wrong is an answer that tells "the guest failed" apart from "we could not ask", with the secret in neither.

const SECRET = 'secret-key-for-tests';
const answer = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function withFetch(fetchImpl) {
  const calls = [];
  const turnstile = createTurnstile({ siteKey: 'site-key', secretKey: SECRET, fetchImpl: async (url, init) => { calls.push({ url, init }); return fetchImpl(url, init); } });
  return { turnstile, calls };
}

test('off unless both keys are set, and then it says which site key the page uses', () => {
  assert.equal(createTurnstile({}).configured(), false);
  assert.equal(createTurnstile({ siteKey: 'site-key' }).configured(), false);
  assert.equal(createTurnstile({ secretKey: SECRET }).configured(), false);
  const on = createTurnstile({ siteKey: 'site-key', secretKey: SECRET });
  assert.deepEqual([on.configured(), on.siteKey], [true, 'site-key']);
  assert.equal(createTurnstile({ secretKey: SECRET }).siteKey, null);
});

test('a good token is asked about as Cloudflare documents: the secret, the token and the guest\'s address, as a form', async () => {
  const { turnstile, calls } = withFetch(answer(200, { success: true }));
  assert.deepEqual(await turnstile.verify('token-1', '203.0.113.9'), { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SITEVERIFY_URL);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[0].init.body)), { secret: SECRET, response: 'token-1', remoteip: '203.0.113.9' });
  assert.ok(calls[0].init.signal, 'with a time limit');
});

test('a token Cloudflare turns down is the guest\'s to retry', async () => {
  const { turnstile } = withFetch(answer(200, { success: false, 'error-codes': ['invalid-input-response'] }));
  assert.deepEqual(await turnstile.verify('token-1', '203.0.113.9'), { ok: false, code: 'CAPTCHA_FAILED' });
});

test('no token, or something that cannot be one, is turned down without asking Cloudflare', async () => {
  const { turnstile, calls } = withFetch(answer(200, { success: true }));
  for (const token of [undefined, null, '', 42, { a: 1 }, 'x'.repeat(2049)]) {
    assert.deepEqual(await turnstile.verify(token, '203.0.113.9'), { ok: false, code: 'CAPTCHA_FAILED' }, String(token));
  }
  assert.equal(calls.length, 0);
});

test('when Cloudflare cannot be asked, that is said apart from a failed check, and the secret is not in it', async () => {
  const failures = [
    async () => { throw new Error(`connect ECONNREFUSED with ${SECRET}`); },
    answer(500, { success: false }),
    answer(200, 'not json'),
    answer(200, { nothing: 'useful' })
  ];
  for (const f of failures) {
    const { turnstile } = withFetch(f);
    const r = await turnstile.verify('token-1', '203.0.113.9');
    assert.deepEqual(r, { ok: false, code: 'CAPTCHA_UNAVAILABLE' });
    assert.doesNotMatch(JSON.stringify(r), new RegExp(SECRET));
  }
});

test('a check that is not configured never lets anything through by accident', async () => {
  assert.deepEqual(await createTurnstile({}).verify('token-1', '203.0.113.9'), { ok: false, code: 'CAPTCHA_UNAVAILABLE' });
});
