// The alert worker's entry point (Phase 2, P2-3). It looks at the fleet every minute and keeps the console's Alerts inbox true.
// It connects as the dedicated role `kullina_alerts` (migration 032) and, like the admin API, must never hold the Supabase service key.
//
//   ALERTS_DATABASE_URL  postgresql://kullina_alerts:...@host:5432/postgres   (on Supabase's pooler the user is kullina_alerts.<project-ref>)
//   ALERT_INTERVAL_MS    optional, default 60000
//
// It opens, refreshes and closes alerts. It does not page anyone: there is no channel to send through yet.

import { runPass } from './lib/pass.js';
import { makeWorkerDb, assertWorkerRole } from './lib/db.js';

const url = (process.env.ALERTS_DATABASE_URL || '').trim();
const problems = [];
if (!url) problems.push('ALERTS_DATABASE_URL is not set.');
else if (!/^postgres(ql)?:\/\//.test(url)) problems.push('ALERTS_DATABASE_URL is not a postgres:// address.');
else if (!/^kullina_alerts(\.[^:@]+)?$/.test(decodeURIComponent(new URL(url).username))) problems.push('ALERTS_DATABASE_URL must log in as kullina_alerts, the dedicated role (never the owner or the service role).');
for (const name of Object.keys(process.env)) {
  if (/service[_-]?(role|key)/i.test(name)) problems.push(`${name} is set: this process must never hold the service key.`);
}
if (problems.length) {
  console.error('[alert_worker] It will not start:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const { default: pg } = await import('pg');
const pool = new pg.Pool({ connectionString: url, max: 2, idleTimeoutMillis: 30000, ssl: process.env.ALERTS_DATABASE_SSL === 'off' ? false : { rejectUnauthorized: true } });
pool.on('error', err => console.error('[alert_worker] a database connection failed:', err.message));

try {
  await assertWorkerRole(sql => pool.query(sql));
} catch (err) {
  console.error(`[alert_worker] It will not start: ${err.message}`);
  process.exit(1);
}

const db = makeWorkerDb(pool);
const every = Number(process.env.ALERT_INTERVAL_MS) || 60_000;
let running = false;

async function tick() {
  if (running) return; // a slow pass is never overlapped by the next
  running = true;
  try {
    const r = await runPass(db);
    console.log(`[alert_worker] ${new Date().toISOString()} looked at ${r.tenants} restaurant(s): ${r.active} alert condition(s) true, ${r.closed} closed.`);
  } catch (err) {
    console.error('[alert_worker] a pass failed; every alert was left as it was:', err.message);
  } finally {
    running = false;
  }
}

console.log(`[alert_worker] running as kullina_alerts, every ${Math.round(every / 1000)} s.`);
await tick();
setInterval(tick, every);
