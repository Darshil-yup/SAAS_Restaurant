// Internal signed routes for admin-initiated subscription actions (Phase 5).
//
// Allows admin_api to trigger Razorpay subscription operations through the operator service
// without admin_api ever holding Razorpay keys or calling Razorpay directly (§4.4 & §4.9).
//
// Security:
//   - Shared secret (INTERNAL_ADMIN_SECRET or SIGNUP_OPERATOR_TOKEN).
//   - HMAC-SHA256 signed request with timestamp to prevent replay.
//   - Timing-safe signature comparison.
//   - Actor audit attribution.

import express from 'express';
import crypto from 'node:crypto';

import { planIdFor, validatePlan, canCancel, describeSubscription } from './billing.js';

export function signInternalRequest({ method, path, timestamp, body = {}, secret }) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  const data = `${method.toUpperCase()}:${path}:${timestamp}:${payload}`;
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function verifyInternalSignature({ method, path, timestamp, body = {}, signature, secret, maxDriftMs = 300000, now = Date.now }) {
  if (!secret || typeof secret !== 'string' || secret.length < 8) return { ok: false, code: 'NOT_CONFIGURED', error: 'Internal admin secret is not configured.' };
  if (!signature || typeof signature !== 'string') return { ok: false, code: 'MISSING_SIGNATURE', error: 'Missing X-Admin-Signature header.' };
  if (!timestamp) return { ok: false, code: 'MISSING_TIMESTAMP', error: 'Missing X-Admin-Timestamp header.' };

  const parsedTime = Date.parse(timestamp);
  if (isNaN(parsedTime)) return { ok: false, code: 'INVALID_TIMESTAMP', error: 'Invalid X-Admin-Timestamp header.' };

  const drift = Math.abs(now() - parsedTime);
  if (drift > maxDriftMs) {
    return { ok: false, code: 'TIMESTAMP_OUT_OF_RANGE', error: `Timestamp drift of ${drift}ms exceeds maximum allowed (${maxDriftMs}ms).` };
  }

  const expected = signInternalRequest({ method, path, timestamp, body, secret });
  const a = Buffer.from(signature, 'hex');
  const b = Buffer.from(expected, 'hex');

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, code: 'BAD_SIGNATURE', error: 'Signature verification failed.' };
  }

  return { ok: true };
}

