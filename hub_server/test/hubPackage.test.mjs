import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { builtinModules } from 'node:module';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildPackage, HUB_PACKAGES } from '../scripts/package-hub.mjs';
import { verifyRelease } from '../lib/hubUpdate.js';
import { TAR } from '../updater.js';

// The Windows installer's package (§4.9): a folder with its own Node, the hub, the built pages, only the packages the hub needs, and
// the scripts that install and remove it. What is tested: nothing the hub imports is left out, the package runs on its own (from a
// folder with no node_modules above it, as on a restaurant's laptop), nothing private goes in it, and the install script parses and
// says what it would do without doing it.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kl-pkg-'));
const isWindows = process.platform === 'win32';

function fakeDist() {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>built page marker</title>');
  return dir;
}

let built;
function pkg() {
  built ??= buildPackage({ outDir: tmp(), distDir: fakeDist(), version: '9.9.9-test' });
  return built;
}

test('every package the hub imports is one the installer packs, and each is a dependency', () => {
  const files = [path.join(REPO, 'hub_server', 'server.js'), path.join(REPO, 'hub_server', 'supervisor.js'), path.join(REPO, 'hub_server', 'updater.js'),
    ...fs.readdirSync(path.join(REPO, 'hub_server', 'lib')).filter(f => f.endsWith('.js')).map(f => path.join(REPO, 'hub_server', 'lib', f))];
  const builtins = new Set(builtinModules.flatMap(m => [m, `node:${m}`]));
  const used = new Set();
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const [, a, b] of src.matchAll(/(?:^|\n)\s*import\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const spec = a || b;
      if (!spec || spec.startsWith('.')) continue;
      if (builtins.has(spec)) continue;
      used.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
    }
  }
  assert.deepEqual([...used].sort(), [...HUB_PACKAGES].sort());
  const deps = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).dependencies;
  for (const name of HUB_PACKAGES) assert.ok(deps[name], name);
});

test('the package has its own Node, the hub, the pages, the scripts and a manifest, and nothing private', () => {
  const { dir, manifest } = pkg();
  for (const f of ['node/node.exe', 'app/package.json', 'app/hub_server/server.js', 'app/hub_server/supervisor.js', 'app/hub_server/updater.js',
    'app/hub_server/lib/updateKey.js', 'app/dist/index.html', 'install.ps1', 'uninstall.ps1', 'update.ps1', 'Install Kullina Hub.cmd', 'Uninstall Kullina Hub.cmd', 'README.txt', 'manifest.json']) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'app', 'package.json'), 'utf8')).type, 'module');
  assert.equal(manifest.version, '9.9.9-test');
  assert.equal(manifest.node, process.version);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')), manifest);
  // A restaurant's data, the repo's settings and the tests stay behind.
  for (const f of ['app/hub_server/data', 'app/hub_server/test', 'app/.env', 'app/node_modules/vite', 'app/node_modules/react']) {
    assert.ok(!fs.existsSync(path.join(dir, f)), f);
  }
  for (const name of HUB_PACKAGES) assert.ok(fs.existsSync(path.join(dir, 'app', 'node_modules', name, 'package.json')), name);
});

test('the packaged hub starts from the package alone and serves the built pages', { timeout: 60000 }, async () => {
  const { dir } = pkg();
  const data = tmp();
  const cwd = tmp(); // no .env here
  const child = spawn(path.join(dir, 'node', 'node.exe'), [path.join(dir, 'app', 'hub_server', 'server.js')], {
    cwd, env: { ...process.env, HUB_DATA_DIR: data, HUB_DIST_DIR: path.join(dir, 'app', 'dist'), PORT: '0', NODE_PATH: '' }, windowsHide: true
  });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  try {
    const port = await new Promise((resolve, reject) => {
      const t = setInterval(() => {
        const m = out.match(/HUB_LISTENING_PORT=(\d+)/);
        if (m) { clearInterval(t); resolve(Number(m[1])); }
      }, 50);
      child.on('exit', code => { clearInterval(t); reject(new Error(`hub exited ${code}: ${out}`)); });
    });
    const body = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/' }, res => {
        let b = '';
        res.on('data', d => { b += d; });
        res.on('end', () => resolve({ status: res.statusCode, b }));
      }).on('error', reject);
    });
    assert.equal(body.status, 200);
    assert.match(body.b, /built page marker/);
    assert.doesNotMatch(out, /Cannot find (module|package)/);
  } finally {
    child.kill();
  }
});

