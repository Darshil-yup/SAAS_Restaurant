import test from 'node:test';
import assert from 'node:assert/strict';

import { createHeartbeatRunner, pollAndExecuteCommands } from '../lib/heartbeat.js';

const RID = '11111111-2222-4333-8444-555555555555';
const NOW = new Date('2026-10-27T12:00:00.000Z');

test('pollAndExecuteCommands polls, executes, and acknowledges commands', async () => {
  const executed = [];
  const acked = [];

  const fakeClient = {
    rpc: async (fn, params) => {
      if (fn === 'hub_poll_commands') {
        return {
          data: [
            { id: 'cmd-1', command: 'force_resync', payload: {}, expires_at: '2026-10-27T13:00:00Z' }
          ],
          error: null
        };
      }
      if (fn === 'hub_ack_command') {
        acked.push(params);
        return { data: { success: true }, error: null };
      }
      return { data: null, error: new Error('unknown rpc') };
    }
  };

  const fakeExecutor = {
    execute: async cmd => {
      executed.push(cmd);
      return { status: 'acked', result: { ok: true, queued: 0 } };
    }
  };

  const result = await pollAndExecuteCommands(fakeClient, RID, fakeExecutor);
  assert.equal(result.polled, 1);
  assert.equal(result.executed, 1);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].id, 'cmd-1');
  assert.equal(acked.length, 1);
  assert.equal(acked[0].p_command_id, 'cmd-1');
  assert.equal(acked[0].p_status, 'acked');
  assert.deepEqual(acked[0].p_result, { ok: true, queued: 0 });
});

test('heartbeat runner with executor processes commands on beat', async () => {
  const acked = [];
  const fakeCloud = {
    from: () => ({
      upsert: async () => ({ error: null })
    }),
    rpc: async (fn, params) => {
      if (fn === 'hub_poll_commands') {
        return {
          data: [
            { id: 'cmd-diag', command: 'request_diagnostics', payload: {}, expires_at: '2026-10-28T12:00:00Z' }
          ],
          error: null
        };
      }
      if (fn === 'hub_ack_command') {
        acked.push(params);
        return { data: { success: true }, error: null };
      }
      return { data: null, error: null };
    }
  };

  const fakeExecutor = {
    execute: async cmd => ({ status: 'acked', result: { ok: true, diagnostics: { uptime: 100 } } })
  };

  const runner = createHeartbeatRunner({
    cloudSession: async () => ({ rid: RID, client: fakeCloud }),
    collect: () => ({ startedAt: NOW, version: '1.0.0', sync: { queued: 0, quarantined: 0 } }),
    executor: fakeExecutor,
    now: () => NOW
  });

  const beat = await runner.run();
  assert.equal(beat.ok, true);
  assert.equal(acked.length, 1);
  assert.equal(acked[0].p_command_id, 'cmd-diag');
  assert.equal(acked[0].p_status, 'acked');
});

test('failure in command polling or execution never fails the heartbeat (fail-soft)', async () => {
  const fakeCloud = {
    from: () => ({
      upsert: async () => ({ error: null })
    }),
    rpc: async () => {
      throw new Error('Database connection failed during command poll');
    }
  };

  const fakeExecutor = {
    execute: async () => { throw new Error('executor exploded'); }
  };

  const runner = createHeartbeatRunner({
    cloudSession: async () => ({ rid: RID, client: fakeCloud }),
    collect: () => ({ startedAt: NOW, version: '1.0.0', sync: { queued: 0, quarantined: 0 } }),
    executor: fakeExecutor,
    now: () => NOW
  });

  const beat = await runner.run();
  assert.equal(beat.ok, true, 'heartbeat still succeeds even if command polling threw');
});
