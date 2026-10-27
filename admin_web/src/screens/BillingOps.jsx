import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  DollarSign,
  HelpCircle,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Users
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Notice } from '@/admin/ui';
import { asOf } from '../lib/format';

export function BillingOps({ api, clock = () => Date.now(), timeZone, onOpenTenant }) {
  const [metrics, setMetrics] = useState(null);
  const [dunning, setDunning] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [problem, setProblem] = useState(null);
  const [showFormulas, setShowFormulas] = useState(false);

  const fetchBillingData = useCallback(async () => {
    try {
      setProblem(null);
      const [mRes, dRes] = await Promise.all([
        api.billingMetrics(),
        api.dunningQueue({ limit: 50 })
      ]);
      setMetrics(mRes.metrics);
      setDunning(dRes.dunning || []);
    } catch (err) {
      setProblem(err?.message || 'Could not load billing operations data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  useEffect(() => {
    fetchBillingData();
  }, [fetchBillingData]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchBillingData();
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground" data-testid="billing-loading">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        <span>Loading billing operations data…</span>
      </div>
    );
  }

  return (
    <div className="space-y-8" data-testid="billing-ops-view">
      {/* View Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Billing Operations</h2>
          <p className="text-sm text-muted-foreground">
            Revenue metrics, active subscriptions, dunning recovery queue, and statutory compliance.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowFormulas(v => !v)}
            className="h-9 gap-1.5"
          >
            <HelpCircle className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{showFormulas ? 'Hide Formulas' : 'Show Formulas'}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="h-9 gap-1.5"
          >
            <RefreshCw className={refreshing ? 'size-4 animate-spin' : 'size-4'} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {problem && (
        <Notice tone="error" action={<Button variant="outline" size="sm" onClick={handleRefresh}>Try again</Button>}>
          {problem}
        </Notice>
      )}

      {/* Transparent Formulas Explainer */}
      {showFormulas && metrics?.definitions && (
        <div className="rounded-lg border bg-muted/30 p-4 text-sm space-y-2" data-testid="formulas-box">
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Info className="size-4 text-primary" aria-hidden="true" />
            <span>Metric Calculation Definitions & Formulas</span>
          </div>
          <div className="grid gap-2 text-xs text-muted-foreground pt-1 sm:grid-cols-2">
            <div>
              <span className="font-medium text-foreground">MRR (Monthly Recurring Revenue): </span>
              {metrics.definitions.mrr}
            </div>
            <div>
              <span className="font-medium text-foreground">ARR (Annual Run Rate): </span>
              {metrics.definitions.arr}
            </div>
            <div>
              <span className="font-medium text-foreground">30-Day Churn Rate: </span>
              {metrics.definitions.churn_rate}
            </div>
            <div>
              <span className="font-medium text-foreground">Trial Conversion Rate: </span>
              {metrics.definitions.conversion_rate}
            </div>
            <div className="sm:col-span-2">
              <span className="font-medium text-foreground">Dunning Grace Standard: </span>
              {metrics.definitions.dunning_grace_days}
            </div>
          </div>
        </div>
      )}

      {/* Metrics Deck */}
      {metrics && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="metrics-deck">
          {/* MRR Card */}
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">MRR (Monthly)</span>
              <DollarSign className="size-4 text-primary" aria-hidden="true" />
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight">
              ₹{(metrics.mrr_inr || 0).toLocaleString('en-IN')}
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>ARR: ₹{(metrics.arr_inr || 0).toLocaleString('en-IN')}</span>
              <span className="font-medium text-foreground">{metrics.paid_active_count} paying</span>
            </div>
          </div>

          {/* Active vs Comped */}
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Tenant Base</span>
              <Users className="size-4 text-muted-foreground" aria-hidden="true" />
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight">
              {metrics.active_count} <span className="text-sm font-normal text-muted-foreground">active</span>
            </div>
            <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
              <span>{metrics.trialing_count} trialing</span>
              <span>•</span>
              <span>{metrics.comped_count} comped</span>
            </div>
          </div>

          {/* 30-Day Churn Rate */}
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">30-Day Churn</span>
              <AlertTriangle className="size-4 text-amber-500" aria-hidden="true" />
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight">
              {Number(metrics.churn_rate_pct || 0).toFixed(1)}%
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              <span>{metrics.cancelled_count} cancelled • {metrics.suspended_count} suspended</span>
            </div>
          </div>

          {/* Trial Conversion Rate */}
          <div className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Trial Conversion</span>
              <CheckCircle2 className="size-4 text-emerald-500" aria-hidden="true" />
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight">
              {Number(metrics.conversion_rate_pct || 0).toFixed(1)}%
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              <span>Trial to paid conversion rate</span>
            </div>
          </div>
        </div>
      )}

      {/* Dunning Recovery Queue */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold">Dunning Recovery Queue</h3>
            <p className="text-xs text-muted-foreground">
              Tenants in past_due status with pending payment retries and grace window tracking.
            </p>
          </div>
          <Badge variant={dunning.length > 0 ? 'destructive' : 'secondary'}>
            {dunning.length} {dunning.length === 1 ? 'account' : 'accounts'}
          </Badge>
        </div>

        {dunning.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center" data-testid="dunning-empty">
            <CheckCircle2 className="mx-auto size-8 text-emerald-500/80" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium">No accounts in dunning</p>
            <p className="text-xs text-muted-foreground mt-1">
              All active subscriptions are paid and up to date.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border bg-card" data-testid="dunning-table">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/40 font-medium text-muted-foreground">
                <tr>
                  <th className="py-3 px-4">Restaurant</th>
                  <th className="py-3 px-4">Plan</th>
                  <th className="py-3 px-4">Grace Elapsed</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Last Payment Event</th>
                  <th className="py-3 px-4">Recommended Next Action</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {dunning.map(item => (
                  <tr key={item.restaurant_id} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-4 font-medium text-foreground">
                      {item.restaurant_name}
                    </td>
                    <td className="py-3 px-4 uppercase text-[11px] font-semibold text-muted-foreground">
                      {item.plan}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {item.days_in_grace} / {item.grace_period_days} days
                    </td>
                    <td className="py-3 px-4">
                      {item.in_grace ? (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                          In Grace
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                          Grace Expired
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">
                      <span className="font-mono text-[11px]">{item.last_payment_event}</span>
                    </td>
                    <td className="py-3 px-4 text-foreground font-medium">
                      {item.next_action}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">
                      <div>{item.contact_person}</div>
                      <div className="font-mono text-[11px]">{item.contact_phone}</div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1 text-primary hover:text-primary"
                        onClick={() => onOpenTenant?.(item.restaurant_id, item.restaurant_name)}
                      >
                        <span>Inspect</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* GST Invoicing Compliance Gate Card (P5-4 / Gate D5) */}
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-5 dark:border-amber-900/50 dark:bg-amber-950/20" data-testid="gst-gate-card">
        <div className="flex items-start gap-3">
          <ShieldAlert className="size-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                Kullina Statutory GST Invoicing to Restaurants
              </h3>
              <Badge variant="outline" className="text-[10px] border-amber-400 text-amber-800 dark:text-amber-300">
                Blocked on Gate D5
              </Badge>
            </div>
            <p className="text-xs text-amber-900/90 dark:text-amber-300/80 leading-relaxed">
              In accordance with §8 & Gate D5 of the Super Admin specification, generating official GST tax invoices from Kullina to restaurant subscribers is strictly gated on Chartered Accountant (CA) legal clearance. Required statutory parameters:
            </p>
            <ul className="mt-2 list-disc list-inside text-xs text-amber-900/80 dark:text-amber-300/70 space-y-0.5 font-mono">
              <li>Corporate Entity GSTIN & Registered Legal Name</li>
              <li>SAC Classification Code (998313 — Information technology streaming/software hosting)</li>
              <li>Place of Supply Determination (Intra-state CGST+SGST vs Inter-state IGST)</li>
              <li>B2B E-Invoicing Mandate Applicability & QR code generation threshold</li>
              <li>Financial Year Specific Invoice Numbering Series</li>
            </ul>
            <p className="text-[11px] text-amber-800 dark:text-amber-400 font-medium pt-1">
              Safety Invariant: No customer tax invoice generation permitted until CA sign-off is on file.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