test('the install, uninstall and update scripts parse', { skip: !isWindows }, () => {
  const { dir } = pkg();
  for (const f of ['install.ps1', 'uninstall.ps1', 'update.ps1']) {
    const r = spawnSync('powershell', ['-NoProfile', '-Command',
      `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${path.join(dir, f)}', [ref]$null, [ref]$e); $e | ForEach-Object { $_.Message }; exit $e.Count`], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stdout}${r.stderr}`);
  }
});

test('a dry run says what the install would do and touches nothing', { skip: !isWindows, timeout: 60000 }, () => {
  const { dir } = pkg();
  const where = tmp();
  const installDir = path.join(where, 'program');
  const homeDir = path.join(where, 'home');
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'install.ps1'),
    '-DryRun', '-Port', '4711', '-InstallDir', installDir, '-HomeDir', homeDir, '-UpdateUrl', 'https://updates.example.test/hub/'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const plan = r.stdout;
  assert.match(plan, /Kullina Hub 9\.9\.9-test/);
  assert.ok(plan.includes(`Copy the hub to ${installDir}`), plan);
  assert.ok(plan.includes(`Keep the restaurant's data in ${path.join(homeDir, 'data')}`), plan);
  assert.match(plan, /Write .*\.env with PORT=4711 and UPDATE_URL/);
  assert.match(plan, /update task "Kullina Hub Updater" as SYSTEM, daily at 04:00 and at boot/);
  assert.ok(plan.includes(`update.ps1" -HomeDir "${homeDir}"`), plan);
  assert.match(plan, /startup task "Kullina Hub".*LOCAL SERVICE/);
  assert.ok(plan.includes(`supervisor.js" --home "${homeDir}"`), plan);
  assert.match(plan, /firewall rule "Kullina Hub \(TCP 4711\)".*local network only/);
  assert.deepEqual(fs.readdirSync(where), [], 'a dry run creates nothing');
});

test('run with -File, as the update task and the uninstall shortcut run them, the scripts find their own folder', { skip: !isWindows, timeout: 60000 }, () => {
  const { dir } = pkg();
  const homeDir = path.join(tmp(), 'home');
  const run = (f, ...args) => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, f), ...args], { encoding: 'utf8' });
  const un = run('uninstall.ps1', '-DryRun', '-HomeDir', homeDir);
  assert.equal(un.status, 0, un.stdout + un.stderr);
  assert.ok(un.stdout.includes(`Would: Remove the program in ${dir}`), un.stdout + un.stderr);
  // No .env, so no update address: the updater runs and does nothing.
  fs.mkdirSync(path.join(homeDir, 'logs'), { recursive: true });
  const up = run('update.ps1', '-HomeDir', homeDir);
  assert.equal(up.status, 0, up.stdout + up.stderr);
});

test('a signed package: the archive and latest.json verify with the matching key, and the archive holds the package', { skip: spawnSync(TAR, ['--version']).status !== 0, timeout: 120000 }, () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const outDir = tmp();
  const { dir, manifest, release, archive } = buildPackage({ outDir, distDir: fakeDist(), version: '9.9.8-signed', signingKey: privateKey });
  assert.deepEqual(verifyRelease(release, publicKey), { ok: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, 'latest.json'), 'utf8')), release);
  assert.equal(path.basename(archive), release.file);
  assert.equal(release.file, 'kullina-hub-9.9.8-signed.tar.gz');
  assert.equal(release.built_at, manifest.built_at);
  assert.equal(release.version, manifest.version);
  const bytes = fs.readFileSync(archive);
  assert.equal(release.size, bytes.length);
  assert.equal(release.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  const listed = spawnSync(TAR, ['-tzf', archive], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout.split(/\r?\n/);
  for (const f of ['install.ps1', 'update.ps1', 'manifest.json', 'node/node.exe', 'app/hub_server/updater.js']) assert.ok(listed.includes(`${path.basename(dir)}/${f}`), f);
  assert.ok(listed.every(f => !f || f.startsWith(`${path.basename(dir)}/`)), 'everything is inside the package folder');
});

test('an unsigned package has no archive or latest.json, as before', () => {
  const { release, archive } = pkg();
  assert.equal(release, undefined);
  assert.equal(archive, undefined);
});
