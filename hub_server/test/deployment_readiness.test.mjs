import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

// Pillars 1.1, 1.2, 2.1 and 2.2 look at things only a built or configured machine has: compiled pages and the
// .env files. A fresh checkout (CI, a teammate's first clone) has neither, and CI builds after it tests, so the
// check is skipped there, with the reason shown, instead of failing. On a machine that has them it still runs.
const notHere = file => !fs.existsSync(path.join(ROOT, file)) && `${file} is not here: this check is for a machine that has built or configured the app`;

// ============================================================================
// PILLAR 1: PRODUCTION BUILDS & ASSET INTEGRITY
// ============================================================================

test('Pillar 1.1: Main production build has all 9 HTML application surfaces', { skip: notHere('dist') }, () => {
  const surfaces = [
    'index.html',
    'owner.html',
    'ops.html',
    'waiter.html',
    'station.html',
    'diner.html',
    'reserve.html',
    'admin.html',
    'dashboard.html'
  ];
  for (const s of surfaces) {
    const p = path.join(ROOT, 'dist', s);
    assert.ok(fs.existsSync(p), `Missing compiled surface: dist/${s}. Run "npm run build".`);
    const size = fs.statSync(p).size;
    assert.ok(size > 200, `Surface dist/${s} is unexpectedly small (${size} bytes)`);
  }
});

test('Pillar 1.2: Super Admin production bundle is compiled and isolated', { skip: notHere('admin_web/dist') }, () => {
  const adminIndex = path.join(ROOT, 'admin_web', 'dist', 'index.html');
  assert.ok(fs.existsSync(adminIndex), 'Missing admin_web/dist/index.html. Run "npm run build:admin".');

  const assetsDir = path.join(ROOT, 'admin_web', 'dist', 'assets');
  assert.ok(fs.existsSync(assetsDir), 'Missing admin_web/dist/assets directory');

  const jsFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.js'));
  assert.ok(jsFiles.length > 0, 'No JS bundles found in admin_web/dist/assets');

  // INVARIANT I10: Bundle Isolation
  // The admin web bundle must NOT contain strings from the kitchen display
  let combinedAdminJs = '';
  for (const js of jsFiles) {
    combinedAdminJs += fs.readFileSync(path.join(assetsDir, js), 'utf8');
  }
  assert.doesNotMatch(
    combinedAdminJs,
    /Kitchen Display/,
    'Invariant I10 Violated: admin_web bundle contains "Kitchen Display" leak'
  );
});

test('Pillar 1.3: Invariant I2 — No service role keys leaked in client-facing bundles', () => {
  const distAssets = fs.existsSync(path.join(ROOT, 'dist', 'assets'))
    ? fs.readdirSync(path.join(ROOT, 'dist', 'assets')).filter(f => f.endsWith('.js'))
    : [];

  const adminAssets = fs.existsSync(path.join(ROOT, 'admin_web', 'dist', 'assets'))
    ? fs.readdirSync(path.join(ROOT, 'admin_web', 'dist', 'assets')).filter(f => f.endsWith('.js'))
    : [];

  let allClientCode = '';
  for (const f of distAssets) {
    allClientCode += fs.readFileSync(path.join(ROOT, 'dist', 'assets', f), 'utf8');
  }
  for (const f of adminAssets) {
    allClientCode += fs.readFileSync(path.join(ROOT, 'admin_web', 'dist', 'assets', f), 'utf8');
  }

  // Ensure no secret service_role token is baked into compiled JS
  assert.doesNotMatch(allClientCode, /"role":"service_role"/, 'Invariant I2 Violated: service_role token found in bundle');
  assert.doesNotMatch(allClientCode, /SUPABASE_SERVICE_ROLE_KEY/, 'SUPABASE_SERVICE_ROLE_KEY string found in client code');
});

// ============================================================================
// PILLAR 2: ENVIRONMENT CONFIGURATION & SECURITY
// ============================================================================

test('Pillar 2.1: Root .env contains required runtime parameters', { skip: notHere('.env') }, () => {
  const envPath = path.join(ROOT, '.env');
  assert.ok(fs.existsSync(envPath), 'Root .env file is missing');
  const envContent = fs.readFileSync(envPath, 'utf8');

  assert.match(envContent, /VITE_SUPABASE_URL=https:\/\/[a-z0-9]+\.supabase\.co/, 'Missing or malformed VITE_SUPABASE_URL');
  assert.match(envContent, /VITE_SUPABASE_ANON_KEY=ey/, 'Missing or malformed VITE_SUPABASE_ANON_KEY');
  assert.match(envContent, /OPS_TOKEN=.+/, 'Missing OPS_TOKEN');

  // Verify OPS_TOKEN length >= 20
  const match = envContent.match(/OPS_TOKEN=([^\r\n]+)/);
  assert.ok(match && match[1].trim().length >= 20, 'OPS_TOKEN must be at least 20 characters');
});

