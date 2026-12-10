// What the Windows installer starts at boot (§4.9, hub_server/installer/): it runs the hub (server.js) as a child, starts it again
// whenever it stops, and writes what the hub prints to a log that rolls over, so a laptop left running for months cannot fill its disk.
//
//   node supervisor.js --home C:\ProgramData\Kullina\Hub
//
// The home holds everything that is the restaurant's: the hub's data (home\data), its settings (home\.env, read because the hub runs
// with the home as its working folder) and its logs (home\logs). The program folder holds only what an update replaces.
//
// A child rather than an import, so that a hub that dies, or hangs on exit, is replaced without the supervisor going with it. The
// wait between restarts doubles from 2 seconds to a minute, so a hub that cannot start (its port taken, a broken .env) does not spin,
// and starts over once a hub has run for 5 minutes.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DELAYS = { first: 2000, max: 60000, steady: 5 * 60 * 1000 };

export function nextDelay(previous, ranMs, delays = DELAYS) {
  if (!previous || ranMs >= delays.steady) return delays.first;
  return Math.min(previous * 2, delays.max);
}

/** hub.log in `dir`, rolled to hub.log.1 … hub.log.<keep> when the next write would take it past `maxBytes`. */
export function createRotatingLog({ dir, maxBytes = 5 * 1024 * 1024, keep = 5 }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'hub.log');
  let fd = fs.openSync(file, 'a');
  let size = fs.fstatSync(fd).size;
  const roll = () => {
    fs.closeSync(fd);
    fs.rmSync(`${file}.${keep}`, { force: true });
    for (let i = keep - 1; i >= 1; i--) if (fs.existsSync(`${file}.${i}`)) fs.renameSync(`${file}.${i}`, `${file}.${i + 1}`);
    fs.renameSync(file, `${file}.1`);
    fd = fs.openSync(file, 'a');
    size = 0;
  };
  return {
    write(chunk) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      if (size > 0 && size + buf.length > maxBytes) roll();
      fs.writeSync(fd, buf);
      size += buf.length;
    },
    close() { fs.closeSync(fd); }
  };
}

export function supervise({ entry, home, distDir, nodePath = process.execPath, delays = DELAYS, log = createRotatingLog({ dir: path.join(home, 'logs') }) }) {
  const note = text => log.write(`${new Date().toISOString()} [supervisor] ${text}\n`);
  let child = null;
  let timer = null;
  let stopping = false;
  let delay = 0;

  const start = () => {
    const started = Date.now();
    note(`starting the hub (${entry})`);
    child = spawn(nodePath, [entry], {
      cwd: home,
      env: { ...process.env, HUB_DATA_DIR: path.join(home, 'data'), HUB_DIST_DIR: distDir },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    child.stdout.on('data', d => log.write(d));
    child.stderr.on('data', d => log.write(d));
    child.on('error', error => note(`could not start the hub: ${error.message}`));
    child.on('exit', (code, signal) => {
      child = null;
      if (stopping) return;
      delay = nextDelay(delay, Date.now() - started, delays);
      note(`the hub exited with code ${code ?? signal}; restarting in ${Math.round(delay / 1000)}s`);
      timer = setTimeout(start, delay);
    });
  };

  start();
  return {
    running: () => child !== null,
    stop: () => new Promise(resolve => {
      stopping = true;
      clearTimeout(timer);
      const done = () => { note('stopped'); log.close(); resolve(); };
      if (!child) return done();
      child.once('exit', done);
      child.kill();
    })
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--home');
  const home = i > 0 ? process.argv[i + 1] : null;
  if (!home) {
    console.error('Usage: node supervisor.js --home <folder for the data, settings and logs>');
    process.exit(2);
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  const sup = supervise({ entry: path.join(here, 'server.js'), home, distDir: path.join(here, '..', 'dist') });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => sup.stop().then(() => process.exit(0)));
}
