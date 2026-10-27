import React, { useCallback, useEffect, useRef, useState } from 'react';
import { History, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, Notice } from '@/admin/ui';
import { Chip, Section } from '@/ops/parts';
import { relative } from '@/ops/lib/format';
import { asOf, plainRequestId, when } from '../lib/format';

const ENDED = 'Your session ended. Sign in again.';

function eventTone(type) {
  if (type === 'alert_opened' || type === 'hub_orders_shelved') return 'bad';
  if (type === 'alert_acked') return 'warning';
  if (type === 'alert_resolved' || type === 'hub_orders_freed') return 'good';
  if (type.startsWith('subscription_')) return 'info';
  if (type.startsWith('admin_')) return 'good';
  return 'muted';
}

function eventLabel(type) {
  const map = {
    alert_opened: 'Alert Opened',
    alert_acked: 'Alert Acknowledged',
    alert_resolved: 'Alert Resolved',
    hub_first_seen: 'Hub Registered',
    hub_new_version: 'Hub Version Upgraded',
    hub_restart: 'Hub Restarted',
    hub_orders_shelved: 'Orders Shelved',
    hub_orders_freed: 'Orders Cleared',
    subscription_created: 'Subscription Created',
    subscription_charged: 'Payment Charged',
    subscription_authenticated: 'Card Authenticated',
    subscription_activated: 'Subscription Activated',
    subscription_pending: 'Payment Pending',
    subscription_halted: 'Subscription Halted',
    subscription_cancelled: 'Subscription Cancelled',
    subscription_paused: 'Subscription Paused',
    subscription_resumed: 'Subscription Resumed',
    admin_signin: 'Admin Sign-in'
  };
  return map[type] || type.replace(/_/g, ' ');
}

function eventSummary(event) {
  const p = event.payload || {};
  if (event.type === 'alert_opened') {
    return `${p.title || p.rule || 'Alert'}: ${p.message || ''}`;
  }
  if (event.type === 'alert_acked') {
    return p.note ? `Note: "${p.note}"` : 'Acknowledged';
  }
  if (event.type === 'alert_resolved') {
    return p.reason ? `Reason: "${p.reason}"` : 'Resolved';
  }
  if (event.type.startsWith('subscription_')) {
    const parts = [];
    if (p.plan) parts.push(`Plan: ${p.plan}`);
    if (p.status) parts.push(`Status: ${p.status}`);
    if (p.amount) parts.push(`₹${p.amount / 100}`);
    return parts.join(' · ') || 'Subscription updated';
  }
  if (event.type === 'hub_new_version') {
    return `Upgraded to v${p.version || 'unknown'}`;
  }
  if (event.type === 'hub_orders_shelved') {
    return `${p.count ?? 'Some'} orders shelved`;
  }
  if (event.type === 'hub_orders_freed') {
    return `Shelved orders freed (${p.count ?? 0} resolved)`;
  }
  return p.message || p.reason || p.title || 'Event recorded on spine';
}

export function TenantTimeline({ restaurantId, api, clock = () => Date.now(), timeZone, onLeave }) {
  const [timeline, setTimeline] = useState([]);
  const [nextBeforeSeq, setNextBeforeSeq] = useState(null);
  const [readAt, setReadAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [problem, setProblem] = useState(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setProblem(null);
    try {
      const res = await api.timeline(restaurantId, { limit: 25 });
      if (!live.current) return;
      setTimeline(res.timeline || []);
      setNextBeforeSeq(res.next_before_seq || null);
      setReadAt(res.generated_at);
    } catch (err) {
      if (!live.current) return;
      if (err?.kind === 'denied') onLeave?.(ENDED);
      else setProblem(err);
    } finally {
      if (live.current) setLoading(false);
    }
  }, [api, restaurantId, onLeave]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async () => {
    if (!nextBeforeSeq || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.timeline(restaurantId, { limit: 25, beforeSeq: nextBeforeSeq });
      if (!live.current) return;
      setTimeline(prev => [...prev, ...(res.timeline || [])]);
      setNextBeforeSeq(res.next_before_seq || null);
    } catch (err) {
      if (!live.current) return;
      if (err?.kind === 'denied') onLeave?.(ENDED);
      else setProblem(err);
    } finally {
      if (live.current) setLoadingMore(false);
    }
  };

  const now = clock();

  return (
    <Section id="ops-unified-timeline" title="Unified Timeline (Spine)" level={3}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-xs text-muted-foreground">
          {readAt ? asOf(readAt, timeZone, now) : 'Loading…'} · {timeline.length} events loaded
        </p>
        <Button variant="outline" size="sm" className="h-8 gap-1" onClick={load} disabled={loading}>
          <RefreshCw className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {problem && (
        <Notice tone="error" action={<Button variant="outline" size="sm" onClick={load}>Try again</Button>}>
          {problem.message}
        </Notice>
      )}

      {loading && timeline.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground py-4">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading spine events…
        </p>
      ) : timeline.length === 0 ? (
        <EmptyState icon={History} title="No spine events">
          No events have been recorded on the append-only spine for this restaurant yet.
        </EmptyState>
      ) : (
        <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
          {timeline.map(event => {
            const tone = eventTone(event.type);
            const label = eventLabel(event.type);
            const summary = eventSummary(event);
            const actor = event.actor_email
              ? `${event.actor_email} (${event.actor_type})`
              : (event.actor_type || 'system');

            return (
              <div key={event.seq || event.occurred_at} className="flex flex-col gap-1.5 p-3 sm:p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Chip tone={tone}>{label}</Chip>
                    <span className="text-xs font-mono text-muted-foreground">#{event.seq}</span>
                    <span className="text-xs text-muted-foreground capitalize">via {event.source}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {relative(event.occurred_at, now)} ({when(event.occurred_at, timeZone)})
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <p className="font-medium text-foreground">{summary}</p>
                  <p className="text-xs text-muted-foreground">
                    Actor: <span className="font-medium">{actor}</span>
                    {event.request_id && (
                      <span className="ml-2">Req: <code className="text-xs font-mono">{plainRequestId(event.request_id)}</code></span>
                    )}
                    {event.row_hash && (
                      <span className="ml-2 font-mono text-[10px] text-muted-foreground/70" title={event.row_hash}>
                        hash:{event.row_hash.slice(0, 8)}…
                      </span>
                    )}
                  </p>
                </div>

                {event.payload && Object.keys(event.payload).length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                      Inspect payload
                    </summary>
                    <pre className="mt-1 max-w-full overflow-x-auto rounded bg-secondary p-2 font-mono text-xs">
                      {JSON.stringify(event.payload, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            );
          })}

          {nextBeforeSeq && (
            <div className="p-3 text-center">
              <Button variant="ghost" size="sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore && <Loader2 className="size-3.5 animate-spin mr-1.5" aria-hidden="true" />}
                Load older events
              </Button>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
