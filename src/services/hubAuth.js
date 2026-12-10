// Hub device credentials for the waiter handset.
//
// The hub now requires a bearer token from any device that is not the reception
// laptop itself. A handset gets one of two ways:
//   1. Scanning the QR on the Kitchen Display, which carries a token in the URL
//      fragment (#t=...) -- seamless, nothing to type.
//   2. Typing the short enrollment code shown on the Kitchen Display.
//
// The token is kept in localStorage so an installed PWA stays enrolled across
// launches. The KDS running on the hub machine needs none of this.

import { fetchWithManagerPin } from './managerPin';

const TOKEN_KEY = 'mejwani_hub_device_token';
const HUB_URL_KEY = 'mejwani_hub_url';

let cachedToken = null;

// The dev frontend (`npm run dev`) always serves from this port. Any other port
// means the page is almost certainly being served by a hub itself (the hub
// serves its own built dist/ at its root), in which case same-origin is right
// regardless of what port that hub happens to be on.
const VITE_DEV_PORT = '3000';

/**
 * Resolves the hub's base URL for this device. Every component that talks to the
 * hub (waiter app, admin page, kitchen display, dashboard) must use this instead
 * of hardcoding the conventional port -- otherwise an operator-set override (via
 * the pairing screen, a QR scan, or a dev/test setup pointing at a non-default
 * hub) is silently ignored by whichever caller forgot to check it, and that
 * caller ends up polling a hub that isn't there instead of the one that is.
 *
 * Resolution order:
 *   1. An operator-set override in localStorage, if present. If it points at
 *      "localhost" but this page itself was opened over the LAN by IP (a phone
 *      scanning a QR, say), the override is adapted to that same LAN IP so a
 *      scan-once setup still works across devices.
 *   2. This page's own origin, when it isn't the dev server -- the hub serves
 *      its own pages at its own root, on whatever port it's actually running
 *      on, so same-origin is always correct there (and unlike a hardcoded
 *      port, still correct for a hub running on a non-default port, e.g. a
 *      second hub under test).
 *   3. This device's own hostname on :4000, the hub's conventional port --
 *      the dev-server fallback when nothing else is known.
 */
export function getHubUrl() {
  if (typeof window === 'undefined') return 'http://localhost:4000';

  const { protocol, hostname, port, origin } = window.location;
  const defaultHub = `${protocol}//${hostname}:4000`;

  try {
    const saved = window.localStorage.getItem(HUB_URL_KEY);
    if (saved) {
      if (saved.includes('localhost') && hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
        return defaultHub;
      }
      return saved;
    }
  } catch {
    // storage blocked: fall through
  }

  if (port && port !== VITE_DEV_PORT) return origin;

  return defaultHub;
}

// An enrollment code picked up from the URL, awaiting exchange for a token.
let pendingEnrollmentCode = null;

/**
 * Consumes credentials handed over in the URL fragment by a scanned QR and strips
 * them from the address bar so they do not linger in history or get shared when
 * someone copies the URL.
 *
 * Two shapes are accepted:
 *   #t=<64-hex>  a device token directly (older QR codes still in circulation)
 *   #e=<code>    an enrollment code, exchanged for a token on first connect
 */
export function captureTokenFromUrl() {
  if (typeof window === 'undefined') return null;

  const hash = window.location.hash || '';
  const tokenMatch = hash.match(/[#&]t=([a-f0-9]{64})/i);
  const codeMatch = hash.match(/[#&]e=([A-Z0-9]{4,12})/i);

  if (!tokenMatch && !codeMatch) return null;

  let token = null;
  if (tokenMatch) {
    token = tokenMatch[1];
    setToken(token);
  } else if (codeMatch) {
    pendingEnrollmentCode = codeMatch[1].toUpperCase();
  }

  const cleanedHash = hash
    .replace(/[#&]t=[a-f0-9]{64}/i, '')
    .replace(/[#&]e=[A-Z0-9]{4,12}/i, '');
  window.history.replaceState(
    null,
    '',
    window.location.pathname + window.location.search + (cleanedHash === '#' ? '' : cleanedHash)
  );

  return token;
}

/** Reads and clears an enrollment code captured from the URL. */
export function consumePendingEnrollmentCode() {
  const code = pendingEnrollmentCode;
  pendingEnrollmentCode = null;
  return code;
}

export function getToken() {
  if (cachedToken) return cachedToken;
  if (typeof window === 'undefined') return null;
  try {
    cachedToken = window.localStorage.getItem(TOKEN_KEY);
  } catch {
    cachedToken = null;
  }
  return cachedToken;
}

export function setToken(token) {
  cachedToken = token;
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Private mode or blocked storage: the in-memory copy still lasts the session.
  }
}

export function clearToken() {
  cachedToken = null;
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* nothing to do */
  }
}

export function hasToken() {
  return Boolean(getToken());
}

/**
 * Exchange the code shown on the Kitchen Display for a device token.
 *
 * `scope: 'kitchen'` is for a screen at the pass: the token it gets can show tickets and mark them
 * done, and nothing else. Left out, the device is a full handset, as it always was.
 */
export async function enrollWithCode(hubUrl, enrollmentCode, deviceLabel = 'Waiter handset', { scope } = {}) {
  const base = (hubUrl || '').replace(/\/+$/, '');
  const res = await fetch(`${base}/auth/device`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enrollment_code: enrollmentCode, device_label: deviceLabel, ...(scope ? { scope } : {}) })
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: body.error || 'Enrollment failed.' };
  }

  setToken(body.device_token);
  return { ok: true, token: body.device_token };
}

/** fetch() that attaches the device token, and asks for a manager's PIN when the hub wants one. Mirrors the fetch signature. */
export function authFetch(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetchWithManagerPin(url, { ...options, headers });
}

/** Build a WebSocket URL carrying the device token (WS cannot set headers). */
export function authWsUrl(wsUrl) {
  const token = getToken();
  if (!token) return wsUrl;
  return `${wsUrl}${wsUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}
