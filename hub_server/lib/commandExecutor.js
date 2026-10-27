import { collectDiagnostics } from './diagnostics.js';

// Hub-side Command Executor (Phase 4, P4-2)
//
// Contract (§9):
// 1. Hub executes ONLY allowlisted types from a pinned hub-local allowlist (default-deny).
// 2. Idempotent by command id: remembers recent executions and tolerates duplicate delivery.
// 3. Unknown types are rejected loudly to error log and acked as 'failed'.
// 4. Invariant I1: No command can touch, modify, or delete bills, invoices, cash-ups, guests, or orders.

export const ALLOWLISTED_COMMANDS = Object.freeze([
  'force_resync',
  'request_diagnostics'
]);

const MAX_EXECUTED_HISTORY = 500;

export function createCommandExecutor({
  syncQueue,
  deviceAuth,
  waiterStore,
  version,
  startedAt,
  config = {},
  recentLogs = [],
  now = () => new Date(),
  onLog = (lvl, msg) => console[lvl === 'error' ? 'error' : 'log'](msg)
} = {}) {
  // Bounded cache of executed command IDs: Map<command_id, { status, result, executed_at }>
  const executed = new Map();

  function remember(id, outcome) {
    if (executed.size >= MAX_EXECUTED_HISTORY) {
      const oldestKey = executed.keys().next().value;
      executed.delete(oldestKey);
    }
    executed.set(id, outcome);
  }

  /**
   * Executes a command received from cloud heartbeat poll.
   * Returns `{ status: 'acked' | 'failed', result: object }`.
   * Never throws.
   */
  async function execute(cmd) {
    if (!cmd || !cmd.id || !cmd.command) {
      onLog('error', `⚠️ Received malformed command payload: ${JSON.stringify(cmd)}`);
      return { status: 'failed', result: { error: 'MALFORMED_COMMAND' } };
    }

    // Idempotency: return cached result if already executed
    if (executed.has(cmd.id)) {
      return executed.get(cmd.id);
    }

    // Default-deny allowlist check
    if (!ALLOWLISTED_COMMANDS.includes(cmd.command)) {
      onLog('error', `🛑 REJECTED unsupported hub command: "${cmd.command}" (Command ID: ${cmd.id}). Rejecting as failed.`);
      const failure = {
        status: 'failed',
        result: {
          error: 'UNKNOWN_COMMAND',
          command: cmd.command,
          message: `Command "${cmd.command}" is not permitted by hub-local allowlist.`
        }
      };
      remember(cmd.id, failure);
      return failure;
    }

    try {
      if (cmd.command === 'force_resync') {
        let triggerRes = null;
        if (syncQueue?.trigger && typeof syncQueue.trigger === 'function') {
          triggerRes = await syncQueue.trigger();
        }
        const queued = syncQueue?.getStatus?.()?.queued ?? 0;
        const outcome = {
          status: 'acked',
          result: {
            ok: true,
            command: 'force_resync',
            queued,
            triggered_at: (now instanceof Date ? now : now()).toISOString(),
            details: triggerRes && typeof triggerRes === 'object' ? triggerRes : {}
          }
        };
        remember(cmd.id, outcome);
        return outcome;
      }

      if (cmd.command === 'request_diagnostics') {
        const bundle = collectDiagnostics({
          version,
          startedAt,
          now,
          syncQueue,
          deviceAuth,
          waiterStore,
          config,
          recentLogs
        });

        const outcome = {
          status: 'acked',
          result: {
            ok: true,
            command: 'request_diagnostics',
            diagnostics: bundle
          }
        };
        remember(cmd.id, outcome);
        return outcome;
      }

      // Should not be reached due to allowlist, but defend in depth
      return { status: 'failed', result: { error: 'UNHANDLED_COMMAND' } };
    } catch (err) {
      onLog('error', `⚠️ Failed executing command ${cmd.command} (${cmd.id}): ${err.message}`);
      const errOutcome = {
        status: 'failed',
        result: {
          error: 'EXECUTION_ERROR',
          message: err.message
        }
      };
      remember(cmd.id, errOutcome);
      return errOutcome;
    }
  }

  return {
    execute,
    isExecuted: id => executed.has(id),
    allowlist: ALLOWLISTED_COMMANDS
  };
}
