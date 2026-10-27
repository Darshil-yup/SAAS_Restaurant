import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Bell, CheckCircle2, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, Field, NativeSelect, Notice, TextInput } from '@/admin/ui';
import { Chip, Section } from '@/ops/parts';
import { relative } from '@/ops/lib/format';
import { asOf, when } from '../lib/format';

const ENDED = 'Your session ended. Sign in again.';

export function AlertsInbox({ api, clock = () => Date.now(), timeZone, onSelectRestaurant, onLeave }) {
  const [alerts, setAlerts] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [readAt, setReadAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState(null);

  // Dialog action state
  const [dialog, setDialog] = useState(null); // { type: 'ack' | 'resolve', alert: {...} }
  const [noteOrReason, setNoteOrReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setProblem(null);
    try {
      const filters = {};
      if (statusFilter !== 'all') filters.status = statusFilter;
      if (severityFilter !== 'all') filters.severity = severityFilter;
      const res = await api.alerts(filters);
      if (!live.current) return;
      setAlerts(res.alerts || []);
      setReadAt(res.generated_at);
    } catch (err) {
      if (!live.current) return;
      if (err?.kind === 'denied') onLeave?.(ENDED);
      else setProblem(err);
    } finally {
      if (live.current) setLoading(false);
    }
  }, [api, statusFilter, severityFilter, onLeave]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    let p1Open = 0;
    let p2Open = 0;
    let acked = 0;
    let resolved = 0;
    for (const a of alerts) {
      if (a.status === 'open' && a.severity === 'P1') p1Open++;
      else if (a.status === 'open' && a.severity === 'P2') p2Open++;
      else if (a.status === 'acked') acked++;
      else if (a.status === 'resolved') resolved++;
    }
    return { p1Open, p2Open, acked, resolved };
  }, [alerts]);

  const openAckDialog = alert => {
    setDialog({ type: 'ack', alert });
    setNoteOrReason('');
  };

  const openResolveDialog = alert => {
    setDialog({ type: 'resolve', alert });
    setNoteOrReason('');
  };

  const handleConfirmAction = async () => {
    if (!dialog) return;
    setSubmitting(true);
    try {
      if (dialog.type === 'ack') {
        await api.ackAlert(dialog.alert.id, { note: noteOrReason });
      } else {
        await api.resolveAlert(dialog.alert.id, { reason: noteOrReason || 'Resolved manually' });
      }
      setDialog(null);
      await load();
    } catch (err) {
      if (err?.kind === 'denied') onLeave?.(ENDED);
      else setProblem(err);
    } finally {
      setSubmitting(false);
    }
  };

  const now = clock();

  return (
    <div className="flex flex-col gap-4">
      {/* Top metrics summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="flex flex-col rounded-xl border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">P1 Urgent (Open)</span>
          <span className="mt-1 text-2xl font-bold" style={{ color: counts.p1Open > 0 ? 'var(--color-rust)' : undefined }}>
            {counts.p1Open}
          </span>
        </div>
        <div className="flex flex-col rounded-xl border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">P2 Warnings (Open)</span>
          <span className="mt-1 text-2xl font-bold" style={{ color: counts.p2Open > 0 ? 'var(--color-amber-dark)' : undefined }}>
            {counts.p2Open}
          </span>
        </div>
        <div className="flex flex-col rounded-xl border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">Acknowledged</span>
          <span className="mt-1 text-2xl font-bold text-foreground">{counts.acked}</span>
        </div>
        <div className="flex flex-col rounded-xl border border-border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">Resolved</span>
          <span className="mt-1 text-2xl font-bold text-muted-foreground">{counts.resolved}</span>
        </div>
      </div>

      {/* Filter and control bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Field label="Status" htmlFor="status-filter" className="flex items-center gap-2 mb-0">
            <NativeSelect
              id="status-filter"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="h-9 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="open">Open only</option>
              <option value="acked">Acknowledged</option>
              <option value="resolved">Resolved</option>
            </NativeSelect>
          </Field>

          <Field label="Severity" htmlFor="severity-filter" className="flex items-center gap-2 mb-0">
            <NativeSelect
              id="severity-filter"
              value={severityFilter}
              onChange={e => setSeverityFilter(e.target.value)}
              className="h-9 text-xs"
            >
              <option value="all">All severities</option>
              <option value="P1">P1 (Urgent)</option>
              <option value="P2">P2 (Warning)</option>
            </NativeSelect>
          </Field>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            {readAt ? asOf(readAt, timeZone, now) : 'Reading…'}
          </span>
          <Button variant="outline" size="sm" className="h-9 gap-1" onClick={load} disabled={loading}>
            <RefreshCw className={loading ? 'size-3.5 animate-spin' : 'size-3.5'} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {problem && (
        <Notice tone="error" action={<Button variant="outline" size="sm" onClick={load}>Try again</Button>}>
          {problem.message}
        </Notice>
      )}

      {/* Alerts list */}
      {loading && alerts.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Reading alerts…
        </p>
      ) : alerts.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8">
          <EmptyState icon={Bell} title="No alerts found">
            There are no alerts matching your filter criteria. The fleet is operating within parameters.
          </EmptyState>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {alerts.map(alert => {
            const isP1 = alert.severity === 'P1';
            const isResolved = alert.status === 'resolved';
            const isAcked = alert.status === 'acked';

            return (
              <div
                key={alert.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-border/80"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={isP1 ? 'bad' : 'warning'}>{alert.severity}</Chip>
                    <Chip tone={isResolved ? 'good' : isAcked ? 'warning' : 'bad'}>
                      {alert.status.toUpperCase()}
                    </Chip>
                    <code className="text-xs font-mono text-muted-foreground">{alert.rule}</code>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Opened {relative(alert.opened_at, now)} ({when(alert.opened_at, timeZone)})
                  </span>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectRestaurant?.(alert.restaurant_id, alert.restaurant_name)}
                      className="text-base font-semibold text-foreground hover:underline inline-flex items-center gap-1 text-left"
                    >
                      {alert.restaurant_name || 'Global / Unknown Restaurant'}
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </div>
                  <p className="text-sm font-medium text-foreground">{alert.title}</p>
                  <p className="text-sm text-muted-foreground">{alert.message}</p>
                </div>

                {isAcked && (
                  <div className="rounded-md bg-secondary/50 px-3 py-2 text-xs text-muted-foreground flex flex-col gap-0.5">
                    <span className="font-medium text-foreground">Acknowledged by {alert.acked_by_email || 'System'}</span>
                    {alert.ack_note && <span>Note: "{alert.ack_note}"</span>}
                    {alert.acked_at && <span>At: {when(alert.acked_at, timeZone)} ({relative(alert.acked_at, now)})</span>}
                  </div>
                )}

                {isResolved && (
                  <div className="rounded-md bg-secondary/50 px-3 py-2 text-xs text-muted-foreground flex flex-col gap-0.5">
                    <span className="font-medium text-foreground">Resolved by {alert.resolved_by_email || 'System'}</span>
                    {alert.resolve_reason && <span>Reason: "{alert.resolve_reason}"</span>}
                    {alert.resolved_at && <span>At: {when(alert.resolved_at, timeZone)} ({relative(alert.resolved_at, now)})</span>}
                  </div>
                )}

                {alert.details && Object.keys(alert.details).length > 0 && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                      Technical details
                    </summary>
                    <pre className="mt-1.5 max-w-full overflow-x-auto rounded bg-secondary p-2 font-mono text-xs">
                      {JSON.stringify(alert.details, null, 2)}
                    </pre>
                  </details>
                )}

                {!isResolved && (
                  <div className="flex items-center gap-2 pt-1 border-t border-border">
                    {alert.status === 'open' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => openAckDialog(alert)}
                      >
                        Acknowledge
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => openResolveDialog(alert)}
                    >
                      Resolve
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Dialog for Acknowledge / Resolve */}
      {dialog && (
        <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open && !submitting) setDialog(null); }}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{dialog.type === 'ack' ? 'Acknowledge Alert' : 'Resolve Alert'}</DialogTitle>
              <DialogDescription>
                {dialog.type === 'ack'
                  ? `Mark ${dialog.alert.severity} alert for "${dialog.alert.restaurant_name}" as acknowledged? This signals the team is investigating.`
                  : `Mark ${dialog.alert.severity} alert for "${dialog.alert.restaurant_name}" as resolved?`}
              </DialogDescription>
            </DialogHeader>
            <div className="py-2">
              <Field label={dialog.type === 'ack' ? 'Investigator Note (optional)' : 'Resolution Reason'} htmlFor="action-input">
                <TextInput
                  id="action-input"
                  value={noteOrReason}
                  onChange={e => setNoteOrReason(e.target.value)}
                  placeholder={dialog.type === 'ack' ? 'e.g. Checking hub local server status' : 'e.g. Hub reconnected, queue drained'}
                  autoFocus
                />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="outline" className="h-10" onClick={() => setDialog(null)} disabled={submitting}>
                Cancel
              </Button>
              <Button className="h-10" onClick={handleConfirmAction} disabled={submitting}>
                {submitting && <Loader2 className="size-4 animate-spin mr-1.5" aria-hidden="true" />}
                {dialog.type === 'ack' ? 'Acknowledge' : 'Resolve'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
