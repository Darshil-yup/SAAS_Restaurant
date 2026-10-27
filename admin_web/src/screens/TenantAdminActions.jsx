import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  FileText,
  Gift,
  Loader2,
  Pin,
  Plus,
  Undo2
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
import { Label } from '@/components/ui/label';
import { Field, NativeSelect, Notice } from '@/admin/ui';
import { relative } from '@/ops/lib/format';

/**
 * TenantAdminActions (Phase 3, P3-1 / P3-3):
 * Provides safe cloud writes adhering to the Write-Dialog Contract (§7 of SUPER_ADMIN_BUILD_SHEET.md):
 * - Plain statement of when and how it takes effect ("applied at hub's next plan pull (≤15 min); hub never blocks orders/billing").
 * - Reason field required (minimum 10 chars for Invariant I4).
 * - Destructive actions (suspend, revoke) require typing the exact restaurant name.
 * - On success, displays spine event attribution.
 * - Displays immutable support notes list with pinning.
 */
export function TenantAdminActions({ api, restaurantId, restaurantName, clock, onUpdated }) {
  const [notes, setNotes] = useState([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [detail, setDetail] = useState(null);

  // Dialog State: null | 'trial' | 'status' | 'comp' | 'revoke' | 'note'
  const [activeDialog, setActiveDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState(null);
  const [successBanner, setSuccessBanner] = useState(null);

  // Form Fields
  const [trialDays, setTrialDays] = useState(14);
  const [planStatus, setPlanStatus] = useState('suspended');
  const [compPlan, setCompPlan] = useState('pro');
  const [compExpiresAt, setCompExpiresAt] = useState(() => {
    const d = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [noteBody, setNoteBody] = useState('');
  const [notePinned, setNotePinned] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmName, setConfirmName] = useState('');

  const now = clock ? clock() : Date.now();

  const loadData = useCallback(async () => {
    if (!restaurantId || !api) return;
    setNotesLoading(true);
    try {
      const [notesRes, detailRes] = await Promise.allSettled([
        api.tenantNotes(restaurantId),
        api.tenantDetail(restaurantId)
      ]);
      if (notesRes.status === 'fulfilled' && notesRes.value?.notes) {
        setNotes(notesRes.value.notes);
      }
      if (detailRes.status === 'fulfilled' && detailRes.value?.tenant) {
        setDetail(detailRes.value.tenant);
      }
    } catch {
      // Non-blocking
    } finally {
      setNotesLoading(false);
    }
  }, [api, restaurantId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const closeDialog = () => {
    setActiveDialog(null);
    setReason('');
    setConfirmName('');
    setNoteBody('');
    setNotePinned(false);
    setDialogError(null);
    setBusy(false);
  };

  const handleActionSuccess = (res, message) => {
    closeDialog();
    const eventId = res?.event_id ? ` (Event #${res.event_id})` : '';
    setSuccessBanner(`${message}${eventId}. Changes will sync to the hub within 15 minutes.`);
    loadData();
    onUpdated?.();
  };

  const submitExtendTrial = async e => {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setDialogError('A reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const res = await api.extendTrial(restaurantId, { days: Number(trialDays), reason: reason.trim() });
      handleActionSuccess(res, `Trial extended by ${trialDays} days`);
    } catch (err) {
      setDialogError(err.message || 'Failed to extend trial.');
    } finally {
      setBusy(false);
    }
  };

  const submitPlanStatus = async e => {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setDialogError('A reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    if (planStatus === 'suspended' && confirmName.trim() !== restaurantName.trim()) {
      setDialogError(`Type "${restaurantName}" to confirm suspension.`);
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const res = await api.setPlanStatus(restaurantId, { status: planStatus, reason: reason.trim() });
      handleActionSuccess(res, `Plan status updated to ${planStatus}`);
    } catch (err) {
      setDialogError(err.message || 'Failed to update plan status.');
    } finally {
      setBusy(false);
    }
  };

  const submitGrantCompPlan = async e => {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setDialogError('A reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    const isoExpiry = new Date(compExpiresAt).toISOString();
    if (new Date(isoExpiry).getTime() <= now) {
      setDialogError('Expiry date must be in the future.');
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const res = await api.grantCompPlan(restaurantId, {
        plan: compPlan,
        expires_at: isoExpiry,
        reason: reason.trim()
      });
      handleActionSuccess(res, `Granted complimentary ${compPlan} plan override`);
    } catch (err) {
      setDialogError(err.message || 'Failed to grant complimentary plan.');
    } finally {
      setBusy(false);
    }
  };

  const submitRevokeCompPlan = async e => {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setDialogError('A reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    if (confirmName.trim() !== restaurantName.trim()) {
      setDialogError(`Type "${restaurantName}" to confirm revocation.`);
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const res = await api.revokeCompPlan(restaurantId, { reason: reason.trim() });
      handleActionSuccess(res, 'Complimentary plan override revoked. Reverted to Starter');
    } catch (err) {
      setDialogError(err.message || 'Failed to revoke complimentary plan.');
    } finally {
      setBusy(false);
    }
  };

  const submitAddNote = async e => {
    e.preventDefault();
    if (!noteBody.trim()) {
      setDialogError('Note body cannot be empty.');
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const res = await api.addNote(restaurantId, { body: noteBody.trim(), pinned: notePinned });
      handleActionSuccess(res, 'Support note added to immutable record');
    } catch (err) {
      setDialogError(err.message || 'Failed to add support note.');
    } finally {
      setBusy(false);
    }
  };

  const hasActiveComp = Boolean(detail?.active_override_id);

  return (
    <div className="flex flex-col gap-4">
      {successBanner && (
        <Notice tone="success" title="Action Completed">
          {successBanner}
        </Notice>
      )}

      {/* Admin Actions Bar */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="typography-heading-sm font-semibold">Founder Actions &amp; Controls</h3>
            <p className="text-xs text-muted-foreground">
              Every action carries a mandatory audit reason and records an immutable event to the spine.
            </p>
          </div>
          {hasActiveComp && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
              <Gift size={14} aria-hidden="true" />
              <span>Comp: {detail.active_override_plan} (expires {relative(detail.active_override_expires_at, now)})</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('trial')}
            className="flex items-center gap-1.5"
          >
            <CalendarPlus size={14} aria-hidden="true" />
            <span>Extend Trial</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('status')}
            className="flex items-center gap-1.5"
          >
            <Activity size={14} aria-hidden="true" />
            <span>Change Status</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('comp')}
            className="flex items-center gap-1.5"
          >
            <Gift size={14} aria-hidden="true" />
            <span>Grant Comp Plan</span>
          </Button>

          {hasActiveComp && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setActiveDialog('revoke')}
              className="flex items-center gap-1.5"
            >
              <Undo2 size={14} aria-hidden="true" />
              <span>Revoke Comp Plan</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('note')}
            className="flex items-center gap-1.5"
          >
            <Plus size={14} aria-hidden="true" />
            <span>Add Support Note</span>
          </Button>
        </div>
      </section>

      {/* Support Notes Section */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText size={16} className="text-muted-foreground" aria-hidden="true" />
            <h3 className="typography-heading-sm font-semibold">Support &amp; Operations Notes ({notes.length})</h3>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setActiveDialog('note')}
            className="text-xs"
          >
            New note
          </Button>
        </div>

        {notesLoading ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Loading notes…
          </p>
        ) : notes.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">No support notes recorded for this restaurant yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {notes.map(n => (
              <div
                key={n.id}
                className={`flex flex-col gap-1 rounded-md border p-3 text-sm ${
                  n.pinned ? 'border-amber-500/40 bg-amber-500/5' : 'border-border bg-background'
                }`}
              >
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    {n.pinned && (
                      <span className="flex items-center gap-0.5 font-medium text-amber-600 dark:text-amber-400">
                        <Pin size={12} aria-hidden="true" /> Pinned
                      </span>
                    )}
                    <span>{n.author_email}</span>
                  </div>
                  <span>{relative(n.created_at, now)}</span>
                </div>
                <p className="whitespace-pre-wrap text-foreground">{n.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Write Dialog: Extend Trial */}
      <Dialog open={activeDialog === 'trial'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={submitExtendTrial} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Extend Trial</DialogTitle>
              <DialogDescription>
                Effect: applied at hub&apos;s next plan pull (≤15 min). Hub will continue offline service and never blocks orders or billing.
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field label="Extension Duration" htmlFor="trial-days">
              <NativeSelect
                id="trial-days"
                value={trialDays}
                onChange={e => setTrialDays(Number(e.target.value))}
              >
                <option value={7}>7 days (1 week)</option>
                <option value={14}>14 days (2 weeks)</option>
                <option value={30}>30 days (1 month)</option>
                <option value={60}>60 days (2 months)</option>
                <option value={90}>90 days (1 quarter)</option>
              </NativeSelect>
            </Field>

            <Field
              label="Reason for Extension (min 10 characters)"
              htmlFor="trial-reason"
              hint={`Invariant I4: Mandatory audit reason. (${reason.trim().length}/10 chars)`}
            >
              <textarea
                id="trial-reason"
                required
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Onboarding delay waiting for thermal printer delivery"
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || reason.trim().length < 10}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Confirm Extension
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Write Dialog: Change Status */}
      <Dialog open={activeDialog === 'status'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={submitPlanStatus} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Change Plan Status</DialogTitle>
              <DialogDescription>
                Effect: changes cloud plan status. Hub offline ordering and billing are never blocked (Invariant I7).
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field label="Target Status" htmlFor="target-status">
              <NativeSelect
                id="target-status"
                value={planStatus}
                onChange={e => setPlanStatus(e.target.value)}
              >
                <option value="active">Active (Standard service)</option>
                <option value="trialing">Trialing (Evaluation period)</option>
                <option value="past_due">Past Due (Payment overdue)</option>
                <option value="suspended">Suspended (Service paused)</option>
              </NativeSelect>
            </Field>

            {planStatus === 'suspended' && (
              <Field
                label={`Type "${restaurantName}" to confirm suspension`}
                htmlFor="confirm-name"
                hint="Destructive action guard: prevents accidental tenant suspension."
              >
                <input
                  id="confirm-name"
                  type="text"
                  required
                  value={confirmName}
                  onChange={e => setConfirmName(e.target.value)}
                  placeholder={restaurantName}
                  className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </Field>
            )}

            <Field
              label="Reason for Status Change (min 10 characters)"
              htmlFor="status-reason"
              hint={`Invariant I4: Mandatory audit reason. (${reason.trim().length}/10 chars)`}
            >
              <textarea
                id="status-reason"
                required
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Account suspended due to persistent payment failure after grace period"
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={planStatus === 'suspended' ? 'destructive' : 'default'}
                disabled={
                  busy ||
                  reason.trim().length < 10 ||
                  (planStatus === 'suspended' && confirmName.trim() !== restaurantName.trim())
                }
              >
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Apply Status Change
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Write Dialog: Grant Comp Plan */}
      <Dialog open={activeDialog === 'comp'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={submitGrantCompPlan} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Grant Complimentary Plan</DialogTitle>
              <DialogDescription>
                Effect: overrides tier until mandatory expiry. Permitted only when tenant has no active paid subscription.
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field label="Complimentary Tier" htmlFor="comp-tier">
              <NativeSelect
                id="comp-tier"
                value={compPlan}
                onChange={e => setCompPlan(e.target.value)}
              >
                <option value="growth">Growth (KDS + up to 20 tables)</option>
                <option value="pro">Pro (Multi-station KDS + unlimited tables)</option>
                <option value="enterprise">Enterprise (Custom features)</option>
              </NativeSelect>
            </Field>

            <Field
              label="Mandatory Expiry Date &amp; Time"
              htmlFor="comp-expiry"
              hint="Must be a future timestamp. At expiry, plan automatically reverts to Starter."
            >
              <input
                id="comp-expiry"
                type="datetime-local"
                required
                value={compExpiresAt}
                onChange={e => setCompExpiresAt(e.target.value)}
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <Field
              label="Audit Reason (min 10 characters)"
              htmlFor="comp-reason"
              hint={`Invariant I4: Mandatory audit reason. (${reason.trim().length}/10 chars)`}
            >
              <textarea
                id="comp-reason"
                required
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. VIP pilot partnership complimentary Pro license for Q1"
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || reason.trim().length < 10}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Grant Comp Plan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Write Dialog: Revoke Comp Plan */}
      <Dialog open={activeDialog === 'revoke'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={submitRevokeCompPlan} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Revoke Complimentary Plan</DialogTitle>
              <DialogDescription>
                Effect: immediately reverts plan override to Starter tier. Limits adjust at next hub heartbeat.
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field
              label={`Type "${restaurantName}" to confirm revocation`}
              htmlFor="revoke-confirm-name"
              hint="Destructive action guard."
            >
              <input
                id="revoke-confirm-name"
                type="text"
                required
                value={confirmName}
                onChange={e => setConfirmName(e.target.value)}
                placeholder={restaurantName}
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <Field
              label="Revocation Reason (min 10 characters)"
              htmlFor="revoke-reason"
              hint={`Invariant I4: Mandatory audit reason. (${reason.trim().length}/10 chars)`}
            >
              <textarea
                id="revoke-reason"
                required
                rows={3}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Complimentary sponsorship contract concluded early"
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={busy || reason.trim().length < 10 || confirmName.trim() !== restaurantName.trim()}
              >
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Confirm Revocation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Write Dialog: Add Support Note */}
      <Dialog open={activeDialog === 'note'} onOpenChange={open => !open && closeDialog()}>
        <DialogContent className="max-w-md">
          <form onSubmit={submitAddNote} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Add Support &amp; Operations Note</DialogTitle>
              <DialogDescription>
                Notes are immutable and appended to the restaurant record. Cannot be edited or deleted once saved.
              </DialogDescription>
            </DialogHeader>

            {dialogError && <Notice tone="error">{dialogError}</Notice>}

            <Field label="Note Content" htmlFor="note-body">
              <textarea
                id="note-body"
                required
                rows={4}
                value={noteBody}
                onChange={e => setNoteBody(e.target.value)}
                placeholder="Write support observations, router passwords, hardware notes, or contact logs..."
                className="w-full rounded-md border border-input bg-background p-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </Field>

            <div className="flex items-center gap-2">
              <input
                id="note-pinned"
                type="checkbox"
                checked={notePinned}
                onChange={e => setNotePinned(e.target.checked)}
                className="size-4 rounded border-border"
              />
              <Label htmlFor="note-pinned" className="text-xs font-medium cursor-pointer">
                Pin to top of notes list
              </Label>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !noteBody.trim()}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                Save Note
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
