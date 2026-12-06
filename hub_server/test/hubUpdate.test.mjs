import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { signRelease, verifyRelease, updateBase, checkForUpdate, downloadRelease } from '../lib/hubUpdate.js';
import { UPDATE_PUBLIC_KEY } from '../lib/updateKey.js';
import { runUpdate, TAR } from '../updater.js';

// Signed hub updates (§4.9). A release is a package archive and a `latest.json` that names it (its build, size and SHA-256), signed
// with Kullina's Ed25519 key. The installed hub's own updater, run by a SYSTEM task, fetches latest.json, checks the signature against
// the key built into the installed program, refuses anything not newer than what is installed, downloads the archive, checks it is
// exactly the one signed, and unpacks it beside the program for the package's own install.ps1. What is tested: a release verifies only
// as signed and only with the key, an old release cannot be replayed, the archive must match, and nothing is kept that does not.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UPDATER = path.join(HERE, '..', 'updater.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kl-upd-'));
const keys = () => crypto.generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const KEY = keys();
const OTHER = keys();
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const INSTALLED = { version: '1.0.0+aaaaaaa', node: 'v24.15.0', built_at: '2026-12-01T10:00:00.000Z' };
const ARCHIVE = Buffer.from('not really a tar.gz, but bytes to check');
const fields = (over = {}) => ({ version: '1.0.0+bbbbbbb', built_at: '2026-12-05T10:00:00.000Z', node: 'v24.15.0', file: 'kullina-hub-1.0.0+bbbbbbb.tar.gz', size: ARCHIVE.length, sha256: sha256(ARCHIVE), ...over });
const json = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const BASE = 'https://updates.example.test/hub/';

test('a release signed with the key verifies, and changing any part of it, or another key, does not', () => {
  const release = signRelease(fields(), KEY.privateKey);
  assert.deepEqual(verifyRelease(release, KEY.publicKey), { ok: true });
  const changed = { version: '1.0.0+ccccccc', built_at: '2026-12-06T10:00:00.000Z', node: 'v99.0.0', file: 'kullina-hub-evil.tar.gz', size: release.size + 1, sha256: sha256(Buffer.from('x')) };
  for (const [k, v] of Object.entries(changed)) assert.equal(verifyRelease({ ...release, [k]: v }, KEY.publicKey).ok, false, k);
  assert.equal(verifyRelease(release, OTHER.publicKey).ok, false, 'another key');
  assert.equal(verifyRelease(signRelease(fields(), OTHER.privateKey), KEY.publicKey).ok, false, 'signed by another key');
  const { signature, ...unsigned } = release;
  assert.equal(verifyRelease(unsigned, KEY.publicKey).ok, false, 'no signature');
  assert.equal(verifyRelease({ ...release, signature: 'AAAA' }, KEY.publicKey).ok, false, 'a signature that is not one');
});

test('a release that is not well formed is refused, signed or not', () => {
  for (const [k, v] of [['file', '../../Windows/evil.tar.gz'], ['file', 'kullina-hub-1.zip'], ['size', '12'], ['size', 0], ['sha256', 'abc'], ['built_at', 'yesterday'], ['version', 'a b']]) {
    assert.equal(verifyRelease(signRelease(fields({ [k]: v }), KEY.privateKey), KEY.publicKey).ok, false, `${k}=${v}`);
  }
  assert.equal(verifyRelease(null, KEY.publicKey).ok, false);
});

test('updates are fetched over https, or plain http on this machine only', () => {
  assert.equal(updateBase('https://updates.example.test/hub').href, 'https://updates.example.test/hub/');
  for (const ok of ['http://127.0.0.1:4799/', 'http://localhost:4799/x/', 'http://[::1]:4799/']) assert.ok(updateBase(ok), ok);
  for (const bad of ['http://updates.example.test/', 'ftp://example.test/', 'file:///C:/x/', 'not a url', '']) assert.throws(() => updateBase(bad), bad);
});