test('Pillar 2.2: Admin Web .env contains valid configuration', { skip: notHere('admin_web/.env') }, () => {
  const adminEnvPath = path.join(ROOT, 'admin_web', '.env');
  assert.ok(fs.existsSync(adminEnvPath), 'admin_web/.env file is missing');
  const content = fs.readFileSync(adminEnvPath, 'utf8');

  assert.match(content, /VITE_ADMIN_API_URL=/, 'Missing VITE_ADMIN_API_URL in admin_web/.env');
  assert.match(content, /VITE_SUPABASE_URL=/, 'Missing VITE_SUPABASE_URL in admin_web/.env');
  assert.match(content, /VITE_SUPABASE_ANON_KEY=/, 'Missing VITE_SUPABASE_ANON_KEY in admin_web/.env');
});

// ============================================================================
// PILLAR 3: DATABASE MIGRATIONS INTEGRITY (001-029)
// ============================================================================

test('Pillar 3.1: All 29 database migrations are present and well-formed', () => {
  const migrationsDir = path.join(ROOT, 'database', 'migrations');
  assert.ok(fs.existsSync(migrationsDir), 'database/migrations directory is missing');

  const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql'));
  assert.ok(files.length >= 29, `Expected at least 29 migrations, found ${files.length}`);

  for (let i = 1; i <= 29; i++) {
    const prefix = String(i).padStart(3, '0');
    const match = files.find(f => f.startsWith(prefix));
    assert.ok(match, `Missing migration ${prefix}`);

    const sql = fs.readFileSync(path.join(migrationsDir, match), 'utf8');
    assert.ok(sql.includes('BEGIN') || sql.includes('CREATE') || sql.includes('ALTER'), `Migration ${match} appears empty`);
  }
});

test('Pillar 3.2: Owner View code contains graceful fallback for unmigrated columns', () => {
  const ownerDataPath = path.join(ROOT, 'src', 'owner', 'lib', 'ownerData.js');
  assert.ok(fs.existsSync(ownerDataPath), 'src/owner/lib/ownerData.js is missing');
  const code = fs.readFileSync(ownerDataPath, 'utf8');

  // Verify resilience against missing plan_status
  assert.ok(
    code.includes('plan_status') && code.includes('res.error'),
    'Owner view missing resilient fallback for unmigrated database columns'
  );
});

// ============================================================================
// PILLAR 4: LOCAL-FIRST CORE & DATA RESILIENCE
// ============================================================================

test('Pillar 4.1: Hub local data storage caches exist and parse cleanly', () => {
  const dataDir = path.join(ROOT, 'hub_server', 'data');
  assert.ok(fs.existsSync(dataDir), 'hub_server/data directory missing');

  const requiredJsons = ['hub_config.json', 'menu_cache.json', 'tables_cache.json'];
  for (const name of requiredJsons) {
    const file = path.join(dataDir, name);
    assert.ok(fs.existsSync(file), `Missing local cache: hub_server/data/${name}`);
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotThrow(() => JSON.parse(text), `Malformed JSON in hub_server/data/${name}`);
  }
});

test('Pillar 4.2: Super Admin mock Demo API exists and conforms to contract', async () => {
  const demoApiPath = path.join(ROOT, 'admin_web', 'src', 'lib', 'demoApi.js');
  assert.ok(fs.existsSync(demoApiPath), 'admin_web/src/lib/demoApi.js is missing');

  const { createDemoApi, DEMO_USER } = await import('../../admin_web/src/lib/demoApi.js');
  assert.ok(typeof createDemoApi === 'function', 'createDemoApi is not a function');
  assert.ok(DEMO_USER?.user?.email, 'DEMO_USER missing user.email shape');

  const api = createDemoApi();
  const fleet = await api.fleet();
  assert.ok(fleet.summary, 'demoApi.fleet() missing summary');
  assert.ok(Array.isArray(fleet.tenants), 'demoApi.fleet() missing tenants array');
  assert.ok(fleet.tenants.length >= 2, 'demoApi.fleet() must have at least 2 demo restaurants');

  const metrics = await api.billingMetrics();
  assert.ok(metrics.metrics?.mrr_inr !== undefined, 'demoApi.billingMetrics() missing mrr_inr');
});
