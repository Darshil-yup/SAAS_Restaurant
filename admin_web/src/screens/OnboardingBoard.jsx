import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Info,
  Layers,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Terminal,
  Users,
  UtensilsCrossed,
  Wine,
  XCircle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Field, NativeSelect, Notice } from '@/admin/ui';
import { asOf } from '../lib/format';

export const CHECKLIST_STEPS = [
  { key: 'hub_installed', label: 'Hub Installed', desc: 'Debian/NUC mini PC powered on and connected to local LAN' },
  { key: 'pairing_done', label: 'Pairing Completed', desc: 'Handset tablets and waiter terminals paired via 6-char code' },
  { key: 'menu_imported', label: 'Menu Catalog Imported', desc: 'Categories, priced items, and variants verified against menu' },
  { key: 'printers_mapped', label: 'Printers & KOT Mapped', desc: 'Kitchen line, cold prep, and bar stations mapped to printers' },
  { key: 'gst_verified', label: 'GST Configuration', desc: 'Legal entity name, GSTIN (15 chars), and tax rates verified' },
  { key: 'test_bill_settled', label: 'Test Bill Settled', desc: 'Offline test order, print, and UPI QR settlement verified' },
  { key: 'staff_invited', label: 'Staff Invited', desc: 'Captains, cashiers, and waiters configured with PIN codes' },
  { key: 'owner_trained', label: 'Owner & Team Trained', desc: '30-minute training completed on shift close and reports' }
];