test('only a newer build is an update: the installed build or an older one is not, so an old signed release cannot be replayed', async () => {
  const at = built_at => signRelease(fields({ built_at }), KEY.privateKey);
  const check = release => checkForUpdate({ url: BASE, publicKey: KEY.publicKey, installed: INSTALLED, fetch: async () => json(release) });
  assert.equal((await check(at('2026-12-05T10:00:00.000Z')))?.version, '1.0.0+bbbbbbb');
  assert.equal(await check(at(INSTALLED.built_at)), null);
  assert.equal(await check(at('2026-11-01T10:00:00.000Z')), null);
});

test('a release the key did not sign is refused, and so is an answer that is not a release', async () => {
  const seen = [];
  const check = respond => checkForUpdate({ url: BASE, publicKey: KEY.publicKey, installed: INSTALLED, fetch: async u => { seen.push(String(u)); return respond(); } });
  await assert.rejects(check(() => json(signRelease(fields(), OTHER.privateKey))), /signature/i);
  await assert.rejects(check(() => new Response('nope', { status: 404 })), /404/);
  await assert.rejects(check(() => new Response('<html>', { status: 200 })), /not a release/i);
  assert.ok(seen.every(u => u === `${BASE}latest.json`), seen.join());
});

test('the archive must be exactly the one signed: a different size or hash is refused and not kept', async () => {
  const release = signRelease(fields(), KEY.privateKey);
  const dir = tmp();
  const get = body => downloadRelease({ url: BASE, release, to: dir, fetch: async u => { assert.equal(String(u), `${BASE}${encodeURIComponent(release.file)}`); return new Response(body); } });
  await assert.rejects(get(Buffer.concat([ARCHIVE, Buffer.from('!')])), /size/i);
  await assert.rejects(get(Buffer.from(ARCHIVE).fill(65, 0, 1)), /SHA-256/i);
  assert.deepEqual(fs.readdirSync(dir), [], 'nothing kept');
  const file = await get(ARCHIVE);
  assert.deepEqual(fs.readFileSync(file), ARCHIVE);
  assert.equal(path.dirname(file), dir);
});

// --- the whole run, with a real archive and a real server --------------------------------------------------------------

const hasTar = spawnSync(TAR, ['--version']).status === 0;

/** A fake package folder (install.ps1 and manifest.json only) packed the way package-hub packs one, and its signed release. */
function release({ built_at = '2026-12-05T10:00:00.000Z', manifestBuiltAt = built_at, key = KEY.privateKey } = {}) {
  const out = tmp();
  const name = 'kullina-hub-1.0.0+bbbbbbb';
  fs.mkdirSync(path.join(out, name));
  fs.writeFileSync(path.join(out, name, 'install.ps1'), '# the new install script');
  fs.writeFileSync(path.join(out, name, 'manifest.json'), JSON.stringify({ version: '1.0.0+bbbbbbb', node: 'v24.15.0', built_at: manifestBuiltAt }));
  const file = `${name}.tar.gz`;
  const r = spawnSync(TAR, ['-czf', path.join(out, file), '-C', out, name]);
  assert.equal(r.status, 0, String(r.stderr));
  const bytes = fs.readFileSync(path.join(out, file));
  return { file, bytes, latest: signRelease({ version: '1.0.0+bbbbbbb', built_at, node: 'v24.15.0', file, size: bytes.length, sha256: sha256(bytes) }, key) };
}

