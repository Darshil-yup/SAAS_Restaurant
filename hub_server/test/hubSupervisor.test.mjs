import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { nextDelay, createRotatingLog, supervise, DELAYS } from '../supervisor.js';

// The supervisor the Windows installer starts at boot (§4.9). It runs the hub as a child, restarts it when it stops, and writes what
// the hub prints to a log that cannot fill the disk. What is tested: the wait between restarts, the log's rotation, and that a hub
// which dies is started again with the installed layout (its data folder, the built pages, its home as the working folder so the
// home's .env is read).

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kl-sup-'));
const until = async (check, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('timed out');
};

test('the wait before a restart doubles from 2 seconds to at most a minute, and starts over after a hub that ran 5 minutes', () => {
  assert.equal(nextDelay(0, 0), 2000);
  assert.equal(nextDelay(2000, 1000), 4000);
  assert.equal(nextDelay(32000, 1000), 60000);
  assert.equal(nextDelay(60000, 1000), 60000);
  assert.equal(nextDelay(60000, 5 * 60 * 1000), 2000);
  assert.deepEqual(DELAYS, { first: 2000, max: 60000, steady: 5 * 60 * 1000 });
});

test('the log rolls over at its size limit and keeps a fixed number of old files', () => {
  const dir = tmp();
  const log = createRotatingLog({ dir, maxBytes: 100, keep: 2 });
  for (let i = 0; i < 8; i++) log.write('x'.repeat(49) + '\n');
  log.close();
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['hub.log', 'hub.log.1', 'hub.log.2']);
  for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size <= 100, f);
});

test('a hub that stops is started again, in its home, with its data folder and the built pages', async () => {
  const home = tmp();
  const marker = path.join(home, 'runs.txt');
  // A stand-in for server.js: records how it was started, prints a line, and dies on its first run only.
  const entry = path.join(home, 'fake-server.mjs');
  fs.writeFileSync(entry, `
    import fs from 'node:fs';
    fs.appendFileSync(${JSON.stringify(marker)}, JSON.stringify({ cwd: process.cwd(), data: process.env.HUB_DATA_DIR, dist: process.env.HUB_DIST_DIR }) + '\\n');
    console.log('hub says hello');
    const runs = fs.readFileSync(${JSON.stringify(marker)}, 'utf8').trim().split('\\n').length;
    if (runs === 1) process.exit(3);
    setInterval(() => {}, 1000);
  `);
  const sup = supervise({ entry, home, distDir: 'C:/somewhere/dist', delays: { first: 50, max: 200, steady: 60000 } });
  try {
    await until(() => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim().split('\n').length === 2);
    const runs = fs.readFileSync(marker, 'utf8').trim().split('\n').map(JSON.parse);
    for (const r of runs) {
      assert.equal(path.resolve(r.cwd), path.resolve(home));
      assert.equal(r.data, path.join(home, 'data'));
      assert.equal(r.dist, 'C:/somewhere/dist');
    }
    await until(() => /exited with code 3/.test(fs.readFileSync(path.join(home, 'logs', 'hub.log'), 'utf8')));
    const text = fs.readFileSync(path.join(home, 'logs', 'hub.log'), 'utf8');
    assert.match(text, /hub says hello/);
    assert.match(text, /restarting in 0s/);
  } finally {
    await sup.stop();
  }
  assert.equal(sup.running(), false);
});
