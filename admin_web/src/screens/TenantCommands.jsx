import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  HardDrive,
  Info,
  Loader2,
  RefreshCw,
  Send,
  Terminal,
  XCircle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Field, NativeSelect, Notice } from '@/admin/ui';
import { relative } from '@/ops/lib/format';

/**
 * TenantCommands (Phase 4, P4-4):
 * Command Center UI for dispatching allowlisted hub commands and viewing their delivery/ack lifecycle.
 *
 * Invariants enforced:
 * - I1: Zero commands touch bills, invoices, guests, or orders.
 * - I4: Every command requires a reason of at least 10 characters and writes an event to the spine.
 * - I6: Commands are requests: requested -> delivered -> acked/failed/expired.
 * - Honest banner: clearly warns if hub has been silent, explaining command cannot be delivered yet.
 * - I9: Diagnostics viewer shows runtime metrics and sanitized logs only (zero diner PII or secrets).
 */
export function TenantCommands({ api, restaurantId, hubLastSeen, clock, timeZone, onCommandSent }) {
  const [commands, setCommands] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Dialog State: null | 'resync' | 'diagnostics' | 'view_diagnostics'
  const [activeDialog, setActiveDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState(null);
  const [successBanner, setSuccessBanner] = useState(null);

  // Form Fields
  const [reason, setReason] = useState('');
  const [viewingDiagnostics, setViewingDiagnostics] = useState(null);

  const now = clock ? clock() : Date.now();

  const loadCommands = useCallback(async () => {
    if (!api?.listCommands || !restaurantId) return;
    setLoading(true);
    try {
      const res = await api.listCommands(restaurantId, { limit: 50 });
      setCommands(res?.commands || []);
      setError(null);
    } catch (err) {
      setError(err.message || 'Failed to load command history.');
    } finally {
      setLoading(false);
    }
  }, [api, restaurantId]);

  useEffect(() => {
    loadCommands();
  }, [loadCommands]);

  const closeDialog = () => {
    setActiveDialog(null);
    setReason('');
    setDialogError(null);
    setViewingDiagnostics(null);
  };

  const handleCommandSuccess = (res, message) => {
    closeDialog();
    const eventId = res?.event_id ? ` (Event #${res.event_id})` : '';
    setSuccessBanner(`${message}${eventId}. Queued for hub's next heartbeat.`);
    if (onCommandSent) onCommandSent();
    loadCommands();
  };

  const submitCommand = async (commandName, payload = {}) => {
    if (reason.trim().length < 10) {
      setDialogError('A reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const res = await api.sendCommand(restaurantId, {
        command: commandName,
        payload,
        reason: reason.trim()
      });
      handleCommandSuccess(res, `Command "${commandName}" dispatched`);
    } catch (err) {
      setDialogError(err.message || 'Failed to send command.');
    } finally {
      setBusy(false);
    }
  };

  // Determine if hub is silent (more than 15 minutes since last heartbeat)
  const isSilent = Boolean(
    !hubLastSeen ||
    (typeof hubLastSeen === 'string' && (now - Date.parse(hubLastSeen)) > 15 * 60 * 1000)
  );

  const statusBadge = status => {
    switch (status) {
      case 'requested':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <Clock size={12} aria-hidden="true" /> Requested
          </span>
        );
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300">
            <Activity size={12} aria-hidden="true" /> Delivered
          </span>
        );
      case 'acked':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 size={12} aria-hidden="true" /> Acknowledged
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">
            <XCircle size={12} aria-hidden="true" /> Failed
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            <Clock size={12} aria-hidden="true" /> Expired
          </span>
        );
      default:
        return <span className="text-xs text-muted-foreground">{status}</span>;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Honest Hub Status Banner (§9, P4-4) */}
      {isSilent && (
        <Notice tone="warning" title="Hub Disconnected or Silent">
          Hub has been silent since {hubLastSeen ? relative(hubLastSeen, now) : 'an unknown time'}.
          Because the cloud cannot directly connect to hubs (Invariant I6), any commands requested now
          will remain queued and cannot be delivered until the hub reconnects and polls its heartbeat.
        </Notice>
      )}

      {/* Success Banner */}
      {successBanner && (
        <Notice tone="success" title="Command Dispatched">
          {successBanner}
        </Notice>
      )}

      {/* Error Banner */}
      {error && (
        <Notice tone="error" title="Failed to read commands">
          {error}
        </Notice>
      )}

      {/* Action Bar */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="typography-heading-sm font-semibold">Hub Command Center</h3>
            <p className="text-xs text-muted-foreground">
              Asynchronous commands delivered via hub heartbeat. Strict default-deny allowlist (Invariant I1).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadCommands}
              disabled={loading}
              className="flex items-center gap-1.5"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('resync')}
            className="flex items-center gap-1.5"
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Force Re-sync</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('diagnostics')}
            className="flex items-center gap-1.5"
          >
            <Cpu size={14} aria-hidden="true" />
            <span>Request Diagnostics</span>
          </Button>
        </div>
      </section>

      {/* Command History Table */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <h4 className="text-sm font-semibold">Dispatched Commands ({commands.length})</h4>

        {loading && commands.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading commands…
          </p>
        ) : commands.length === 0 ? (
          <p className="text-xs text-muted-foreground">No hub commands have been requested for this restaurant.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Command</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Requested</th>
                  <th className="py-2 pr-3 font-medium">Delivered</th>
                  <th className="py-2 pr-3 font-medium">Acked</th>
                  <th className="py-2 pr-3 font-medium">Reason &amp; Actor</th>
                  <th className="py-2 pl-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {commands.map(cmd => {
                  const hasDiagnostics = cmd.status === 'acked' && cmd.result?.diagnostics;
                  return (
                    <tr key={cmd.id} className="hover:bg-muted/50">
                      <td className="py-2.5 pr-3 font-mono font-medium">{cmd.command}</td>
                      <td className="py-2.5 pr-3">{statusBadge(cmd.status)}</td>
                      <td className="py-2.5 pr-3 text-muted-foreground" title={cmd.requested_at}>
                        {relative(cmd.requested_at, now)}
                      </td>
                      <td className="py-2.5 pr-3 text-muted-foreground" title={cmd.delivered_at || ''}>
                        {cmd.delivered_at ? relative(cmd.delivered_at, now) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-muted-foreground" title={cmd.acked_at || ''}>
                        {cmd.acked_at ? relative(cmd.acked_at, now) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 max-w-xs">
                        <div className="truncate text-foreground" title={cmd.reason}>
                          {cmd.reason}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{cmd.requested_by_email}</div>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {hasDiagnostics ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              setViewingDiagnostics(cmd.result.diagnostics);
                              setActiveDialog('view_diagnostics');
                            }}
                          >
                            <Terminal size={12} className="mr-1" aria-hidden="true" />
                            View Bundle
                          </Button>
                        ) : cmd.status === 'failed' && cmd.result?.message ? (
                          <span className="text-[11px] text-destructive truncate block max-w-xs" title={cmd.result.message}>
                            {cmd.result.message}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Dialog: Force Re-sync */}
      <Dialog open={activeDialog === 'resync'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={e => { e.preventDefault(); submitCommand('force_resync'); }} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Force Hub Re-sync</DialogTitle>
              <DialogDescription>
                Effect: orders the hub to immediately flush any pending offline invoices, table events, and sync queue
                items to the cloud. Offline billing and active orders are never blocked (Invariant I7).
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field
              label="Audit Reason (min 10 characters)"
              htmlFor="resync-reason"
              hint={`Invariant I4: Mandatory audit reason. (${reason.trim().length}/10 chars)`}
            >
              <textarea
                id="resync-reason"
                required
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Reconciliation discrepancy noted between reception cash and cloud reports"
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || reason.trim().length < 10}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Confirm Force Re-sync
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Request Diagnostics */}
      <Dialog open={activeDialog === 'diagnostics'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={e => { e.preventDefault(); submitCommand('request_diagnostics'); }} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Request Diagnostics Bundle</DialogTitle>
              <DialogDescription>
                Effect: orders the hub to bundle system metrics, sync backlog depths, hardware device statuses, and
                sanitized recent logs. Redacted at source (Invariant I9): no guest data, PINs, or bill details.
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field
              label="Audit Reason (min 10 characters)"
              htmlFor="diag-reason"
              hint={`Invariant I4: Mandatory audit reason. (${reason.trim().length}/10 chars)`}
            >
              <textarea
                id="diag-reason"
                required
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Troubleshooting reported tablet connection latency during lunch rush"
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || reason.trim().length < 10}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Request Diagnostics
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: View Diagnostics Bundle */}
      <Dialog open={activeDialog === 'view_diagnostics'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Terminal size={18} className="text-primary" /> Hub Diagnostics Bundle
            </DialogTitle>
            <DialogDescription>
              Captured {viewingDiagnostics?.collected_at ? relative(viewingDiagnostics.collected_at, now) : ''}.
              Redacted for operator privacy (Invariant I9).
            </DialogDescription>
          </DialogHeader>

          {viewingDiagnostics && (
            <div className="flex flex-col gap-4 text-xs">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-md border border-border bg-muted/40 p-2.5">
                  <div className="text-[11px] text-muted-foreground">Hub Version</div>
                  <div className="font-semibold text-sm">{viewingDiagnostics.environment?.hub_version}</div>
                  <div className="text-[10px] text-muted-foreground">{viewingDiagnostics.environment?.platform}</div>
                </div>
                <div className="rounded-md border border-border bg-muted/40 p-2.5">
                  <div className="text-[11px] text-muted-foreground">Uptime</div>
                  <div className="font-semibold text-sm">
                    {Math.round((viewingDiagnostics.environment?.uptime_seconds || 0) / 60)} min
                  </div>
                  <div className="text-[10px] text-muted-foreground">Node {viewingDiagnostics.environment?.node_version}</div>
                </div>
                <div className="rounded-md border border-border bg-muted/40 p-2.5">
                  <div className="text-[11px] text-muted-foreground">Sync Backlog</div>
                  <div className="font-semibold text-sm">
                    {viewingDiagnostics.sync?.queued || 0} queued
                  </div>
                  <div className="text-[10px] text-muted-foreground">{viewingDiagnostics.sync?.quarantined || 0} quarantined</div>
                </div>
                <div className="rounded-md border border-border bg-muted/40 p-2.5">
                  <div className="text-[11px] text-muted-foreground">Active Devices</div>
                  <div className="font-semibold text-sm">{viewingDiagnostics.floor?.active_devices || 0} handsets</div>
                  <div className="text-[10px] text-muted-foreground">{viewingDiagnostics.floor?.active_waiters || 0} waiters</div>
                </div>
              </div>

              {/* Recent Sanitized Logs */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Recent Redacted Log Tail ({viewingDiagnostics.recent_logs?.length || 0} lines)</span>
                  <span className="text-[10px] text-muted-foreground">Credentials and PII redacted</span>
                </div>
                <div className="rounded-md border border-border bg-zinc-950 p-3 font-mono text-[11px] text-zinc-100 max-h-60 overflow-y-auto leading-relaxed">
                  {viewingDiagnostics.recent_logs?.length ? (
                    viewingDiagnostics.recent_logs.map((log, idx) => (
                      <div key={idx} className="whitespace-pre-wrap">
                        {typeof log === 'string' ? log : `[${log.time?.slice(11, 19)}] ${log.level?.toUpperCase()}: ${log.msg}`}
                      </div>
                    ))
                  ) : (
                    <span className="text-zinc-500">No recent log entries in bundle.</span>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeDialog}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