async function serve(files) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const name = decodeURIComponent(req.url.replace(/^\/hub\//, ''));
    if (!(name in files)) { res.statusCode = 404; return res.end(); }
    res.end(files[name]);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/hub/`, hits, close: () => new Promise(r => server.close(r)) };
}

function installed(updateUrl) {
  const where = tmp();
  const home = path.join(where, 'home');
  const installDir = path.join(where, 'Kullina Hub');
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  fs.mkdirSync(installDir);
  fs.writeFileSync(path.join(installDir, 'manifest.json'), JSON.stringify(INSTALLED));
  fs.writeFileSync(path.join(home, '.env'), `PORT=4000\n${updateUrl ? `UPDATE_URL=${updateUrl}\n` : ''}`);
  return { where, home, installDir };
}

test('an update is checked, downloaded, verified and unpacked beside the program, for its own install script', { skip: !hasTar, timeout: 30000 }, async () => {
  const rel = release();
  const srv = await serve({ 'latest.json': JSON.stringify(rel.latest), [rel.file]: rel.bytes });
  try {
    const { home, installDir } = installed(srv.url);
    const result = await runUpdate({ home, installDir, publicKey: KEY.publicKey });
    assert.equal(result.code, 10, result.message);
    assert.equal(result.staged, path.join(`${installDir}.update`, 'kullina-hub-1.0.0+bbbbbbb'));
    assert.equal(fs.readFileSync(path.join(result.staged, 'install.ps1'), 'utf8'), '# the new install script');
    assert.deepEqual(srv.hits, ['/hub/latest.json', `/hub/${encodeURIComponent(rel.file)}`]);
    assert.match(fs.readFileSync(path.join(home, 'logs', 'update.log'), 'utf8'), /1\.0\.0\+bbbbbbb/);
  } finally { await srv.close(); }
});

test('with no update address, or nothing newer, nothing is downloaded and nothing is left behind', { skip: !hasTar, timeout: 30000 }, async () => {
  const none = installed('');
  assert.equal((await runUpdate({ home: none.home, installDir: none.installDir, publicKey: KEY.publicKey })).code, 0);
  const rel = release({ built_at: INSTALLED.built_at });
  const srv = await serve({ 'latest.json': JSON.stringify(rel.latest), [rel.file]: rel.bytes });
  try {
    const same = installed(srv.url);
    assert.equal((await runUpdate({ home: same.home, installDir: same.installDir, publicKey: KEY.publicKey })).code, 0);
    assert.deepEqual(srv.hits, ['/hub/latest.json']);
    assert.ok(!fs.existsSync(`${same.installDir}.update`));
  } finally { await srv.close(); }
});

test('a package whose own manifest is not the release that was signed is refused and removed', { skip: !hasTar, timeout: 30000 }, async () => {
  const rel = release({ manifestBuiltAt: '2026-12-04T09:00:00.000Z' });
  const srv = await serve({ 'latest.json': JSON.stringify(rel.latest), [rel.file]: rel.bytes });
  try {
    const { home, installDir } = installed(srv.url);
    const result = await runUpdate({ home, installDir, publicKey: KEY.publicKey });
    assert.equal(result.code, 1);
    assert.match(result.message, /manifest/i);
    assert.ok(!fs.existsSync(`${installDir}.update`));
  } finally { await srv.close(); }
});

test('the key built into the hub is an Ed25519 public key', () => {
  assert.equal(crypto.createPublicKey(UPDATE_PUBLIC_KEY).asymmetricKeyType, 'ed25519');
});

test('run as a program, it refuses a release signed with any key but the built-in one, and says so in the update log', { skip: !hasTar, timeout: 30000 }, async () => {
  const rel = release({ key: OTHER.privateKey });
  const srv = await serve({ 'latest.json': JSON.stringify(rel.latest), [rel.file]: rel.bytes });
  try {
    const { home, installDir } = installed(srv.url);
    const child = spawn(process.execPath, [UPDATER, '--home', home, '--install-dir', installDir], { windowsHide: true });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    const code = await new Promise(r => child.on('exit', r));
    assert.equal(code, 1, out);
    assert.doesNotMatch(out, /STAGED/);
    assert.match(fs.readFileSync(path.join(home, 'logs', 'update.log'), 'utf8'), /signature/i);
    assert.deepEqual(srv.hits, ['/hub/latest.json'], 'the archive is not even fetched');
    assert.ok(!fs.existsSync(`${installDir}.update`));
  } finally { await srv.close(); }
});
