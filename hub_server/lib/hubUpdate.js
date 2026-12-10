// Signed hub updates (§4.9): what a release is, how it is signed and checked, and how one is fetched. A release is a package archive
// (`kullina-hub-<version>.tar.gz`, built by scripts/package-hub.mjs) and `latest.json`, which names it with its build time, size and
// SHA-256 and is signed with Kullina's Ed25519 key (Node's own crypto, no dependency). The hub's updater (../updater.js) trusts only the
// public key built into the installed program (./updateKey.js), never anything that arrives with an update.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SIGNED = ['version', 'built_at', 'node', 'file', 'size', 'sha256'];
// Signed with the fields in a fixed order after a label, so this signature cannot be passed off as one over anything else.
const LABEL = 'kullina-hub-release/1\n';
export const MAX_ARCHIVE = 512 * 1024 * 1024;

const payload = release => Buffer.from(LABEL + JSON.stringify(SIGNED.map(k => release[k])));

function malformed(r) {
  if (!r || typeof r !== 'object') return 'whole';
  if (typeof r.version !== 'string' || !/^[0-9A-Za-z.+-]{1,64}$/.test(r.version)) return 'version';
  if (typeof r.built_at !== 'string' || !Number.isFinite(Date.parse(r.built_at))) return 'built_at';
  if (typeof r.node !== 'string' || r.node.length > 32) return 'node';
  // A bare file name, never a path: it is joined to the update address and to a folder on the laptop.
  if (typeof r.file !== 'string' || !/^kullina-hub-[0-9A-Za-z.+-]{1,64}\.tar\.gz$/.test(r.file)) return 'file';
  if (!Number.isInteger(r.size) || r.size < 1 || r.size > MAX_ARCHIVE) return 'size';
  if (typeof r.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.sha256)) return 'sha256';
  return null;
}

/** The release for these fields, signed with `privateKey` (PEM). Only the signed fields are kept. */
export function signRelease(fields, privateKey) {
  const release = Object.fromEntries(SIGNED.map(k => [k, fields[k]]));
  return { ...release, signature: crypto.sign(null, payload(release), privateKey).toString('base64') };
}

/** `{ ok: true }` when the release is well formed and signed with the key matching `publicKey`; else `{ ok: false, error }`. */
export function verifyRelease(release, publicKey) {
  const bad = malformed(release);
  if (bad) return { ok: false, error: `Not a release: its ${bad} is missing or wrong.` };
  if (typeof release.signature !== 'string' || !release.signature) return { ok: false, error: 'The release has no signature.' };
  let good = false;
  try { good = crypto.verify(null, payload(release), publicKey, Buffer.from(release.signature, 'base64')); } catch { good = false; }
  return good ? { ok: true } : { ok: false, error: "The release's signature does not match Kullina's key." };
}

/** The update address as a folder URL. https, or plain http to this machine only (for trying an update on one laptop). */
export function updateBase(text) {
  const url = new URL(text);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
    throw new Error(`Updates are fetched over https (plain http only on this machine), not from ${url.protocol}//${url.host}.`);
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  url.search = '';
  url.hash = '';
  return url;
}

/**
 * The signed release at `<url>/latest.json` when it is newer than `installed` (the installed manifest), else null. Throws when the
 * address does not answer with a release signed with `publicKey`. Only a later build counts, so an older signed release cannot be
 * replayed to roll a hub back.
 */
export async function checkForUpdate({ url, publicKey, installed, fetch = globalThis.fetch }) {
  const at = new URL('latest.json', updateBase(url));
  const res = await fetch(at, { signal: AbortSignal.timeout(30_000), cache: 'no-store' });
  if (!res.ok) throw new Error(`${at} answered ${res.status}.`);
  let release;
  try { release = await res.json(); } catch { throw new Error(`The answer at ${at} is not a release.`); }
  const checked = verifyRelease(release, publicKey);
  if (!checked.ok) throw new Error(checked.error);
  const have = Date.parse(installed?.built_at);
  return !Number.isFinite(have) || Date.parse(release.built_at) > have ? release : null;
}

/** Downloads the release's archive into `to` and returns its path, only when it is exactly the size and SHA-256 that were signed. */
export async function downloadRelease({ url, release, to, fetch = globalThis.fetch }) {
  const at = new URL(encodeURIComponent(release.file), updateBase(url));
  const res = await fetch(at, { signal: AbortSignal.timeout(15 * 60_000) });
  if (!res.ok) throw new Error(`${at} answered ${res.status}.`);
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > release.size) throw new Error(`${release.file} is larger than the signed size (${release.size} bytes).`);
    chunks.push(chunk);
  }
  if (size !== release.size) throw new Error(`${release.file} is ${size} bytes, not the signed size (${release.size}).`);
  const bytes = Buffer.concat(chunks);
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== release.sha256) throw new Error(`${release.file} does not have the signed SHA-256.`);
  const file = path.join(to, release.file);
  fs.writeFileSync(file, bytes);
  return file;
}
