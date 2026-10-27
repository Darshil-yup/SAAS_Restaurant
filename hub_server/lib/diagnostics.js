import os from 'node:os';
import { redact } from './log.js';

// Diagnostics Bundle Collector (Phase 4, P4-3, Invariant I9)
//
// Invariant I9: Counts, times, configurations, and redacted log lines only.
// NEVER secrets, PIN hashes, tokens, bill contents, guest names, or phone numbers.

/**
 * Redacts guest phones, emails, and credentials from log lines.
 */
export function sanitizeLogLine(line) {
  let text = redact(typeof line === 'string' ? line : JSON.stringify(line));
  // Redact 10-digit Indian phone numbers
  text = text.replace(/\b(?:\+91|0)?[6-9]\d{9}\b/g, '[phone-redacted]');
  // Redact email addresses
  text = text.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email-redacted]');
  return text;
}

/**
 * Sanitizes and caps recent log records.
 */
export function sanitizeLogs(logs = [], limit = 50) {
  if (!Array.isArray(logs)) return [];
  return logs
    .slice(-limit)
    .map(entry => {
      if (typeof entry === 'string') {
        return sanitizeLogLine(entry);
      }
      if (entry && typeof entry === 'object') {
        return {
          time: entry.time || new Date().toISOString(),
          level: entry.level || 'info',
          msg: sanitizeLogLine(entry.msg || entry.message || '')
        };
      }
      return sanitizeLogLine(String(entry));
    });
}

/**
 * Collects a clean, privacy-preserving diagnostics bundle.
 */
export function collectDiagnostics({
  version,
  startedAt,
  now = () => new Date(),
  syncQueue,
  deviceAuth,
  waiterStore,
  config = {},
  recentLogs = []
} = {}) {
  const currentNow = now instanceof Date ? now : now();
  const nowMs = currentNow.getTime();
  const startMs = startedAt ? new Date(startedAt).getTime() : null;
  const uptimeSeconds = startMs && Number.isFinite(startMs) ? Math.max(0, Math.floor((nowMs - startMs) / 1000)) : 0;

  const queueStatus = syncQueue?.getStatus ? syncQueue.getStatus() : (syncQueue || {});
  const devicesCount = deviceAuth?.activeDeviceCount ? deviceAuth.activeDeviceCount() : (typeof deviceAuth === 'number' ? deviceAuth : 0);
  const waitersCount = waiterStore?.listActive ? waiterStore.listActive().length : (Array.isArray(waiterStore) ? waiterStore.length : 0);

  return {
    collected_at: currentNow.toISOString(),
    environment: {
      hub_version: String(version || '1.0.0').slice(0, 40),
      started_at: startMs ? new Date(startMs).toISOString() : null,
      uptime_seconds: uptimeSeconds,
      node_version: process.version,
      platform: process.platform,
      arch: process.arch,
      hostname: sanitizeLogLine(os.hostname())
    },
    sync: {
      queued: Math.max(0, Number(queueStatus.queued) || 0),
      quarantined: Math.max(0, Number(queueStatus.quarantined) || 0),
      last_synced_at: queueStatus.last_synced_at ? new Date(queueStatus.last_synced_at).toISOString() : null
    },
    floor: {
      active_devices: Math.max(0, Number(devicesCount) || 0),
      active_waiters: Math.max(0, Number(waitersCount) || 0)
    },
    config_flags: {
      printers_count: Math.max(0, Number(config.printers_count) || 0),
      tables_count: Math.max(0, Number(config.tables_count) || 0),
      kds_enabled: config.kds_enabled !== undefined ? Boolean(config.kds_enabled) : true,
      offline_resilient: true
    },
    recent_logs: sanitizeLogs(recentLogs, 50)
  };
}
