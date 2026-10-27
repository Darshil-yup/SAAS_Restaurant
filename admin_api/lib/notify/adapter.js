import crypto from 'node:crypto';

// Notification adapters for Super Admin Alerts (Phase 2, P2-3 per §8 of docs/SUPER_ADMIN_BUILD_SHEET.md)
//
// Invariant check: Alerts NEVER carry secrets, passwords, tokens, bills or guest data.
// Format: restaurant name, rule, since-when, plain description, and signed one-tap acknowledge link.

/**
 * Generate a cryptographically secure signed ack token.
 */
export function generateAckToken(alertId, secret = 'ack-default-key') {
  return crypto.createHmac('sha256', secret).update(String(alertId)).digest('hex');
}

/**
 * Verify an ack token against the alert id.
 */
export function verifyAckToken(alertId, token, secret = 'ack-default-key') {
  if (!alertId || !token) return false;
  const expected = generateAckToken(alertId, secret);
  try {
    return crypto.timingSafeEqual(Buffer.from(token, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Format alert text for human push dispatch, adhering strictly to default-deny privacy.
 */
export function formatAlertMessage(alert, ackUrl) {
  const sev = alert.severity === 'P1' ? '🚨 P1 CRITICAL' : '⚠️ P2 WARNING';
  const restName = alert.restaurant_name || 'Fleet Global';
  const opened = alert.opened_at ? new Date(alert.opened_at).toUTCString() : 'Just now';

  const lines = [
    `${sev}: ${alert.title}`,
    `Restaurant: ${restName}`,
    `Rule: ${alert.rule}`,
    `Since: ${opened}`,
    ``,
    alert.message || '',
    ``,
    `Acknowledge Alert:`,
    ackUrl
  ];

  return lines.join('\n');
}

/**
 * ntfy.sh notification adapter (free, open source, no vendor registration).
 */
export async function sendNtfyAlert({ alert, ackUrl, topicUrl, fetchImpl = fetch }) {
  if (!topicUrl) throw new Error('ntfy topicUrl is required.');

  const body = formatAlertMessage(alert, ackUrl);
  const priority = alert.severity === 'P1' ? '5' : '3';
  const title = `[${alert.severity}] ${alert.title} - ${alert.restaurant_name || 'Kullina Fleet'}`;

  const res = await fetchImpl(topicUrl, {
    method: 'POST',
    headers: {
      'Title': title,
      'Priority': priority,
      'Tags': alert.severity === 'P1' ? 'warning,rotating_light' : 'warning',
      'Actions': `view, Acknowledge, ${ackUrl}`
    },
    body
  });

  if (!res.ok) {
    throw new Error(`ntfy dispatch failed: ${res.status} ${res.statusText}`);
  }

  return { success: true, channel: 'ntfy' };
}

/**
 * Telegram bot notification adapter.
 */
export async function sendTelegramAlert({ alert, ackUrl, botToken, chatId, fetchImpl = fetch }) {
  if (!botToken || !chatId) throw new Error('Telegram botToken and chatId are required.');

  const text = formatAlertMessage(alert, ackUrl);
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;

  const payload = {
    chat_id: chatId,
    text,
    reply_markup: {
      inline_keyboard: [
        [
          { text: '✅ Acknowledge', url: ackUrl }
        ]
      ]
    }
  };

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    throw new Error(`Telegram dispatch failed: ${res.status} ${res.statusText}`);
  }

  return { success: true, channel: 'telegram' };
}

/**
 * Emits an external uptime heartbeat to a monitor service (e.g. Healthchecks.io, Better Uptime)
 * to satisfy §8 P2-5 watcher-of-the-watcher heartbeat requirement.
 */
export async function pingExternalMonitor(monitorUrl, { fetchImpl = fetch } = {}) {
  if (!monitorUrl) return { skipped: true };
  try {
    const res = await fetchImpl(monitorUrl, { method: 'GET' });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    console.warn('External uptime monitor ping failed:', err.message);
    return { ok: false, error: err.message };
  }
}

