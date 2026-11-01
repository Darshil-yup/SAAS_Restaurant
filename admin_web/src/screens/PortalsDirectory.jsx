import React, { useState, useEffect } from 'react';
import {
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
  ChefHat,
  LayoutDashboard,
  Utensils,
  Smartphone,
  Calendar,
  Laptop,
  Flame,
  Salad,
  Wine,
  Activity,
  Globe,
  Settings,
  Sparkles,
  Info
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/admin/ui';

const STORAGE_KEY = 'kullina_hub_target';

export function PortalsDirectory({ clock, timeZone }) {
  const [hubHost, setHubHost] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || 'http://localhost:4000';
    } catch {
      return 'http://localhost:4000';
    }
  });

  const [copiedKey, setCopiedKey] = useState(null);
  const [activeCategory, setActiveCategory] = useState('all');
  const [selectedTable, setSelectedTable] = useState('T1');

  const updateHubHost = (val) => {
    const trimmed = val.trim().replace(/\/+$/, '');
    setHubHost(trimmed);
    try {
      localStorage.setItem(STORAGE_KEY, trimmed);
    } catch {
      // storage unavailable
    }
  };

  const copyUrl = async (key, url) => {
    try {
      const cb = (typeof navigator !== 'undefined' && navigator.clipboard) || (typeof window !== 'undefined' && window.navigator?.clipboard);
      if (cb?.writeText) {
        await cb.writeText(url);
      }
    } catch {
      // clipboard fallback
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const cleanHost = hubHost || 'http://localhost:4000';

  const portals = [
    // Tier 1: Executive & Cloud Fleet Control
    {
      id: 'super-admin',
      name: 'Super Admin Console',
      category: 'executive',
      persona: 'Founders & Super Administrators',
      badge: 'TOTP MFA · Invariant I4 Spine',
      badgeTone: 'purple',
      icon: ShieldCheck,
      path: '/',
      url: window.location.origin,
      description: 'Master platform management: tenant provisioning, billing overrides, DPDP compliance desk, tamper-evident audit logs, and global fleet health.',
      boundary: 'Multi-tenant control plane. Dedicated role kullina_admin with default-deny RPCs. Never touches operational dining data (Invariant I1).'
    },
    {
      id: 'ops-console',
      name: 'SaaS Fleet Operator Console',
      category: 'executive',
      persona: 'SaaS Operations & Fleet Engineers',
      badge: 'Operator Role · Read-Only',
      badgeTone: 'blue',
      icon: Globe,
      path: '/ops',
      url: `${cleanHost}/ops`,
      description: 'Fleet-wide monitoring across every restaurant tenant: active subscription states, hub heartbeats, sync backlogs, and attention flags.',
      boundary: 'Read-only SaaS telemetry. Protected by OPS_TOKEN or authenticated operator session. Never bypasses database RLS.'
    },
    {
      id: 'owner-view',
      name: 'Owner Remote Analytics Portal',
      category: 'executive',
      persona: 'Restaurant Owner & GM',
      badge: 'Cloud Sync · Executive Metrics',
      badgeTone: 'green',
      icon: Activity,
      path: '/owner',
      url: `${cleanHost}/owner`,
      description: 'High-level business intelligence: gross sales, real-time table turnover, food cost percentages, inventory margins, and daily reconciliation.',
      boundary: 'Cloud-synced aggregate views. Accessible remotely from desktop or tablet with owner-scoped credentials.'
    },

    // Tier 2: Kitchen & In-Store Production Hub
    {
      id: 'kds',
      name: 'Kitchen Hub Display (KDS)',
      category: 'kitchen',
      persona: 'Head Chef & Kitchen Line Leads',
      badge: 'Sub-1s LAN WebSocket · Live Tickets',
      badgeTone: 'amber',
      icon: ChefHat,
      path: '/',
      url: `${cleanHost}/`,
      description: 'Real-time kitchen order display: live KOT tickets, course firing (Mains/Starters), dish checklist clearance, and waiter device pairing QR.',
      boundary: 'Local Hub network authority. Communicates over authenticated LAN WebSocket with sub-5ms order delivery benchmark.'
    },
    {
      id: 'dashboard',
      name: 'Live Operations Dashboard',
      category: 'kitchen',
      persona: 'Floor Manager & Shift Supervisor',
      badge: 'LAN Hub Live · Real-Time Grid',
      badgeTone: 'green',
      icon: LayoutDashboard,
      path: '/dashboard',
      url: `${cleanHost}/dashboard`,
      description: 'Floor command view: live sales total, kitchen ticket counter, T1–T12 visual table grid, bill preview, and offline cloud sync queue.',
      boundary: 'Direct LAN polling and live WebSocket stream from Hub Server port 4000.'
    },
    {
      id: 'station',
      name: 'Station Screens (KDS Sub-Boards)',
      category: 'kitchen',
      persona: 'Line Cooks (Hot Line, Cold Prep, Bar)',
      badge: 'Multi-Station Routing',
      badgeTone: 'amber',
      icon: Flame,
      path: '/station',
      url: `${cleanHost}/station`,
      subLinks: [
        { name: 'Station Chooser', path: '/station', icon: Utensils },
        { name: 'Hot Line', path: '/station/hot', icon: Flame },
        { name: 'Cold Prep', path: '/station/cold', icon: Salad },
        { name: 'Bar & Drinks', path: '/station/bar', icon: Wine },
      ],
      description: 'Dedicated touchscreens mounted at preparation stations. Filtered automatically to show only items assigned to that station.',
      boundary: 'Station tablets carry enrolled device tokens. Each station marks its items ready independently.'
    },
    {
      id: 'reception-admin',
      name: 'Reception Admin Console',
      category: 'kitchen',
      persona: 'Receptionist & Front Desk Cashier',
      badge: 'Reception Loopback Restricted',
      badgeTone: 'red',
      icon: Laptop,
      path: '/admin',
      url: `${cleanHost}/admin`,
      description: 'In-store configuration hub: digital menu editing, 86ing dishes, table floorplan editor, bookings & waitlist, billing settlements, staff PINs, and ESC/POS thermal printers.',
      boundary: 'Strict reception-only access: allowed from the Hub machine loopback or via enrolled front-desk device tokens.'
    },

    // Tier 3: Floor Staff Service
    {
      id: 'waiter',
      name: 'Waiter Mobile App (PWA)',
      category: 'staff',
      persona: 'Floor Waiters & Captains',
      badge: 'PWA · PIN Authentication',
      badgeTone: 'blue',
      icon: Smartphone,
      path: '/waiter',
      url: `${cleanHost}/waiter`,
      credentials: [
        { name: 'Vikram (W1)', pin: '1111' },
        { name: 'Sanjay (W2)', pin: '2222' },
        { name: 'Priya (W3)', pin: '3333' }
      ],
      description: 'Mobile ordering handheld: table selection, menu browsing with search and modifiers, KOT firing, order modifications, and ticket status.',
      boundary: 'Enrolled via QR code on the kitchen KDS screen. Secured by 4-digit waiter staff PINs.'
    },

    // Tier 4: Guest & Diner Experience
    {
      id: 'diner',
      name: 'Diner Table QR Menu & Ordering',
      category: 'diner',
      persona: 'Dining Guests (In-Store)',
      badge: 'Table QR Scoped · Public',
      badgeTone: 'green',
      icon: Utensils,
      path: `/diner?t=${selectedTable}`,
      url: `${cleanHost}/diner?t=${selectedTable}`,
      hasTablePicker: true,
      description: 'Self-ordering guest digital menu scanned from table QR code: category navigation, dietary tags, customization variants, and instant basket checkout.',
      boundary: 'Public dining endpoint. Bound to specific table ID via query parameter. Hub rate-limited and fraud protected.'
    },
    {
      id: 'reserve',
      name: 'Online Table Reservations',
      category: 'diner',
      persona: 'Prospective Diners (Online Booking)',
      badge: 'Public Web Guest Flow',
      badgeTone: 'blue',
      icon: Calendar,
      path: '/reserve',
      url: `${cleanHost}/reserve`,
      description: 'Public online reservation widget: date and time slot selection, guest party size, contact verification, and automated confirmation.',
      boundary: 'Public guest endpoint with spam protection, rate limiting, and automated kitchen capacity availability checks.'
    }
  ];

  const filteredPortals = activeCategory === 'all'
    ? portals
    : portals.filter(p => p.category === activeCategory);

  const categories = [
    { id: 'all', label: `All Surfaces (${portals.length})` },
    { id: 'executive', label: 'Executive & Fleet (3)' },
    { id: 'kitchen', label: 'Kitchen & Hub (4)' },
    { id: 'staff', label: 'Floor Staff (1)' },
    { id: 'diner', label: 'Diner & Public (2)' }
  ];

  const presets = [
    { label: 'Local Hub (:4000)', host: 'http://localhost:4000' },
    { label: 'LAN IP (:4000)', host: 'http://192.168.31.156:4000' },
    { label: 'Dev Server (:3000)', host: 'http://localhost:3000' },
    { label: 'Operator (:4500)', host: 'http://localhost:4500' }
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header Card */}
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-xs">
              <Sparkles className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="typography-heading-lg font-bold">Unified SaaS Application Hub</h2>
              <p className="text-sm text-muted-foreground">
                Centralized master directory for every portal, station, and operational surface in the Kullina restaurant ecosystem.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/30 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-700 dark:text-green-300">
              <span className="size-2 rounded-full bg-green-500 animate-pulse" />
              SaaS Control Plane Active
            </span>
          </div>
        </div>

        {/* Target Hub Endpoint Selector */}
        <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-muted/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="hub-target-input" className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Settings className="size-3.5" aria-hidden="true" /> Target Restaurant Hub Host
            </label>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Presets:</span>
              {presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => updateHubHost(preset.host)}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors ${cleanHost === preset.host ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'bg-background hover:bg-muted text-foreground border border-border'}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <input
              id="hub-target-input"
              type="text"
              value={hubHost}
              onChange={(e) => updateHubHost(e.target.value)}
              placeholder="http://localhost:4000 or http://<lan-ip>:4000"
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm font-mono shadow-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        {/* Category Filters */}
        <div className="flex flex-wrap gap-2 pt-1 border-t border-border/60">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${activeCategory === cat.id ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow-xs' : 'bg-secondary/70 text-secondary-foreground hover:bg-secondary'}`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Directory Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredPortals.map((portal) => {
          const Icon = portal.icon;
          const isCopied = copiedKey === portal.id;

          const badgeClasses = {
            purple: 'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300',
            blue: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
            green: 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300',
            amber: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
            red: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          }[portal.badgeTone] || 'border-border bg-muted text-muted-foreground';

          return (
            <div
              key={portal.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-xs hover:border-[var(--color-primary)]/40 transition-all gap-4"
            >
              <div className="flex flex-col gap-3">
                {/* Header row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                      <Icon className="size-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="typography-heading-sm font-semibold">{portal.name}</h3>
                      <p className="text-xs text-muted-foreground">{portal.persona}</p>
                    </div>
                  </div>
                  <span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeClasses}`}>
                    {portal.badge}
                  </span>
                </div>

                {/* Description */}
                <p className="text-sm text-foreground/90 leading-relaxed">
                  {portal.description}
                </p>

                {/* Table Picker if applicable */}
                {portal.hasTablePicker && (
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 p-2.5">
                    <span className="text-xs font-semibold text-muted-foreground">Select Table:</span>
                    <div className="flex flex-wrap gap-1">
                      {['T1', 'T2', 'T3', 'T4', 'T5', 'T8', 'T10', 'T12'].map((tbl) => (
                        <button
                          key={tbl}
                          type="button"
                          onClick={() => setSelectedTable(tbl)}
                          className={`rounded px-2 py-0.5 text-xs font-mono font-medium transition-colors ${selectedTable === tbl ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'bg-background hover:bg-muted text-foreground border border-border'}`}
                        >
                          {tbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sub-links for stations */}
                {portal.subLinks && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {portal.subLinks.map((sub) => {
                      const SubIcon = sub.icon;
                      const subUrl = `${cleanHost}${sub.path}`;
                      return (
                        <a
                          key={sub.name}
                          href={subUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/50 px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        >
                          <SubIcon className="size-3.5" aria-hidden="true" />
                          {sub.name}
                        </a>
                      );
                    })}
                  </div>
                )}

                {/* Waiter demo credentials */}
                {portal.credentials && (
                  <div className="flex flex-col gap-1 rounded-lg border border-border/80 bg-muted/40 p-2.5 text-xs">
                    <span className="font-semibold text-muted-foreground">Demo Waiter PINs:</span>
                    <div className="flex flex-wrap gap-3 font-mono">
                      {portal.credentials.map((c) => (
                        <span key={c.name} className="inline-flex items-center gap-1">
                          <span className="font-sans text-muted-foreground">{c.name}:</span>
                          <strong className="rounded bg-background px-1.5 py-0.5 border border-border">{c.pin}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Boundary notice */}
                <div className="flex items-start gap-2 rounded-md bg-muted/30 p-2 text-xs text-muted-foreground">
                  <Info className="size-3.5 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                  <span>{portal.boundary}</span>
                </div>
              </div>

              {/* Action and link bar */}
              <div className="flex flex-col gap-2 pt-3 border-t border-border">
                <div className="flex items-center justify-between gap-2 text-xs font-mono text-muted-foreground truncate bg-muted/50 rounded-md px-2.5 py-1.5">
                  <span className="truncate">{portal.url}</span>
                  <button
                    type="button"
                    aria-label={`Copy link for ${portal.name}`}
                    onClick={() => copyUrl(portal.id, portal.url)}
                    className="inline-flex items-center gap-1 text-xs font-sans text-foreground/80 hover:text-foreground shrink-0 cursor-pointer"
                  >
                    {isCopied ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <a
                    href={portal.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Launch ${portal.name}`}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-[var(--color-on-primary)] shadow-xs hover:opacity-90 transition-opacity"
                  >
                    <span>Launch Portal</span>
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
