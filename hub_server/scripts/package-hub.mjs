// Builds the folder a restaurant's laptop is installed from (§4.9): `npm run build && npm run package:hub`.
//
//   kullina-hub-<version>/
//     node/node.exe              this machine's Node, so the laptop needs nothing installed first
//     app/hub_server/            server.js, supervisor.js, updater.js and lib/ (no data, no tests)
//     app/dist/                  the built pages
//     app/node_modules/          only the packages the hub imports, and theirs, copied from this repo's node_modules
//     app/package.json           the version the hub reports to the cloud
//     install.ps1, uninstall.ps1, update.ps1, Install Kullina Hub.cmd, Uninstall Kullina Hub.cmd, README.txt   (from hub_server/installer/)
//     manifest.json              version, Node version, when it was built
//
// Signed (`npm run package:hub -- --sign <private key .pem>`, or KULLINA_UPDATE_SIGNING_KEY=<that file>), it also writes
// kullina-hub-<version>.tar.gz and latest.json beside the folder: the two files to put at the hubs' update address (lib/hubUpdate.js).
//
// Copying from node_modules rather than running npm keeps the build offline and the versions exactly the ones the tests ran on.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { signRelease } from '../lib/hubUpdate.js';
import { TAR } from '../updater.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** What the hub imports; hubPackage.test.mjs fails when an import is added and this is not. */
export const HUB_PACKAGES = ['@supabase/supabase-js', 'cors', 'dotenv', 'express', 'qrcode', 'ws'];

function findPackage(name, fromDir, root) {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (dir === root || dir === path.dirname(dir)) return null;
  }
}

/** Copies `names` and everything they depend on from root/node_modules into `toModules`, keeping npm's layout. */
function copyPackages(names, root, toModules) {
  const modules = path.join(root, 'node_modules');
  const seen = new Set();
  const queue = names.map(name => ({ name, from: root, required: true }));
  while (queue.length) {
    const { name, from, required } = queue.shift();
    const dir = findPackage(name, from, root);
    if (!dir) {
      if (required) throw new Error(`${name} is needed by the hub but is not in node_modules (run npm ci)`);
      continue;
    }
    if (seen.has(dir)) continue;
    seen.add(dir);
    const rel = path.relative(modules, dir);
    // A package nested inside another's node_modules comes with its parent's copy.
    if (!rel.split(path.sep).includes('node_modules')) fs.cpSync(dir, path.join(toModules, rel), { recursive: true, dereference: true });
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys(pj.dependencies ?? {})) queue.push({ name: dep, from: dir, required: true });
    for (const dep of Object.keys({ ...pj.optionalDependencies, ...pj.peerDependencies })) queue.push({ name: dep, from: dir, required: false });
  }
}

function defaultVersion() {
  const { version } = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  const sha = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout?.trim();
  return sha ? `${version}+${sha}` : version;
}

export function buildPackage({ outDir = path.join(REPO, 'release'), distDir = path.join(REPO, 'dist'), version = defaultVersion(), nodeExe = process.execPath, signingKey = null } = {}) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error(`No built pages in ${distDir} (run npm run build first)`);
  const nodeVersion = spawnSync(nodeExe, ['-v'], { encoding: 'utf8' }).stdout.trim();
  const dir = path.join(outDir, `kullina-hub-${version}`);
  fs.rmSync(dir, { recursive: true, force: true });
  const app = path.join(dir, 'app');

  fs.mkdirSync(path.join(dir, 'node'), { recursive: true });
  fs.copyFileSync(nodeExe, path.join(dir, 'node', 'node.exe'));

  fs.mkdirSync(path.join(app, 'hub_server'), { recursive: true });
  for (const f of ['server.js', 'supervisor.js', 'updater.js']) fs.copyFileSync(path.join(REPO, 'hub_server', f), path.join(app, 'hub_server', f));
  fs.cpSync(path.join(REPO, 'hub_server', 'lib'), path.join(app, 'hub_server', 'lib'), { recursive: true });
  fs.cpSync(distDir, path.join(app, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'kullina-hub', version, private: true, type: 'module' }, null, 2) + '\n');
  copyPackages(HUB_PACKAGES, REPO, path.join(app, 'node_modules'));

  fs.cpSync(path.join(REPO, 'hub_server', 'installer'), dir, { recursive: true });
  const manifest = { version, node: nodeVersion, built_at: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (!signingKey) return { dir, manifest };

  const file = `${path.basename(dir)}.tar.gz`;
  const archive = path.join(outDir, file);
  const r = spawnSync(TAR, ['-czf', archive, '-C', outDir, path.basename(dir)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`tar failed: ${r.stderr || r.error}`);
  const bytes = fs.readFileSync(archive);
  const release = signRelease({ ...manifest, file, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }, signingKey);
  fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(release, null, 2) + '\n');
  return { dir, manifest, release, archive };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--sign');
  const keyFile = i > 0 ? process.argv[i + 1] : process.env.KULLINA_UPDATE_SIGNING_KEY;
  const { dir, manifest, archive } = buildPackage({ signingKey: keyFile ? fs.readFileSync(keyFile, 'utf8') : null });
  console.log(`Built Kullina Hub ${manifest.version} (Node ${manifest.node}) in ${dir}`);
  if (archive) console.log(`Signed release: ${archive} and ${path.join(path.dirname(archive), 'latest.json')}`);
}