export function internalAdminRoutes({
  cloud,
  razorpay,
  secret,
  env = process.env,
  now = Date.now
} = {}) {
  const router = express.Router();

  // Signature verification middleware
  router.use((req, res, next) => {
    if (!secret || secret.length < 8) {
      return res.status(503).json({ success: false, code: 'NOT_CONFIGURED', error: 'Internal admin interface is not configured.' });
    }

    const signature = req.headers['x-admin-signature'];
    const timestamp = req.headers['x-admin-timestamp'];
    const path = req.originalUrl || req.url;

    const verified = verifyInternalSignature({
      method: req.method,
      path,
      timestamp,
      body: req.body,
      signature,
      secret,
      now
    });

    if (!verified.ok) {
      return res.status(401).json({ success: false, code: verified.code, error: verified.error });
    }

    return next();
  });

  const latestOf = async (restaurantId, res) => {
    if (!cloud) {
      res.status(503).json({ success: false, code: 'NOT_CONFIGURED', error: 'Database is not configured.' });
      return undefined;
    }
    const r = await cloud.from('subscriptions').select('*').eq('restaurant_id', restaurantId).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (r.error) {
      res.status(502).json({ success: false, code: 'DB_ERROR', error: r.error.message });
      return undefined;
    }
    return r.data;
  };

  /**
   * Cancel a tenant's subscription on Razorpay from Admin Console.
   */
  router.post('/:restaurantId/cancel', async (req, res) => {
    const { restaurantId } = req.params;
    const actor = req.headers['x-admin-actor'] || 'admin';
    const reason = req.body?.reason || 'Cancelled by Super Administrator';
    const atCycleEnd = req.body?.atCycleEnd !== false;

    const latest = await latestOf(restaurantId, res);
    if (latest === undefined) return;
    if (!latest) return res.status(404).json({ success: false, code: 'NO_SUBSCRIPTION', error: 'This restaurant has no subscription.' });
    if (!canCancel(latest.status)) {
      return res.status(409).json({ success: false, code: 'NOT_ACTIVE', error: `Subscription status '${latest.status}' cannot be cancelled.` });
    }
    if (latest.cancel_requested_at) {
      return res.json({ success: true, already: true, subscription: describeSubscription(latest) });
    }

    const made = await razorpay.cancelSubscription(latest.razorpay_subscription_id, { atCycleEnd });
    if (!made.ok) {
      return res.status(502).json({ success: false, code: made.code, error: made.error });
    }

    const at = new Date(now()).toISOString();
    await cloud.from('subscriptions').update({ cancel_requested_at: at, updated_at: at }).eq('razorpay_subscription_id', latest.razorpay_subscription_id);

    // Record on subscription_events
    await cloud.from('subscription_events').insert({
      restaurant_id: restaurantId,
      razorpay_subscription_id: latest.razorpay_subscription_id,
      event: 'admin.subscription.cancelled',
      applied_plan_status: latest.status,
      payload: { actor, reason, atCycleEnd, cancelled_at: at }
    });

    res.json({ success: true, subscription: describeSubscription({ ...latest, cancel_requested_at: at }) });
  });

  /**
   * Change plan for a tenant on Razorpay from Admin Console.
   */
  router.post('/:restaurantId/change-plan', async (req, res) => {
    const { restaurantId } = req.params;
    const actor = req.headers['x-admin-actor'] || 'admin';
    const reason = req.body?.reason || 'Plan changed by Super Administrator';
    const checked = validatePlan(req.body);
    if (!checked.ok) return res.status(400).json({ success: false, code: checked.code, error: checked.error });

    const razorpayPlanId = planIdFor(checked.plan, env);
    if (!razorpayPlanId) return res.status(503).json({ success: false, code: 'PLAN_NOT_OFFERED', error: 'That plan cannot be bought yet.' });

    const latest = await latestOf(restaurantId, res);
    if (latest === undefined) return;
    if (!latest) return res.status(404).json({ success: false, code: 'NO_SUBSCRIPTION', error: 'This restaurant has no subscription.' });
    if (latest.status !== 'active') {
      return res.status(409).json({ success: false, code: 'NOT_ACTIVE', error: 'A plan can only be changed when the subscription is active.' });
    }
    if (latest.plan === checked.plan) {
      return res.status(409).json({ success: false, code: 'SAME_PLAN', error: 'The restaurant is already on that plan.' });
    }

    const atCycleEnd = req.body?.atCycleEnd !== false;
    const made = await razorpay.changePlan(latest.razorpay_subscription_id, { planId: razorpayPlanId, atCycleEnd });
    if (!made.ok) {
      return res.status(502).json({ success: false, code: made.code, error: made.error });
    }

    const at = new Date(now()).toISOString();
    await cloud.from('subscriptions').update({ plan_change_to: checked.plan, updated_at: at }).eq('razorpay_subscription_id', latest.razorpay_subscription_id);

    // Record on subscription_events
    await cloud.from('subscription_events').insert({
      restaurant_id: restaurantId,
      razorpay_subscription_id: latest.razorpay_subscription_id,
      event: 'admin.subscription.plan_changed',
      applied_plan_status: latest.status,
      payload: { actor, reason, new_plan: checked.plan, atCycleEnd, scheduled_at: at }
    });

    res.json({ success: true, subscription: describeSubscription({ ...latest, plan_change_to: checked.plan }) });
  });

  /**
   * Sync/fetch latest state directly from Razorpay.
   */
  router.post('/:restaurantId/sync', async (req, res) => {
    const { restaurantId } = req.params;
    const latest = await latestOf(restaurantId, res);
    if (latest === undefined) return;
    if (!latest) return res.status(404).json({ success: false, code: 'NO_SUBSCRIPTION', error: 'This restaurant has no subscription.' });

    const fetched = await razorpay.fetchSubscription(latest.razorpay_subscription_id);
    if (!fetched.ok) {
      return res.status(502).json({ success: false, code: fetched.code, error: fetched.error });
    }

    const rzp = fetched.data;
    const at = new Date(now()).toISOString();
    const updates = {
      status: rzp.status || latest.status,
      current_start: rzp.current_start ? new Date(rzp.current_start * 1000).toISOString() : latest.current_start,
      current_end: rzp.current_end ? new Date(rzp.current_end * 1000).toISOString() : latest.current_end,
      updated_at: at
    };

    await cloud.from('subscriptions').update(updates).eq('razorpay_subscription_id', latest.razorpay_subscription_id);

    res.json({ success: true, subscription: describeSubscription({ ...latest, ...updates }) });
  });

  return router;
}
