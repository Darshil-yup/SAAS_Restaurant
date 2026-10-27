import test from 'node:test';
import assert from 'node:assert/strict';

import { ALLOWLISTED_COMMANDS, createCommandExecutor } from '../lib/commandExecutor.js';
import { sanitizeLogLine, sanitizeLogs, collectDiagnostics } from '../lib/diagnostics.js';

test('ALLOWLISTED_COMMANDS is strictly pinned (default-deny)', () => {
  assert.deepEqual([...ALLOWLISTED_COMMANDS].sort(), ['force_resync', 'request_diagnostics'].sort());
});

test('sanitizeLogLine redacts PINs, tokens, passwords, customer phone numbers, and emails', () => {
  const secretLine = 'Staff login pin=4321, token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.xyz", customer phone: 9822012345, email: guest@test.com';
  const clean = sanitizeLogLine(secretLine);

  assert.doesNotMatch(clean, /4321/);
  assert.doesNotMatch(clean, /9822012345/);
  assert.doesNotMatch(clean, /guest@test\.com/);
  assert.match(clean, /pin=\[redacted\]/i);
  assert.match(clean, /\[phone-redacted\]/);
  assert.match(clean, /\[email-redacted\]/);
});

test('sanitizeLogs caps log output to limit and preserves structure', () => {
  const logs = Array.from({ length: 80 }, (_, i) => ({
    time: '2026-10-27T12:00:00Z',
    level: 'info',
    msg: `Log entry ${i}`
  }));

  const cleaned = sanitizeLogs(logs, 50);
  assert.equal(cleaned.length, 50);
  assert.equal(cleaned[49].msg, 'Log entry 79');
});

test('collectDiagnostics gathers environment, sync, floor, and config metrics without sensitive diner data (Invariant I9)', () => {
  const now = new Date('2026-10-27T12:00:00.000Z');
  const startedAt = new Date('2026-10-27T10:00:00.000Z');

  const bundle = collectDiagnostics({
    version: '1.2.0',
    startedAt,
    now: () => now,
    syncQueue: {
      getStatus: () => ({ queued: 14, quarantined: 1, last_synced_at: '2026-10-27T11:58:00.000Z' })
    },
    deviceAuth: { activeDeviceCount: () => 4 },
    waiterStore: { listActive: () => [{ id: 'w1' }, { id: 'w2' }] },
    config: { printers_count: 2, tables_count: 15, kds_enabled: true },
    recentLogs: ['Starting KDS listener on port 4000', 'Thermal printer ESC/POS connected']
  });

  assert.equal(bundle.environment.hub_version, '1.2.0');
  assert.equal(bundle.environment.uptime_seconds, 7200);
  assert.equal(bundle.sync.queued, 14);
  assert.equal(bundle.sync.quarantined, 1);
  assert.equal(bundle.floor.active_devices, 4);
  assert.equal(bundle.floor.active_waiters, 2);
  assert.equal(bundle.config_flags.printers_count, 2);
  assert.equal(bundle.config_flags.tables_count, 15);
  assert.equal(bundle.recent_logs.length, 2);

  // String check on entire bundle for forbidden data
  const text = JSON.stringify(bundle);
  assert.doesNotMatch(text, /pin|password|secret|bill_items|guest_name|pairing_code/i);
});

test('commandExecutor rejects unknown commands and returns failed status', async () => {
  const logged = [];
  const executor = createCommandExecutor({
    onLog: (lvl, msg) => logged.push({ lvl, msg })
  });

  const outcome = await executor.execute({
    id: 'cmd-err-1',
    command: 'wipe_invoices',
    payload: {}
  });

  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.result.error, 'UNKNOWN_COMMAND');
  assert.ok(logged.some(l => l.lvl === 'error' && l.msg.includes('REJECTED')));
});

test('commandExecutor executes force_resync and returns acked status', async () => {
  let syncTriggered = false;
  const executor = createCommandExecutor({
    syncQueue: {
      trigger: async () => { syncTriggered = true; return { ok: true }; },
      getStatus: () => ({ queued: 0 })
    }
  });

  const outcome = await executor.execute({
    id: 'cmd-sync-1',
    command: 'force_resync',
    payload: {}
  });

  assert.equal(syncTriggered, true);
  assert.equal(outcome.status, 'acked');
  assert.equal(outcome.result.command, 'force_resync');
  assert.equal(outcome.result.queued, 0);
});

test('commandExecutor executes request_diagnostics and returns acked with bundle', async () => {
  const executor = createCommandExecutor({
    version: '1.2.3',
    startedAt: '2026-10-27T08:00:00Z',
    syncQueue: { getStatus: () => ({ queued: 3, quarantined: 0 }) },
    deviceAuth: { activeDeviceCount: () => 2 },
    waiterStore: { listActive: () => [1, 2, 3] }
  });

  const outcome = await executor.execute({
    id: 'cmd-diag-1',
    command: 'request_diagnostics',
    payload: {}
  });

  assert.equal(outcome.status, 'acked');
  assert.ok(outcome.result.diagnostics);
  assert.equal(outcome.result.diagnostics.environment.hub_version, '1.2.3');
  assert.equal(outcome.result.diagnostics.sync.queued, 3);
});

test('commandExecutor is idempotent: duplicate delivery returns cached outcome without re-executing', async () => {
  let triggerCount = 0;
  const executor = createCommandExecutor({
    syncQueue: {
      trigger: async () => { triggerCount++; return { ok: true }; },
      getStatus: () => ({ queued: 0 })
    }
  });

  const first = await executor.execute({ id: 'cmd-dup-1', command: 'force_resync', payload: {} });
  const second = await executor.execute({ id: 'cmd-dup-1', command: 'force_resync', payload: {} });

  assert.equal(triggerCount, 1, 'underlying operation executed only once');
  assert.deepEqual(first, second);
  assert.equal(executor.isExecuted('cmd-dup-1'), true);
});
