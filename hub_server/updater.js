// The hub's updater (§4.9), run by the installer's "Kullina Hub Updater" task (as SYSTEM, daily and at boot) through update.ps1:
//
//   node updater.js --home C:\ProgramData\Kullina\Hub --install-dir "C:\Program Files\Kullina Hub"
//
// It reads UPDATE_URL from the home's .env, fetches the signed latest.json there (lib/hubUpdate.js), and when it names a build newer than
// the installed one, downloads the archive, checks it is exactly the one signed, and unpacks it into "<install dir>.update" (beside the
// program, where only administrators can write, not in the home, which the hub's own account can). Then update.ps1 runs the new
// package's install.ps1, which keeps the data and the version before. It exits 10 and prints "STAGED <folder>" when a package is ready,
// 0 when there is nothing to do, and 1 when it refused or failed, leaving nothing behind; each run is noted in home\logs\update.log.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { checkForUpdate, downloadRelease } from './lib/hubUpdate.js';
import { UPDATE_PUBLIC_KEY } from './lib/updateKey.js';

// Windows' own tar (bsdtar, there since 2018), not whatever another tar on the PATH would be.
export const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function updateUrl(home) {
  let env = '';
  try { env = fs.readFileSync(path.join(home, '.env'), 'utf8'); } catch { return ''; }
  const m = env.match(/^\s*UPDATE_URL\s*=\s*(.*?)\s*$/m);
  return m ? m[1].replace(/^(['"])(.*)\1$/, '$2') : '';
}

export async function runUpdate({ home, installDir, publicKey = UPDATE_PUBLIC_KEY, fetch = globalThis.fetch }) {
  const logs = path.join(home, 'logs');
  fs.mkdirSync(logs, { recursive: true });
  const note = text => fs.appendFileSync(path.join(logs, 'update.log'), `${new Date().toISOString()} ${text}\n`);
  const stage = `${installDir}.update`;
  const url = updateUrl(home);
  if (!url) return { code: 0 };
  try {
    const installed = readJson(path.join(installDir, 'manifest.json'));
    const release = await checkForUpdate({ url, publicKey, installed, fetch });
    if (!release) { note(`up to date at ${installed.version}`); return { code: 0 }; }
    note(`${release.version} (built ${release.built_at}) is newer than ${installed.version}; downloading`);
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    const archive = await downloadRelease({ url, release, to: stage, fetch });
    const r = spawnSync(TAR, ['-xzf', archive, '-C', stage], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error(`Could not unpack ${release.file}: ${r.stderr || r.error}`);
    fs.rmSync(archive);
    const staged = path.join(stage, release.file.replace(/\.tar\.gz$/, ''));
    let manifest = null;
    try { manifest = readJson(path.join(staged, 'manifest.json')); } catch { /* checked below */ }
    if (manifest?.version !== release.version || manifest?.built_at !== release.built_at) {
      throw new Error(`The package's manifest is not the release that was signed (${release.version}, built ${release.built_at}).`);
    }
    note(`${release.version} verified and unpacked to ${staged}`);
    return { code: 10, staged };
  } catch (err) {
    fs.rmSync(stage, { recursive: true, force: true });
    note(`refused or failed: ${err.message}`);
    return { code: 1, message: err.message };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  const home = arg('--home');
  const installDir = arg('--install-dir') || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (!home) {
    console.error('Usage: node updater.js --home <data, settings and logs folder> [--install-dir <program folder>]');
    process.exit(2);
  }
  const result = await runUpdate({ home, installDir });
  if (result.staged) console.log(`STAGED ${result.staged}`);
  if (result.message) console.error(result.message);
  process.exit(result.code);
}
