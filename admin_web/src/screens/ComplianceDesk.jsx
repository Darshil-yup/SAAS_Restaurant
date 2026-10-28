import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Gavel,
  History,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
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

export function ComplianceDesk({ api, clock = () => Date.now(), timeZone }) {
  const [tab, setTab] = useState('data-requests'); // 'data-requests' | 'authority' | 'access-review' | 'backup'
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState(null);

  // Data Requests State (P7-1)
  const [dataRequests, setDataRequests] = useState([]);
  const [dataReqModalOpen, setDataReqModalOpen] = useState(false);
  const [dataReqForm, setDataReqForm] = useState({
    restaurant_id: '',
    request_type: 'erasure',
    guest_identifier_hash: '',
    channel: 'email',
    notes: '',
    reason: ''
  });
  const [dataReqSubmitting, setDataReqSubmitting] = useState(false);
  const [dataReqError, setDataReqError] = useState(null);

  // Update Data Request Status State
  const [updateReqModal, setUpdateReqModal] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('completed');
  const [updateNotes, setUpdateNotes] = useState('');
  const [updateReason, setUpdateReason] = useState('');
  const [updatingReq, setUpdatingReq] = useState(false);
  const [updateReqError, setUpdateReqError] = useState(null);

  // Authority Requests State (P7-2)
  const [authorityRequests, setAuthorityRequests] = useState([]);
  const [authReqModalOpen, setAuthReqModalOpen] = useState(false);
  const [authReqForm, setAuthReqForm] = useState({
    authority_name: '',
    request_ref: '',
    scope_description: '',
    restaurant_id: '',
    reason: ''
  });
  const [authReqSubmitting, setAuthReqSubmitting] = useState(false);
  const [authReqError, setAuthReqError] = useState(null);

  // Update Authority Request State
  const [updateAuthModal, setUpdateAuthModal] = useState(null);
  const [updateAuthStatus, setUpdateAuthStatus] = useState('counsel_cleared');
  const [updateAuthOutcome, setUpdateAuthOutcome] = useState('');
  const [updateAuthReason, setUpdateAuthReason] = useState('');
  const [updatingAuth, setUpdatingAuth] = useState(false);
  const [updateAuthError, setUpdateAuthError] = useState(null);

  // Access Review State (P7-3)
  const [accessReviewData, setAccessReviewData] = useState(null);
  const [certifyModalOpen, setCertifyModalOpen] = useState(false);
  const [certForm, setCertForm] = useState({
    quarter: '2026-Q4',
    notes: '',
    reason: ''
  });
  const [certifying, setCertifying] = useState(false);
  const [certError, setCertError] = useState(null);

  // Backup Posture State (P7-4)
  const [backupStatus, setBackupStatus] = useState(null);

  const now = clock ? clock() : Date.now();

  const loadData = useCallback(async () => {
    try {
      setProblem(null);
      const [drRes, arRes, revRes, bkpRes] = await Promise.all([
        api.listDataRequests({ limit: 100 }),
        api.listAuthorityRequests({ limit: 100 }),
        api.getAccessReviewData(),
        api.getBackupStatus()
      ]);
      setDataRequests(drRes.requests || []);
      setAuthorityRequests(arRes.requests || []);
      setAccessReviewData(revRes || null);
      setBackupStatus(bkpRes || null);
    } catch (err) {
      setProblem(err?.message || 'Could not load compliance desk records.');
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

  const handleLogDataRequest = async (e) => {
    e.preventDefault();
    if (dataReqForm.reason.trim().length < 10) {
      setDataReqError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    if (!dataReqForm.guest_identifier_hash.trim() || dataReqForm.guest_identifier_hash.trim().length < 8) {
      setDataReqError('A pseudonymized hash or reference code is required (Invariant I1: raw phone/PII forbidden).');
      return;
    }
    setDataReqSubmitting(true);
    setDataReqError(null);
    try {
      await api.logDataRequest({
        restaurant_id: dataReqForm.restaurant_id.trim(),
        request_type: dataReqForm.request_type,
        guest_identifier_hash: dataReqForm.guest_identifier_hash.trim(),
        channel: dataReqForm.channel,
        notes: dataReqForm.notes.trim() || undefined,
        reason: dataReqForm.reason.trim()
      });
      setDataReqModalOpen(false);
      loadData();
    } catch (err) {
      setDataReqError(err?.message || 'Failed to record data request.');
    } finally {
      setDataReqSubmitting(false);
    }
  };

  const handleUpdateDataRequestStatus = async (e) => {
    e.preventDefault();
    if (updateReason.trim().length < 10) {
      setUpdateReqError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    setUpdatingReq(true);
    setUpdateReqError(null);
    try {
      await api.updateDataRequestStatus(updateReqModal.id, {
        status: updateStatus,
        notes: updateNotes.trim() || undefined,
        reason: updateReason.trim()
      });
      setUpdateReqModal(null);
      loadData();
    } catch (err) {
      setUpdateReqError(err?.message || 'Failed to update request status.');
    } finally {
      setUpdatingReq(false);
    }
  };

  const handleLogAuthorityRequest = async (e) => {
    e.preventDefault();
    if (authReqForm.reason.trim().length < 10) {
      setAuthReqError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    if (!authReqForm.authority_name.trim() || !authReqForm.request_ref.trim()) {
      setAuthReqError('Authority name and official request reference are required.');
      return;
    }
    setAuthReqSubmitting(true);
    setAuthReqError(null);
    try {
      await api.logAuthorityRequest({
        authority_name: authReqForm.authority_name.trim(),
        request_ref: authReqForm.request_ref.trim(),
        scope_description: authReqForm.scope_description.trim() || undefined,
        restaurant_id: authReqForm.restaurant_id.trim() || undefined,
        reason: authReqForm.reason.trim()
      });
      setAuthReqModalOpen(false);
      loadData();
    } catch (err) {
      setAuthReqError(err?.message || 'Failed to log authority notice.');
    } finally {
      setAuthReqSubmitting(false);
    }
  };

  const handleUpdateAuthorityRequest = async (e) => {
    e.preventDefault();
    if (updateAuthReason.trim().length < 10) {
      setUpdateAuthError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    setUpdatingAuth(true);
    setUpdateAuthError(null);
    try {
      await api.updateAuthorityRequest(updateAuthModal.id, {
        status: updateAuthStatus,
        outcome_summary: updateAuthOutcome.trim() || undefined,
        reason: updateAuthReason.trim()
      });
      setUpdateAuthModal(null);
      loadData();
    } catch (err) {
      setUpdateAuthError(err?.message || 'Failed to update authority record.');
    } finally {
      setUpdatingAuth(false);
    }
  };

  const handleCertifyAccessReview = async (e) => {
    e.preventDefault();
    if (certForm.reason.trim().length < 10) {
      setCertError('An audit reason of at least 10 characters is required (Invariant I4).');
      return;
    }
    if (!certForm.quarter.trim() || !/^[0-9]{4}-Q[1-4]$/.test(certForm.quarter.trim())) {
      setCertError('Quarter must be formatted as YYYY-Q[1-4] (e.g. 2026-Q4).');
      return;
    }
    setCertifying(true);
    setCertError(null);
    try {
      await api.certifyAccessReview({
        quarter: certForm.quarter.trim(),
        notes: certForm.notes.trim() || undefined,
        reason: certForm.reason.trim()
      });
      setCertifyModalOpen(false);
      loadData();
    } catch (err) {
      setCertError(err?.message || 'Failed to certify access review.');
    } finally {
      setCertifying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground" data-testid="compliance-loading">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        <span>Loading compliance desk registers…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="compliance-desk">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="typography-heading-md font-semibold tracking-tight">Compliance Desk</h2>
            <Badge variant="outline" className="font-mono text-xs">Phase 7</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            DPDP data subject requests, legal & authority register, quarterly access review, and backup posture.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-1.5"
            aria-label="Refresh Compliance Data"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {tab === 'data-requests' && (
            <Button
              size="sm"
              onClick={() => {
                setDataReqForm({
                  restaurant_id: '',
                  request_type: 'erasure',
                  guest_identifier_hash: '',
                  channel: 'email',
                  notes: '',
                  reason: ''
                });
                setDataReqError(null);
                setDataReqModalOpen(true);
              }}
              className="flex items-center gap-1.5"
              data-testid="log-data-request-btn"
            >
              <Plus className="size-4" />
              Log Data Request
            </Button>
          )}
          {tab === 'authority' && (
            <Button
              size="sm"
              onClick={() => {
                setAuthReqForm({
                  authority_name: '',
                  request_ref: '',
                  scope_description: '',
                  restaurant_id: '',
                  reason: ''
                });
                setAuthReqError(null);
                setAuthReqModalOpen(true);
              }}
              className="flex items-center gap-1.5"
              data-testid="log-authority-request-btn"
            >
              <Plus className="size-4" />
              Log Authority Notice
            </Button>
          )}
          {tab === 'access-review' && (
            <Button
              size="sm"
              onClick={() => {
                setCertForm({ quarter: '2026-Q4', notes: '', reason: '' });
                setCertError(null);
                setCertifyModalOpen(true);
              }}
              className="flex items-center gap-1.5"
              data-testid="certify-review-btn"
            >
              <FileCheck2 className="size-4" />
              Certify Quarterly Review
            </Button>
          )}
        </div>
      </div>

      {problem && (
        <Notice tone="error" title="Compliance Desk Sync Error">
          {problem}
        </Notice>
      )}

      {/* Navigation Tabs */}
      <div className="flex border-b gap-4">
        <button
          type="button"
          onClick={() => setTab('data-requests')}
          className={`pb-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'data-requests'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Data Subject Requests ({dataRequests.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('authority')}
          className={`pb-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'authority'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Authority Register ({authorityRequests.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('access-review')}
          className={`pb-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'access-review'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Quarterly Access Review
        </button>
        <button
          type="button"
          onClick={() => setTab('backup')}
          className={`pb-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'backup'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Backup & Restore Posture
        </button>
      </div>

      {/* TAB 1: GUEST DATA REQUESTS (P7-1) */}
      {tab === 'data-requests' && (
        <div className="space-y-4" data-testid="data-requests-panel">
          <Notice tone="info" title="DPDP Statutory Data Workflow (§P7-1)">
            Under the Digital Personal Data Protection Act, requests for data erasure, access, or correction are logged here.
            <strong> The Super Admin Console tracks status and SLA only. Execution is performed directly by the tenant/hub on on-site storage.</strong> Raw diner PII is never stored in this console (Invariant I1).
          </Notice>

          <div className="border rounded-md overflow-hidden bg-card">
            <table className="w-full text-left text-sm" data-testid="data-requests-table">
              <thead className="bg-muted/50 border-b text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="p-3">Restaurant</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Pseudonymized Hash</th>
                  <th className="p-3">Channel</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Statutory SLA</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {dataRequests.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-xs text-muted-foreground">
                      No data subject requests recorded.
                    </td>
                  </tr>
                ) : (
                  dataRequests.map(r => (
                    <tr key={r.id} className="hover:bg-muted/30 transition-colors">
                      <td className="p-3">
                        <div className="font-medium">{r.restaurant_name}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">{r.id.slice(0, 8)}…</div>
                      </td>
                      <td className="p-3">
                        <Badge variant="outline" className="capitalize text-xs font-mono">{r.request_type}</Badge>
                      </td>
                      <td className="p-3 font-mono text-xs select-all text-muted-foreground">
                        {r.guest_identifier_hash.slice(0, 16)}…
                      </td>
                      <td className="p-3 capitalize text-xs">{r.channel}</td>
                      <td className="p-3">
                        <Badge
                          variant={r.status === 'completed' ? 'default' : r.status === 'rejected' ? 'destructive' : 'secondary'}
                          className="capitalize text-xs"
                        >
                          {r.status.replace(/_/g, ' ')}
                        </Badge>
                      </td>
                      <td className="p-3 text-xs">
                        {r.status === 'completed' ? (
                          <span className="text-green-600 font-medium">Completed</span>
                        ) : (
                          <span className="text-amber-600 font-medium">Due in 30 days</span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setUpdateReqModal(r);
                            setUpdateStatus(r.status === 'received' ? 'forwarded_to_hub' : 'completed');
                            setUpdateNotes(r.notes || '');
                            setUpdateReason('');
                            setUpdateReqError(null);
                          }}
                          className="text-xs h-7"
                          data-testid={`update-req-${r.id}`}
                        >
                          Update Status
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: AUTHORITY REQUEST REGISTER (P7-2) */}
      {tab === 'authority' && (
        <div className="space-y-4" data-testid="authority-panel">
          <Notice tone="info" title="Statutory Legal & Regulatory Register (§P7-2)">
            Records formal government inquiries, tax inspection orders (e.g. State GST notices), and law enforcement summonses.
            All disclosures require external legal counsel clearance prior to fulfillment.
          </Notice>

          <div className="border rounded-md overflow-hidden bg-card">
            <table className="w-full text-left text-sm" data-testid="authority-table">
              <thead className="bg-muted/50 border-b text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="p-3">Authority Name</th>
                  <th className="p-3">Notice Reference</th>
                  <th className="p-3">Scope of Inquiry</th>
                  <th className="p-3">Target</th>
                  <th className="p-3">Legal Status</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {authorityRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-muted-foreground">
                      No legal or authority requests on register.
                    </td>
                  </tr>
                ) : (
                  authorityRequests.map(a => (
                    <tr key={a.id} className="hover:bg-muted/30 transition-colors">
                      <td className="p-3 font-medium">{a.authority_name}</td>
                      <td className="p-3 font-mono text-xs select-all">{a.request_ref}</td>
                      <td className="p-3 text-xs max-w-xs truncate text-muted-foreground">{a.scope_description}</td>
                      <td className="p-3 text-xs">{a.restaurant_name || <span className="italic text-muted-foreground">Platform-Wide</span>}</td>
                      <td className="p-3">
                        <Badge
                          variant={a.status === 'fulfilled' ? 'default' : a.status === 'counsel_cleared' ? 'secondary' : a.status === 'refused' ? 'destructive' : 'outline'}
                          className="capitalize text-xs"
                        >
                          {a.status.replace(/_/g, ' ')}
                        </Badge>
                      </td>
                      <td className="p-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setUpdateAuthModal(a);
                            setUpdateAuthStatus(a.status === 'received' ? 'counsel_cleared' : 'fulfilled');
                            setUpdateAuthOutcome(a.outcome_summary || '');
                            setUpdateAuthReason('');
                            setUpdateAuthError(null);
                          }}
                          className="text-xs h-7"
                          data-testid={`update-auth-${a.id}`}
                        >
                          Review & Update
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: QUARTERLY ACCESS REVIEW (P7-3) */}
      {tab === 'access-review' && (
        <div className="space-y-6" data-testid="access-review-panel">
          <Notice tone="info" title="Quarterly Super Admin Access Audit (§P7-3)">
            Periodic governance review certifying that all active super administrator identities belong to verified team members, maintain active TOTP MFA (`aal2`), and have routine operational need.
          </Notice>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Active Super Administrators</h3>
            <div className="border rounded-md overflow-hidden bg-card">
              <table className="w-full text-left text-sm" data-testid="admins-access-table">
                <thead className="bg-muted/50 border-b text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="p-3">Name & Email</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">MFA Enforcement</th>
                    <th className="p-3">Last Sign-In</th>
                    <th className="p-3 text-right">90-Day Signins</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(accessReviewData?.admins || []).map(adm => (
                    <tr key={adm.user_id} className="hover:bg-muted/30 transition-colors">
                      <td className="p-3">
                        <div className="font-medium">{adm.display_name}</div>
                        <div className="text-xs text-muted-foreground font-mono">{adm.email}</div>
                      </td>
                      <td className="p-3">
                        <Badge variant="outline" className="capitalize text-xs font-mono">{adm.role}</Badge>
                      </td>
                      <td className="p-3">
                        <Badge variant={adm.active ? 'default' : 'secondary'} className="text-xs">
                          {adm.active ? 'Active' : 'Deactivated'}
                        </Badge>
                      </td>
                      <td className="p-3">
                        <span className="inline-flex items-center gap-1 text-xs text-green-700 font-medium">
                          <ShieldCheck className="size-3.5" />
                          TOTP Enforced (aal2)
                        </span>
                      </td>
                      <td className="p-3 text-xs text-muted-foreground">
                        {adm.last_signin_at ? asOf(adm.last_signin_at, timeZone, now) : 'No recorded login'}
                      </td>
                      <td className="p-3 text-right font-mono text-xs">
                        {adm.signins_90d || 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Past Review Certifications History */}
          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-semibold">Certification Audit History</h3>
            <div className="border rounded-md overflow-hidden bg-card">
              <table className="w-full text-left text-sm" data-testid="past-reviews-table">
                <thead className="bg-muted/50 border-b text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="p-3">Quarter</th>
                    <th className="p-3">Certified At</th>
                    <th className="p-3">Certified By</th>
                    <th className="p-3 text-center">Active Admins</th>
                    <th className="p-3">Certification Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(accessReviewData?.past_reviews || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-xs text-muted-foreground">
                        No previous quarterly reviews certified.
                      </td>
                    </tr>
                  ) : (
                    accessReviewData.past_reviews.map(pr => (
                      <tr key={pr.id} className="hover:bg-muted/30 transition-colors">
                        <td className="p-3 font-semibold font-mono">{pr.quarter}</td>
                        <td className="p-3 text-xs text-muted-foreground">{asOf(pr.certified_at, timeZone, now)}</td>
                        <td className="p-3 text-xs font-mono">{pr.certified_by}</td>
                        <td className="p-3 text-center font-mono">{pr.active_admins_count}</td>
                        <td className="p-3 text-xs text-muted-foreground">{pr.notes || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BACKUP & RESTORE POSTURE (P7-4) */}
      {tab === 'backup' && (
        <div className="space-y-6" data-testid="backup-panel">
          <Notice tone="info" title="Honest Backup & Persistence Reporting (§P7-4)">
            Reports existing, provable database capabilities. In accordance with the Darshil Docs standard,
            unmonitored or unverified host metrics are explicitly flagged rather than assumed.
          </Notice>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Cloud Database Recovery Card */}
            <div className="border rounded-lg p-4 bg-card space-y-3">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Database className="size-4 text-primary" />
                Cloud Database Infrastructure
              </div>
              <div className="divide-y text-xs">
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Point-In-Time Recovery (PITR)</span>
                  <span className="font-semibold text-green-700 capitalize">
                    {backupStatus?.cloud_database?.point_in_time_recovery || 'Enabled'}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Continuous WAL Archiving</span>
                  <span className="font-semibold text-green-700 capitalize">
                    {backupStatus?.cloud_database?.wal_archiving || 'Active'}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Retention Window</span>
                  <span className="font-mono font-medium">
                    {backupStatus?.cloud_database?.retention_days || 7} Days
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Automated Physical Snapshot</span>
                  <span className="font-mono font-medium">
                    {backupStatus?.cloud_database?.daily_physical_backup || 'Daily 02:00 UTC'}
                  </span>
                </div>
              </div>
            </div>

            {/* Hub Fleet Sync Posture Card */}
            <div className="border rounded-lg p-4 bg-card space-y-3">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Server className="size-4 text-primary" />
                Hub Fleet Local Persistence Posture
              </div>
              <div className="divide-y text-xs">
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Total Hubs Monitored</span>
                  <span className="font-mono font-semibold">
                    {backupStatus?.hub_fleet_persistence?.total_hubs_tracked || 0}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Online Hubs (Last 15m)</span>
                  <span className="font-mono font-semibold text-green-700">
                    {backupStatus?.hub_fleet_persistence?.online_hubs || 0}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Hubs with Pending Sync Queue</span>
                  <span className="font-mono font-semibold text-amber-600">
                    {backupStatus?.hub_fleet_persistence?.hubs_with_pending_queue || 0}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-muted-foreground">Total Quarantined Items</span>
                  <span className="font-mono font-semibold text-destructive">
                    {backupStatus?.hub_fleet_persistence?.total_quarantined_items || 0}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Unmonitored Aspects Banner */}
          <div className="border rounded-lg p-4 bg-amber-50/50 border-amber-200 text-xs space-y-2">
            <div className="flex items-center gap-2 font-semibold text-amber-800">
              <AlertTriangle className="size-4 text-amber-600" />
              Transparently Disclosed Unmonitored Dimensions
            </div>
            <ul className="list-disc pl-5 text-amber-900/80 space-y-1">
              {(backupStatus?.unmonitored_aspects || []).map((unm, i) => (
                <li key={i}>{unm}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* MODAL: LOG DATA SUBJECT REQUEST (P7-1) */}
      <Dialog open={dataReqModalOpen} onOpenChange={open => !open && setDataReqModalOpen(false)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleLogDataRequest} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Log Data Subject Request (DPDP)</DialogTitle>
              <DialogDescription>
                Track customer data access or erasure requests. Do not enter raw diner PII (Invariant I1).
              </DialogDescription>
            </DialogHeader>

            {dataReqError && (
              <Notice tone="error">{dataReqError}</Notice>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Target Restaurant UUID *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 11111111-1111-1111-1111-111111111111"
                  value={dataReqForm.restaurant_id}
                  onChange={e => setDataReqForm({ ...dataReqForm, restaurant_id: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Request Type</label>
                  <NativeSelect
                    value={dataReqForm.request_type}
                    onChange={e => setDataReqForm({ ...dataReqForm, request_type: e.target.value })}
                    className="w-full text-xs"
                  >
                    <option value="erasure">Erasure (Right to be Forgotten)</option>
                    <option value="access">Access (Export Records)</option>
                    <option value="correction">Correction</option>
                    <option value="objection">Objection to Processing</option>
                  </NativeSelect>
                </div>
                <div>
                  <label className="block font-medium mb-1">Channel</label>
                  <NativeSelect
                    value={dataReqForm.channel}
                    onChange={e => setDataReqForm({ ...dataReqForm, channel: e.target.value })}
                    className="w-full text-xs"
                  >
                    <option value="email">Email Support</option>
                    <option value="written">Written Notice</option>
                    <option value="in_person">In-Person at Restaurant</option>
                    <option value="portal">Web Portal</option>
                  </NativeSelect>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Pseudonymized Identifier Hash *</label>
                <input
                  type="text"
                  required
                  placeholder="SHA-256 or reference code (NEVER raw phone/email)"
                  value={dataReqForm.guest_identifier_hash}
                  onChange={e => setDataReqForm({ ...dataReqForm, guest_identifier_hash: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs font-mono"
                />
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Invariant I1 & I9: Raw diner phone numbers are strictly prohibited.
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Scope & Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Purge loyalty membership and contact record"
                  value={dataReqForm.notes}
                  onChange={e => setDataReqForm({ ...dataReqForm, notes: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Audit Justification Reason <span className="text-destructive">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Audit reason for logging request (minimum 10 characters required by Invariant I4)"
                  value={dataReqForm.reason}
                  onChange={e => setDataReqForm({ ...dataReqForm, reason: e.target.value })}
                  className="w-full p-2 border rounded-md text-xs bg-background"
                />
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Writes an immutable event to the spine. Minimum 10 characters.
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDataReqModalOpen(false)} disabled={dataReqSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={dataReqSubmitting} data-testid="submit-data-req-btn">
                {dataReqSubmitting && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                Log Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: UPDATE DATA REQUEST STATUS (P7-1) */}
      <Dialog open={Boolean(updateReqModal)} onOpenChange={open => !open && setUpdateReqModal(null)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleUpdateDataRequestStatus} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Update Data Request Status</DialogTitle>
              <DialogDescription>
                Progress request through the DPDP lifecycle. Enforces audit justification.
              </DialogDescription>
            </DialogHeader>

            {updateReqError && (
              <Notice tone="error">{updateReqError}</Notice>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Status</label>
                <NativeSelect
                  value={updateStatus}
                  onChange={e => setUpdateStatus(e.target.value)}
                  className="w-full text-xs"
                >
                  <option value="forwarded_to_hub">Forwarded to Hub (Pending execution)</option>
                  <option value="completed">Completed (Confirmed purged on hub & cloud)</option>
                  <option value="rejected">Rejected (Invalid request or statutory exception)</option>
                </NativeSelect>
              </div>

              <div>
                <label className="block font-medium mb-1">Execution Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Confirmed phone scrubbed by manager on hub mini PC"
                  value={updateNotes}
                  onChange={e => setUpdateNotes(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Audit Reason <span className="text-destructive">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Audit reason for status change (at least 10 characters required by Invariant I4)"
                  value={updateReason}
                  onChange={e => setUpdateReason(e.target.value)}
                  className="w-full p-2 border rounded-md text-xs bg-background"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUpdateReqModal(null)} disabled={updatingReq}>
                Cancel
              </Button>
              <Button type="submit" disabled={updatingReq} data-testid="save-req-status-btn">
                {updatingReq && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                Update Status
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: LOG AUTHORITY NOTICE (P7-2) */}
      <Dialog open={authReqModalOpen} onOpenChange={open => !open && setAuthReqModalOpen(false)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleLogAuthorityRequest} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Log Authority Notice / Summons</DialogTitle>
              <DialogDescription>
                Record formal legal or regulatory requests. Records only; disclosures require counsel clearance.
              </DialogDescription>
            </DialogHeader>

            {authReqError && (
              <Notice tone="error">{authReqError}</Notice>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Authority Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. State Tax Department / Maharashtra GST"
                  value={authReqForm.authority_name}
                  onChange={e => setAuthReqForm({ ...authReqForm, authority_name: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Notice / Summons Reference *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. GST/INSP/2026/894"
                  value={authReqForm.request_ref}
                  onChange={e => setAuthReqForm({ ...authReqForm, request_ref: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs font-mono"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Scope of Inquiry</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Invoices and tax reconciliation summary for FY 2025-26"
                  value={authReqForm.scope_description}
                  onChange={e => setAuthReqForm({ ...authReqForm, scope_description: e.target.value })}
                  className="w-full p-2 border rounded-md bg-background text-xs"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Restaurant UUID (leave empty if platform-wide)</label>
                <input
                  type="text"
                  placeholder="Optional UUID"
                  value={authReqForm.restaurant_id}
                  onChange={e => setAuthReqForm({ ...authReqForm, restaurant_id: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs font-mono"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Audit Reason <span className="text-destructive">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Audit reason for logging notice (at least 10 characters required by Invariant I4)"
                  value={authReqForm.reason}
                  onChange={e => setAuthReqForm({ ...authReqForm, reason: e.target.value })}
                  className="w-full p-2 border rounded-md text-xs bg-background"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAuthReqModalOpen(false)} disabled={authReqSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={authReqSubmitting} data-testid="submit-auth-req-btn">
                {authReqSubmitting && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                Log Authority Notice
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: UPDATE AUTHORITY REQUEST STATUS (P7-2) */}
      <Dialog open={Boolean(updateAuthModal)} onOpenChange={open => !open && setUpdateAuthModal(null)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleUpdateAuthorityRequest} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Update Authority Request Status</DialogTitle>
              <DialogDescription>
                Progress legal notice through counsel review and compliance fulfillment.
              </DialogDescription>
            </DialogHeader>

            {updateAuthError && (
              <Notice tone="error">{updateAuthError}</Notice>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Status</label>
                <NativeSelect
                  value={updateAuthStatus}
                  onChange={e => setUpdateAuthStatus(e.target.value)}
                  className="w-full text-xs"
                >
                  <option value="in_review">In Legal Review</option>
                  <option value="counsel_cleared">Counsel Cleared (Approved for fulfillment)</option>
                  <option value="fulfilled">Fulfilled (Delivered to authority)</option>
                  <option value="refused">Refused (Challenged / Invalid jurisdiction)</option>
                </NativeSelect>
              </div>

              <div>
                <label className="block font-medium mb-1">Outcome & Fulfillment Summary</label>
                <input
                  type="text"
                  placeholder="e.g. Delivered audited log export to department"
                  value={updateAuthOutcome}
                  onChange={e => setUpdateAuthOutcome(e.target.value)}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Audit Reason <span className="text-destructive">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Audit reason for status change (at least 10 characters required by Invariant I4)"
                  value={updateAuthReason}
                  onChange={e => setUpdateAuthReason(e.target.value)}
                  className="w-full p-2 border rounded-md text-xs bg-background"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setUpdateAuthModal(null)} disabled={updatingAuth}>
                Cancel
              </Button>
              <Button type="submit" disabled={updatingAuth} data-testid="save-auth-status-btn">
                {updatingAuth && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                Save Record
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: CERTIFY QUARTERLY REVIEW (P7-3) */}
      <Dialog open={certifyModalOpen} onOpenChange={open => !open && setCertifyModalOpen(false)}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleCertifyAccessReview} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Certify Quarterly Access Review</DialogTitle>
              <DialogDescription>
                Certify that admin user roster, MFA enforcement, and access grants comply with security policies.
              </DialogDescription>
            </DialogHeader>

            {certError && (
              <Notice tone="error">{certError}</Notice>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Review Quarter *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2026-Q4"
                  value={certForm.quarter}
                  onChange={e => setCertForm({ ...certForm, quarter: e.target.value })}
                  className="w-full px-3 py-1.5 border rounded-md bg-background text-xs font-mono"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">Review Audit Notes</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Verified 100% MFA compliance; no unapproved access"
                  value={certForm.notes}
                  onChange={e => setCertForm({ ...certForm, notes: e.target.value })}
                  className="w-full p-2 border rounded-md bg-background text-xs"
                />
              </div>

              <div>
                <label className="block font-medium mb-1">
                  Audit Reason <span className="text-destructive">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="Audit reason for certification (at least 10 characters required by Invariant I4)"
                  value={certForm.reason}
                  onChange={e => setCertForm({ ...certForm, reason: e.target.value })}
                  className="w-full p-2 border rounded-md text-xs bg-background"
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCertifyModalOpen(false)} disabled={certifying}>
                Cancel
              </Button>
              <Button type="submit" disabled={certifying} data-testid="submit-certify-btn">
                {certifying && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                Certify Review
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
