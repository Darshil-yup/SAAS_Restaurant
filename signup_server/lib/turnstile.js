// The check that a guest on the public booking page is a person (§4.6): Cloudflare Turnstile. The page shows Cloudflare's widget, which
// gives it a token; the service asks Cloudflare whether that token is good before it stores the request.
//
// Off unless both keys are set (TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY), so a service without them behaves as it always has. When it is
// on it fails closed: if Cloudflare cannot be asked, the request is not taken, and the guest is told to try again or phone. Every way the
// call can go wrong is an answer, never an exception, and the secret is in none of them.
//
// Request as Cloudflare documents it: POST https://challenges.cloudflare.com/turnstile/v0/siteverify, form-encoded secret, response
// (the token) and remoteip; the reply has a boolean `success`. A token is at most 2048 characters and good once, for five minutes.

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5000;
const MAX_TOKEN = 2048;

const FAILED = { ok: false, code: 'CAPTCHA_FAILED' };
const UNAVAILABLE = { ok: false, code: 'CAPTCHA_UNAVAILABLE' };

export function createTurnstile({ siteKey, secretKey, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const on = Boolean(siteKey && secretKey);
  return {
    configured: () => on,
    siteKey: on ? siteKey : null,
    async verify(token, remoteIp) {
      if (!on) return UNAVAILABLE;
      if (typeof token !== 'string' || !token || token.length > MAX_TOKEN) return FAILED;
      try {
        const res = await fetchImpl(SITEVERIFY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret: secretKey, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) }).toString(),
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) return UNAVAILABLE;
        const body = await res.json();
        if (typeof body?.success !== 'boolean') return UNAVAILABLE;
        return body.success ? { ok: true } : FAILED;
      } catch (error) {
        console.error('[booking] could not ask Cloudflare about a captcha token:', error?.name || 'error');
        return UNAVAILABLE;
      }
    }
  };
}