export function OnboardingBoard({ api, clock = () => Date.now(), timeZone, onOpenTenant }) {
  const [tab, setTab] = useState('board'); // 'board' | 'partners'
  const [tenants, setTenants] = useState([]);
  const [partnerData, setPartnerData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState(null);
  const [search, setSearch] = useState('');

  // Selected tenant checklist detail state
  const [selectedTenantId, setSelectedTenantId] = useState(null);
  const [selectedOnboarding, setSelectedOnboarding] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Step update modal state
  const [stepModal, setStepModal] = useState(null); // { key, label, completed, notes }
  const [stepReason, setStepReason] = useState('');
  const [stepNotes, setStepNotes] = useState('');
  const [stepCompleted, setStepCompleted] = useState(false);
  const [updatingStep, setUpdatingStep] = useState(false);
  const [stepError, setStepError] = useState(null);

  // Provisioning modal state (P6-1)
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [provForm, setProvForm] = useState({
    name: '',
    city: '',
    cuisine: '',
    plan: 'starter',
    address: '',
    phone: '',
    referred_by: '',
    contact_person: '',
    contact_phone: '',
    reason: ''
  });
  const [provisioning, setProvisioning] = useState(false);
  const [provError, setProvError] = useState(null);
  const [provResult, setProvResult] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  const now = clock ? clock() : Date.now();

  const loadData = useCallback(async () => {
    try {
      setProblem(null);
      const [onbRes, partRes] = await Promise.all([
        api.listOnboarding({ limit: 100 }),
        api.partnerReport()
      ]);
      setTenants(onbRes.tenants || []);
      setPartnerData(partRes.report || []);
    } catch (err) {
      setProblem(err?.message || 'Could not load onboarding operations data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const openTenantChecklist = async (restaurantId) => {
    setSelectedTenantId(restaurantId);
    setLoadingDetail(true);
    try {
      const res = await api.getOnboarding(restaurantId);
      setSelectedOnboarding(res.onboarding);
    } catch (err) {
      setProblem(err?.message || 'Could not load tenant onboarding checklist.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleOpenStepUpdate = (stepKey) => {
    const stepDef = CHECKLIST_STEPS.find(s => s.key === stepKey);
    const existing = selectedOnboarding?.checklist?.[stepKey] || {};
    setStepModal({
      key: stepKey,
      label: stepDef?.label || stepKey,
      desc: stepDef?.desc || ''
    });
    setStepCompleted(Boolean(existing.completed));
    setStepNotes(existing.notes || '');
    setStepReason('');
    setStepError(null);
  };

  const handleSaveStep = async (e) => {
    e.preventDefault();
    if (stepReason.trim().length < 10) {
      setStepError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    setUpdatingStep(true);
    setStepError(null);
    try {
      await api.updateOnboardingItem(selectedTenantId, stepModal.key, {
        completed: stepCompleted,
        notes: stepNotes,
        reason: stepReason.trim()
      });
      // Refresh single tenant detail & board
      const res = await api.getOnboarding(selectedTenantId);
      setSelectedOnboarding(res.onboarding);
      setStepModal(null);
      loadData();
    } catch (err) {
      setStepError(err?.message || 'Failed to update checklist step.');
    } finally {
      setUpdatingStep(false);
    }
  };

  const handleProvisionSubmit = async (e) => {
    e.preventDefault();
    if (provForm.reason.trim().length < 10) {
      setProvError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    if (!provForm.name.trim() || !provForm.city.trim()) {
      setProvError('Restaurant name and city are required.');
      return;
    }
    setProvisioning(true);
    setProvError(null);
    try {
      const res = await api.provisionTenant({
        name: provForm.name.trim(),
        city: provForm.city.trim(),
        cuisine: provForm.cuisine.trim() || undefined,
        plan: provForm.plan,
        address: provForm.address.trim() || undefined,
        phone: provForm.phone.trim() || undefined,
        referred_by: provForm.referred_by.trim() || undefined,
        contact_person: provForm.contact_person.trim() || undefined,
        contact_phone: provForm.contact_phone.trim() || undefined,
        reason: provForm.reason.trim()
      });
      setProvResult(res);
      loadData();
    } catch (err) {
      setProvError(err?.message || 'Provisioning failed. Check operator service logs.');
    } finally {
      setProvisioning(false);
    }
  };

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const filteredTenants = tenants.filter(t =>
    t.restaurant_name?.toLowerCase().includes(search.toLowerCase()) ||
    t.referred_by?.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground" data-testid="onboarding-loading">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        <span>Loading tenant onboarding operations…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="onboarding-board">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="typography-heading-md font-semibold tracking-tight">Onboarding & Go-Live</h2>
            <Badge variant="outline" className="font-mono text-xs">Phase 6</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Tenant go-live checklists, in-console provisioning, KOT routing diagnostics, and partner reports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-1.5"
            aria-label="Refresh Onboarding Data"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setProvForm({
                name: '',
                city: '',
                cuisine: '',
                plan: 'starter',
                address: '',
                phone: '',
                referred_by: '',
                contact_person: '',
                contact_phone: '',
                reason: ''
              });
              setProvResult(null);
              setProvError(null);
              setProvisionOpen(true);
            }}
            className="flex items-center gap-1.5"
            data-testid="provision-tenant-btn"
          >
            <Plus className="size-4" />
            Provision Tenant
          </Button>
        </div>
      </div>

      {problem && (
        <Notice tone="error" title="Onboarding Sync Issue">
          {problem}
        </Notice>
      )}

      {/* Tabs */}
      <div className="flex border-b gap-4">
        <button
          type="button"
          onClick={() => setTab('board')}
          className={`pb-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'board'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Go-Live Checklists ({tenants.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('partners')}
          className={`pb-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'partners'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Partner Reports ({partnerData.length})
        </button>
      </div>

      {/* TAB 1: TENANTS CHECKLIST BOARD */}
      {tab === 'board' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="relative w-72">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search restaurant or partner…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md border bg-background"
              />
            </div>
            <div className="text-xs text-muted-foreground">
              Showing {filteredTenants.length} of {tenants.length} restaurants
            </div>
          </div>

          <div className="border rounded-md overflow-hidden bg-card">
            <table className="w-full text-left text-sm" data-testid="onboarding-table">
              <thead className="bg-muted/50 border-b text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="p-3">Restaurant</th>
                  <th className="p-3">Plan</th>
                  <th className="p-3">Hub Status</th>
                  <th className="p-3">Referral Partner</th>
                  <th className="p-3">Checklist Progress</th>
                  <th className="p-3">Readiness</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-xs text-muted-foreground">
                      No restaurants match your search.
                    </td>
                  </tr>
                ) : (
                  filteredTenants.map(t => {
                    const ready = t.ready_for_golive;
                    return (
                      <tr key={t.restaurant_id} className="hover:bg-muted/30 transition-colors">
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => openTenantChecklist(t.restaurant_id)}
                            className="font-medium hover:underline text-left text-primary"
                          >
                            {t.restaurant_name}
                          </button>
                          <div className="font-mono text-[11px] text-muted-foreground">{t.restaurant_id.slice(0, 8)}…</div>
                        </td>
                        <td className="p-3">
                          <Badge variant="outline" className="capitalize text-xs font-mono">{t.plan}</Badge>
                        </td>
                        <td className="p-3">
                          <Badge
                            variant={t.hub_state === 'online' ? 'default' : t.hub_state === 'silent' ? 'secondary' : 'outline'}
                            className="text-[11px]"
                          >
                            {t.hub_state}
                          </Badge>
                        </td>
                        <td className="p-3 text-xs text-muted-foreground">
                          {t.referred_by || <span className="italic text-muted-foreground/60">Direct / Organic</span>}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <div className="w-24 bg-muted rounded-full h-2 overflow-hidden">
                              <div
                                className={`h-full ${ready ? 'bg-green-600' : 'bg-primary'}`}
                                style={{ width: `${(t.completed_count / 8) * 100}%` }}
                              />
                            </div>
                            <span className="font-mono text-xs">{t.completed_count}/8</span>
                          </div>
                        </td>
                        <td className="p-3">
                          {ready ? (
                            <Badge className="bg-green-600 text-white flex items-center gap-1 w-fit text-[11px]">
                              <CheckCircle2 className="size-3" />
                              Ready for Go-Live
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-amber-600 border-amber-300 w-fit text-[11px]">
                              In Progress ({8 - t.completed_count} left)
                            </Badge>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openTenantChecklist(t.restaurant_id)}
                            className="text-xs h-7"
                          >
                            Inspect Checklist
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: PARTNER REPORTS (P6-4) */}
      {tab === 'partners' && (
        <div className="space-y-4" data-testid="partners-panel">
          <Notice tone="info" title="Partner Referral Attribution (§P6-4)">
            Tracks referral origins and active MRR contribution. Commission settlement engine will activate when first formal reseller contract is finalized.
          </Notice>

          <div className="border rounded-md overflow-hidden bg-card">
            <table className="w-full text-left text-sm" data-testid="partners-table">
              <thead className="bg-muted/50 border-b text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="p-3">Referral Partner</th>
                  <th className="p-3 text-center">Total Referrals</th>
                  <th className="p-3 text-center">Active</th>
                  <th className="p-3 text-center">Trialing</th>
                  <th className="p-3 text-center">Past Due</th>
                  <th className="p-3 text-right">Attributed MRR</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {partnerData.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-muted-foreground">
                      No referral partners on record.
                    </td>
                  </tr>
                ) : (
                  partnerData.map(p => (
                    <tr key={p.partner_name} className="hover:bg-muted/30 transition-colors">
                      <td className="p-3 font-medium">
                        {p.partner_name}
                      </td>
                      <td className="p-3 text-center font-mono">{p.total_referrals}</td>
                      <td className="p-3 text-center">
                        <Badge variant="default" className="text-xs">{p.active_tenants}</Badge>
                      </td>
                      <td className="p-3 text-center">
                        <Badge variant="secondary" className="text-xs">{p.trialing_tenants}</Badge>
                      </td>
                      <td className="p-3 text-center">
                        <Badge variant={p.past_due_tenants > 0 ? 'destructive' : 'outline'} className="text-xs">
                          {p.past_due_tenants}
                        </Badge>
                      </td>
                      <td className="p-3 text-right font-mono font-semibold">
                        ₹{Number(p.mrr_inr).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TENANT CHECKLIST & KOT ROUTING DETAIL DIALOG (P6-2 & P6-3) */}
      <Dialog open={Boolean(selectedTenantId)} onOpenChange={open => !open && setSelectedTenantId(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <span>{selectedOnboarding?.restaurant_name || 'Loading checklist…'}</span>
                  {selectedOnboarding?.ready_for_golive && (
                    <Badge className="bg-green-600 text-white text-[11px]">Ready for Go-Live</Badge>
                  )}
                </DialogTitle>
                <DialogDescription>
                  8-step go-live verification checklist and multi-station KOT routing diagnostics.
                </DialogDescription>
              </div>
              {onOpenTenant && selectedTenantId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const id = selectedTenantId;
                    const name = selectedOnboarding?.restaurant_name;
                    setSelectedTenantId(null);
                    onOpenTenant(id, name);
                  }}
                  className="flex items-center gap-1.5 text-xs h-7"
                >
                  <ExternalLink className="size-3" />
                  Fleet Console
                </Button>
              )}
            </div>
          </DialogHeader>

          {loadingDetail ? (
            <div className="py-12 flex justify-center items-center text-sm text-muted-foreground gap-2">
              <Loader2 className="size-4 animate-spin" />
              Loading checklist details…
            </div>
          ) : selectedOnboarding ? (
            <div className="space-y-6">
              {/* Hub & Contact Overview Card */}
              <div className="p-3 bg-muted/40 rounded-lg border text-xs grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="text-muted-foreground">Hub Status</div>
                  <div className="font-semibold flex items-center gap-1 capitalize">
                    <span className={`size-2 rounded-full ${selectedOnboarding.hub.state === 'online' ? 'bg-green-500' : 'bg-amber-500'}`} />
                    {selectedOnboarding.hub.state} ({selectedOnboarding.hub.version || 'v1.0'})
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Active Handsets</div>
                  <div className="font-semibold font-mono">
                    {selectedOnboarding.hub.devices_count} devices · {selectedOnboarding.hub.waiters_count} waiters
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Contact Lead</div>
                  <div className="font-medium truncate">
                    {selectedOnboarding.contact_person || 'Unspecified'} ({selectedOnboarding.contact_phone || 'No phone'})
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Referral Partner</div>
                  <div className="font-medium truncate">
                    {selectedOnboarding.referred_by || 'Direct / Organic'}
                  </div>
                </div>
              </div>

              {/* KOT ROUTING DIAGNOSTIC (P6-3) */}
              <div className="border rounded-lg p-4 bg-card space-y-3" data-testid="kot-diagnostic">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <UtensilsCrossed className="size-4 text-primary" />
                    KOT Multi-Station Routing Diagnostic (§P6-3)
                  </div>
                  <Badge variant="outline" className="text-xs">PR 15 Architecture</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Prevents wrong-kitchen dispatch failures. Validates station separation across thermal printers and KDS tablets.
                </p>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="p-2 border rounded bg-background flex flex-col gap-1">
                    <div className="flex items-center gap-1 font-medium text-orange-600">
                      <Flame className="size-3.5" />
                      Hot Line (`hot`)
                    </div>
                    <div className="text-[11px] text-muted-foreground">Main kitchen mains & gravies. Default fallback line.</div>
                  </div>
                  <div className="p-2 border rounded bg-background flex flex-col gap-1">
                    <div className="flex items-center gap-1 font-medium text-blue-600">
                      <Layers className="size-3.5" />
                      Cold Line (`cold`)
                    </div>
                    <div className="text-[11px] text-muted-foreground">Salads, chaats, desserts, cold pantry prep.</div>
                  </div>
                  <div className="p-2 border rounded bg-background flex flex-col gap-1">
                    <div className="flex items-center gap-1 font-medium text-purple-600">
                      <Wine className="size-3.5" />
                      Bar (`bar`)
                    </div>
                    <div className="text-[11px] text-muted-foreground">Mocktails, liquor, beverages service station.</div>
                  </div>
                </div>

                {/* Diagnostic Checks */}
                {selectedOnboarding.hub.state === 'never' ? (
                  <Notice tone="warning" title="Hub Has Never Connected">
                    Cannot verify physical printer routing. Power on the hub hardware on the restaurant LAN first.
                  </Notice>
                ) : !selectedOnboarding.checklist?.printers_mapped?.completed ? (
                  <Notice tone="warning" title="KOT Routing Not Certified">
                    Step 4 (`printers_mapped`) is still pending. Verify that tickets split accurately across kitchen and bar printers.
                  </Notice>
                ) : (
                  <div className="flex items-center gap-2 p-2 bg-green-50 border border-green-200 text-green-800 rounded text-xs">
                    <CheckCircle2 className="size-4 shrink-0 text-green-600" />
                    <span>Multi-station KOT routing verified. Routing notes: {selectedOnboarding.checklist.printers_mapped.notes || 'Station map confirmed.'}</span>
                  </div>
                )}
              </div>

              {/* 8-STEP GO-LIVE CHECKLIST (P6-2) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm">Standard 8-Step Go-Live Verification</h4>
                  <span className="font-mono text-xs text-muted-foreground">
                    {selectedOnboarding.completed_count} of 8 complete
                  </span>
                </div>

                <div className="divide-y border rounded-lg overflow-hidden bg-card">
                  {CHECKLIST_STEPS.map((step, idx) => {
                    const item = selectedOnboarding.checklist?.[step.key] || {};
                    const isDone = Boolean(item.completed);
                    return (
                      <div key={step.key} className="p-3.5 flex items-start justify-between gap-4 hover:bg-muted/20">
                        <div className="flex items-start gap-3">
                          <span className={`size-5 rounded-full flex items-center justify-center text-[10px] font-mono mt-0.5 shrink-0 ${
                            isDone ? 'bg-green-600 text-white' : 'bg-muted text-muted-foreground'
                          }`}>
                            {idx + 1}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-sm">{step.label}</span>
                              <Badge
                                variant={isDone ? 'default' : 'outline'}
                                className={`text-[10px] ${isDone ? 'bg-green-600' : ''}`}
                              >
                                {isDone ? 'Verified' : 'Pending'}
                              </Badge>
                            </div>
                            <div className="text-xs text-muted-foreground mt-0.5">{step.desc}</div>
                            {item.notes && (
                              <div className="mt-1 text-xs bg-muted/60 px-2 py-1 rounded text-foreground/80 font-mono">
                                Note: {item.notes}
                              </div>
                            )}
                          </div>
                        </div>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenStepUpdate(step.key)}
                          className="text-xs h-7 shrink-0"
                          data-testid={`update-step-${step.key}`}
                        >
                          Update
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedTenantId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* STEP UPDATE DIALOG (WRITE-DIALOG CONTRACT, INVARIANT I4) */}
      <Dialog open={Boolean(stepModal)} onOpenChange={open => !open && setStepModal(null)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleSaveStep} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Update Go-Live Step: {stepModal?.label}</DialogTitle>
              <DialogDescription>{stepModal?.desc}</DialogDescription>
            </DialogHeader>

            {stepError && (
              <Notice tone="error">{stepError}</Notice>
            )}

            <div className="space-y-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer font-medium text-sm">
                <input
                  type="checkbox"
                  checked={stepCompleted}
                  onChange={e => setStepCompleted(e.target.checked)}
                  className="size-4 rounded border-gray-300"
                />
                <span>Mark step as completed and verified</span>
              </label>

              <div>
                <label className="block text-muted-foreground mb-1">Configuration Notes (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. TSP100 mapped to 192.168.1.150, tested 2 bills"
                  value={stepNotes}
                  onChange={e => setStepNotes(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-md text-xs bg-background"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Audit Justification Reason <span className="text-destructive">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Reason for changing step status (at least 10 characters required by Invariant I4)"
                  value={stepReason}
                  onChange={e => setStepReason(e.target.value)}
                  className="w-full p-2 border rounded-md text-xs bg-background"
                />
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Writes an immutable event to the spine. Minimum 10 characters.
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStepModal(null)} disabled={updatingStep}>
                Cancel
              </Button>
              <Button type="submit" disabled={updatingStep} data-testid="save-step-btn">
                {updatingStep && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                Save Step
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* PROVISIONING MODAL (P6-1) */}
      <Dialog open={provisionOpen} onOpenChange={open => !open && setProvisionOpen(false)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          {!provResult ? (
            <form onSubmit={handleProvisionSubmit} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Store className="size-5 text-primary" />
                  Provision New Restaurant Tenant
                </DialogTitle>
                <DialogDescription>
                  In-console provisioning replaces legacy script signups. Calls the operator service securely.
                </DialogDescription>
              </DialogHeader>

              {provError && (
                <Notice tone="error">{provError}</Notice>
              )}

              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Restaurant Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Copper Chimney"
                      value={provForm.name}
                      onChange={e => setProvForm({ ...provForm, name: e.target.value })}
                      className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">City *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Mumbai"
                      value={provForm.city}
                      onChange={e => setProvForm({ ...provForm, city: e.target.value })}
                      className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Subscription Plan</label>
                    <NativeSelect
                      value={provForm.plan}
                      onChange={e => setProvForm({ ...provForm, plan: e.target.value })}
                      className="w-full text-xs"
                    >
                      <option value="starter">Starter (Free trial)</option>
                      <option value="pro">Pro (₹2,499/mo)</option>
                      <option value="enterprise">Enterprise (₹5,999/mo)</option>
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Cuisine Type</label>
                    <input
                      type="text"
                      placeholder="e.g. North Indian"
                      value={provForm.cuisine}
                      onChange={e => setProvForm({ ...provForm, cuisine: e.target.value })}
                      className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Contact Person</label>
                    <input
                      type="text"
                      placeholder="Owner or Manager name"
                      value={provForm.contact_person}
                      onChange={e => setProvForm({ ...provForm, contact_person: e.target.value })}
                      className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Contact Phone</label>
                    <input
                      type="text"
                      placeholder="+91 98765 43210"
                      value={provForm.contact_phone}
                      onChange={e => setProvForm({ ...provForm, contact_phone: e.target.value })}
                      className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium mb-1">Referral Partner (P6-4)</label>
                  <input
                    type="text"
                    placeholder="e.g. Zomato West, Petpooja Migrations, Direct Sales"
                    value={provForm.referred_by}
                    onChange={e => setProvForm({ ...provForm, referred_by: e.target.value })}
                    className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                  />
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Attributed in partner revenue reporting.
                  </div>
                </div>

                <div>
                  <label className="block font-medium mb-1">
                    Audit Reason <span className="text-destructive">*</span>
                  </label>
                  <textarea
                    required
                    rows={2}
                    placeholder="Reason for provisioning tenant (at least 10 characters required by Invariant I4)"
                    value={provForm.reason}
                    onChange={e => setProvForm({ ...provForm, reason: e.target.value })}
                    className="w-full p-2 border rounded-md text-xs bg-background"
                  />
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Writes an audit event to the spine. Minimum 10 characters.
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setProvisionOpen(false)} disabled={provisioning}>
                  Cancel
                </Button>
                <Button type="submit" disabled={provisioning} data-testid="submit-provision-btn">
                  {provisioning && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                  Provision Tenant
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="space-y-4 py-2" data-testid="provision-success">
              <div className="flex items-center gap-2 text-green-700 font-semibold text-base">
                <CheckCircle2 className="size-5" />
                Restaurant Successfully Provisioned
              </div>
              <p className="text-xs text-muted-foreground">
                The restaurant has been created in the cloud. Give these credentials to the field installation engineer:
              </p>

              <div className="space-y-3 border p-3 rounded-md bg-muted/30 text-xs font-mono">
                <div>
                  <div className="text-[11px] text-muted-foreground font-sans">Restaurant ID:</div>
                  <div className="font-semibold text-sm select-all">{provResult.restaurant_id}</div>
                </div>

                <div>
                  <div className="text-[11px] text-muted-foreground font-sans">Pairing Code (6 characters):</div>
                  <div className="font-semibold text-lg text-primary select-all">{provResult.pairing_code}</div>
                </div>

                <div>
                  <div className="text-[11px] text-muted-foreground font-sans flex items-center justify-between">
                    <span>Hub Provisioning Secret (shown ONCE):</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(provResult.hub_provisioning_secret, 'secret')}
                      className="text-primary hover:underline text-[11px] flex items-center gap-1 font-sans"
                    >
                      <Copy className="size-3" />
                      {copiedKey === 'secret' ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <div className="p-1.5 bg-background border rounded text-xs select-all break-all">
                    {provResult.hub_provisioning_secret}
                  </div>
                </div>
              </div>

              <Notice tone="warning" title="Important Installation Notice">
                This secret is shown only once. The database stores only a cryptographic bcrypt hash. If lost, the hub must be re-provisioned.
              </Notice>

              {provResult.next_steps && (
                <div className="text-xs space-y-1">
                  <div className="font-medium">Engineer Setup Steps:</div>
                  <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
                    {provResult.next_steps.map((st, i) => (
                      <li key={i}>{st}</li>
                    ))}
                  </ul>
                </div>
              )}

              <DialogFooter>
                <Button
                  onClick={() => {
                    const id = provResult.restaurant_id;
                    setProvisionOpen(false);
                    setProvResult(null);
                    openTenantChecklist(id);
                  }}
                  data-testid="view-new-checklist-btn"
                >
                  Open Go-Live Checklist
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
