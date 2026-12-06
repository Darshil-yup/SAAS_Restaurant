import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  AlertTriangle, ArrowUpRight, ChefHat, Cloud, CloudOff, IndianRupee, Receipt, Smartphone, Utensils
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from 'cn';
import { LiveClock } from '../components/LiveClock';
import { ThemeToggle } from '../components/ThemeToggle';
import { CountUp, EASE, LiveDot, Panel, Reveal } from '../components/dash';
import { fetchCloudDashboardData, subscribeCloudRealtime, isCloudConfigured } from '../services/cloudDataService';
import { hubBase } from '../admin/api';

// The hub's own dashboard: today's takings, the floor, the kitchen queue and the bills cleared, read from the hub
// (or the cloud when the hub is out of reach) and redrawn whenever the hub says something changed.

// The restaurant this browser last saw on its hub, so the cloud copy can stand in when the hub is out of reach. Never a guess:
// a browser that has not seen its hub yet reads no restaurant at all.
const RESTAURANT_KEY = 'kullina_dashboard_restaurant';
const knownRestaurant = () => { try { return localStorage.getItem(RESTAURANT_KEY) || null; } catch { return null; } };
const rememberRestaurant = id => { try { localStorage.setItem(RESTAURANT_KEY, id); } catch { /* storage blocked: it is only a fallback */ } };

const rupees = n => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

const TABLE_STATES = {
  available: { label: 'Open', tone: 'green' },
  occupied: { label: 'Seated', tone: 'amber' },
  kot: { label: 'In kitchen', tone: 'amber' },
  ready: { label: 'Bill ready', tone: 'blue' }
};

const toneStyle = tone => ({
  background: `var(--status-${tone}-bg)`, color: `var(--status-${tone}-text)`, borderColor: `var(--status-${tone}-border)`
});

function Pill({ tone, children, className }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap', className)} style={toneStyle(tone)}>
      {children}
    </span>
  );
}

/** "12 min", "3 h 5 min", or "over a day" for how long a ticket has been open. */
function age(iso, now) {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return 'over a day';
}

const clock = iso => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');

/** Takings per hour of the day, from the hours bills were cleared (at least six bars, so a quiet morning still reads as a chart). */
function byHour(tickets) {
  const sums = new Map();
  for (const t of tickets) {
    const at = new Date(t.updated_at || t.created_at);
    if (Number.isNaN(at.getTime())) continue;
    const h = at.getHours();
    sums.set(h, (sums.get(h) || 0) + (Number(t.total_amount) || 0));
  }
  if (!sums.size) return [];
  let lo = Math.min(...sums.keys());
  let hi = Math.max(...sums.keys());
  while (hi - lo < 5) { if (lo > 0) lo -= 1; else hi += 1; }
  return Array.from({ length: hi - lo + 1 }, (_, i) => ({ hour: lo + i, total: sums.get(lo + i) || 0 }));
}

const hourLabel = h => `${((h + 11) % 12) + 1}${h < 12 ? 'a' : 'p'}`;

// ─── Pieces ─────────────────────────────────────────────────────────────────

function TopBar({ name, mode, err, hub, devices }) {
  const live = mode === 'lan';
  const status = mode === 'lan' ? ['green', 'Hub live'] : mode === 'cloud' ? ['blue', 'Cloud copy'] : err ? ['rust', 'Offline'] : ['amber', 'Connecting'];
  const links = [['Dashboard', null], ['Reception', `${hub}/admin`], ['Kitchen display', `${hub}/`]];
  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-card/85 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/logos/Logo-Default.svg" alt="Kullina" className="h-6 w-auto dark:hidden" />
          <img src="/logos/Logo-White.svg" alt="Kullina" className="hidden h-6 w-auto dark:block" />
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
          <span className="truncate font-heading text-base font-semibold">{name}</span>
        </div>

        <nav aria-label="Consoles" className="order-3 flex w-full items-center gap-1 overflow-x-auto rounded-full bg-secondary p-1 lg:order-none lg:w-auto">
          {links.map(([label, href]) => href ? (
            <a key={label} href={href} className="inline-flex h-9 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground transition-shadow hover:bg-card hover:shadow-[var(--shadow-card)]">
              {label}
            </a>
          ) : (
            <span key={label} aria-current="page" className="inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap" style={{ background: 'var(--segment-bg, #303841)', color: 'var(--segment-fg, #fff)' }}>
              {label}
            </span>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <span className="inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold" style={toneStyle(status[0])}>
            <LiveDot tone="currentColor" live={live} />
            {status[1]}
          </span>
          <span className="hidden h-9 items-center gap-2 rounded-full border border-border px-3 text-xs text-muted-foreground md:inline-flex" title="Waiter handsets and screens connected to the hub">
            <Smartphone className="size-3.5" aria-hidden="true" />
            <span className="font-semibold text-foreground tabular-nums">{devices}</span> devices
          </span>
          <div className="hidden sm:block"><LiveClock /></div>
          <ThemeToggle className="size-9 rounded-full" />
        </div>
      </div>
    </header>
  );
}

function Hero({ total, bills, hub }) {
  const average = bills ? total / bills : 0;
  return (
    <div className="relative h-full overflow-hidden rounded-[14px] p-6 text-white" style={{ background: 'var(--brand-dark, #303841)' }}>
      {/* Decoration: two soft rings, the brand red and the teal. */}
      <svg className="pointer-events-none absolute -right-16 -top-20 size-80 opacity-60" viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="90" fill="none" style={{ stroke: 'var(--brand-red, #ff5722)' }} strokeOpacity="0.55" strokeWidth="1" />
        <circle cx="100" cy="100" r="62" fill="none" style={{ stroke: 'var(--color-luxe, #76abae)' }} strokeOpacity="0.5" strokeWidth="1" />
        <circle cx="38" cy="148" r="4" style={{ fill: 'var(--brand-red, #ff5722)' }} />
        <circle cx="158" cy="60" r="2.5" fill="#fff" />
      </svg>
      <div className="relative flex h-full flex-col gap-6">
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 px-3 py-1 text-xs font-medium text-white/85">
          <LiveDot tone="var(--brand-red, #ff5722)" /> Today so far
        </span>
        <div>
          <p className="text-sm text-white/70">Takings from cleared bills</p>
          <p className="mt-1 font-heading text-5xl font-bold tracking-tight sm:text-6xl">
            <CountUp value={total} format={rupees} duration={0.9} />
          </p>
          <p className="mt-2 text-sm text-white/70">
            <CountUp value={bills} /> bills · average <span className="font-semibold text-white">{rupees(average)}</span>
          </p>
        </div>
        <a
          href={`${hub}/admin#sales`}
          className="mt-auto inline-flex h-10 w-fit items-center gap-2 rounded-full bg-white pl-4 pr-1.5 text-sm font-semibold text-[#222] transition-shadow hover:shadow-[0_0_0_4px_rgba(255,255,255,0.15)]"
        >
          See sales
          <span className="flex size-7 items-center justify-center rounded-full" style={{ background: 'var(--brand-red, #ff5722)', color: '#fff' }}>
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </span>
        </a>
      </div>
    </div>
  );
}

function OccupancyRing({ seated, total }) {
  const reduce = useReducedMotion();
  const share = total ? seated / total : 0;
  const r = 52;
  return (
    <Panel lift className="flex h-full flex-col p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-heading text-base font-semibold">Floor</h2>
        <span className="text-xs text-muted-foreground">{total} tables</span>
      </div>
      <div className="relative mx-auto my-4 size-36">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`${seated} of ${total} tables seated`}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--secondary)" strokeWidth="10" />
          <motion.circle
            cx="60" cy="60" r={r} fill="none" stroke="var(--primary)" strokeWidth="10" strokeLinecap="round"
            initial={{ pathLength: reduce ? share : 0 }}
            animate={{ pathLength: share }}
            transition={{ duration: reduce ? 0 : 0.9, ease: EASE }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-heading text-3xl font-bold"><CountUp value={Math.round(share * 100)} />%</span>
          <span className="text-xs text-muted-foreground">seated</span>
        </div>
      </div>
      <p className="mt-auto text-center text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">{seated}</span> seated · <span className="font-semibold text-foreground">{total - seated}</span> open
      </p>
    </Panel>
  );
}

function HourChart({ tickets }) {
  const reduce = useReducedMotion();
  const bars = byHour(tickets);
  const max = Math.max(1, ...bars.map(b => b.total));
  const peak = bars.reduce((best, b) => (b.total > (best?.total ?? -1) ? b : best), null);
  return (
    <Panel lift className="flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-base font-semibold">Takings by hour</h2>
          <p className="text-xs text-muted-foreground">{peak ? `Busiest at ${hourLabel(peak.hour)}m` : 'No bills cleared yet'}</p>
        </div>
        {peak && <span className="font-heading text-2xl font-bold">{rupees(peak.total)}</span>}
      </div>
      {bars.length === 0 ? (
        <div className="mt-4 flex flex-1 items-center justify-center rounded-[10px] border border-dashed border-border text-sm text-muted-foreground">
          The chart fills in as bills are cleared.
        </div>
      ) : (
        <div className="mt-8 flex min-h-36 flex-1 items-end gap-1.5 sm:gap-2" role="img" aria-label={`Takings by hour; busiest hour ${hourLabel(peak.hour)}m with ${rupees(peak.total)}`}>
          {bars.map((b, i) => {
            const isPeak = b === peak;
            return (
              <div key={b.hour} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                <div className="relative flex w-full flex-1 items-end">
                  <motion.div
                    className="relative w-full rounded-[8px]"
                    style={{
                      height: `${Math.max(4, (b.total / max) * 100)}%`,
                      transformOrigin: 'bottom',
                      background: isPeak ? 'var(--primary)' : 'color-mix(in srgb, var(--primary) 16%, transparent)'
                    }}
                    initial={{ scaleY: reduce ? 1 : 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: reduce ? 0 : 0.5, delay: reduce ? 0 : 0.15 + i * 0.03, ease: EASE }}
                  />
                </div>
                <span className={cn('text-[10px] tabular-nums', isPeak ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{hourLabel(b.hour)}</span>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function Stat({ icon: Icon, label, children, foot, accent = 'var(--primary)' }) {
  return (
    <Panel lift className="flex h-full flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="flex size-9 items-center justify-center rounded-full" style={{ background: `color-mix(in srgb, ${accent} 12%, transparent)`, color: accent }}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div className="font-heading text-3xl font-bold tracking-tight">{children}</div>
      {foot && <div className="mt-auto text-xs text-muted-foreground">{foot}</div>}
    </Panel>
  );
}

/** A two-part bar: cooking and ready. */
function KitchenSplit({ cooking, ready }) {
  const total = cooking + ready;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-2 w-full gap-1 overflow-hidden rounded-full">
        {total === 0 ? <span className="h-full w-full rounded-full bg-secondary" /> : (
          <>
            {cooking > 0 && <span className="h-full rounded-full" style={{ flex: cooking, background: 'var(--status-amber-text)' }} />}
            {ready > 0 && <span className="h-full rounded-full" style={{ flex: ready, background: 'var(--status-blue-text)' }} />}
          </>
        )}
      </div>
      <div className="flex gap-4">
        <span>{cooking} cooking</span><span>{ready} ready</span>
      </div>
    </div>
  );
}

function FloorGrid({ tables, stats }) {
  return (
    <Panel className="h-full p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold">Live floor</h2>
        <div className="flex flex-wrap gap-2">
          <Pill tone="green">{stats.open} open</Pill>
          <Pill tone="amber">{stats.inKitchen} in kitchen</Pill>
          <Pill tone="blue">{stats.billReady} bill ready</Pill>
        </div>
      </div>
      {tables.length === 0 ? (
        <p className="rounded-[10px] border border-dashed border-border py-10 text-center text-sm text-muted-foreground">No tables set up yet.</p>
      ) : (
        <Reveal className="grid gap-3" stagger={0.02}>
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))' }}>
            {tables.map(t => {
              const state = TABLE_STATES[t.status] || { label: t.status, tone: 'green' };
              const busy = t.status !== 'available';
              return (
                <Reveal.Item key={t.id}>
                  <div
                    className="flex h-full flex-col gap-2 rounded-[12px] border p-3 transition-shadow hover:shadow-[var(--shadow-card)]"
                    style={busy
                      ? { background: `var(--status-${state.tone}-bg)`, borderColor: `var(--status-${state.tone}-border)` }
                      : { background: 'var(--card)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-heading text-lg font-bold">{t.name}</span>
                      <span className="size-2 rounded-full" style={{ background: `var(--status-${state.tone}-text)` }} aria-hidden="true" />
                    </div>
                    <span className="text-xs text-muted-foreground">{t.capacity} seats · {t.section}</span>
                    <div className="mt-auto flex items-center justify-between gap-2">
                      <span className="text-xs font-medium" style={{ color: `var(--status-${state.tone}-text)` }}>{state.label}</span>
                      {t.activeOrderTotal > 0 && <span className="text-xs font-semibold tabular-nums">{rupees(t.activeOrderTotal)}</span>}
                    </div>
                  </div>
                </Reveal.Item>
              );
            })}
          </div>
        </Reveal>
      )}
    </Panel>
  );
}

function KitchenQueue({ tickets, now }) {
  return (
    <Panel className="flex h-full flex-col p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-heading text-lg font-semibold">Kitchen queue</h2>
        <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-xs font-semibold tabular-nums">{tickets.length}</span>
      </div>
      {tickets.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-border py-10 text-sm text-muted-foreground">
          <ChefHat className="size-6" aria-hidden="true" /> Nothing cooking right now.
        </div>
      ) : (
        <ul className="-mx-2 flex max-h-[420px] flex-col overflow-y-auto">
          {tickets.map((t, i) => {
            const isReady = t.status === 'ready';
            const items = (t.items || []).reduce((n, it) => n + (Number(it.qty) || 0), 0);
            return (
              <li key={t.id} className={cn('flex items-center gap-3 px-2 py-2.5', i > 0 && 'border-t border-border/60')}>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full font-heading text-sm font-bold" style={toneStyle(isReady ? 'blue' : 'amber')}>
                  {t.table_name}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">#{t.ticket_number} · {items} item{items === 1 ? '' : 's'}</p>
                  <p className="truncate text-xs text-muted-foreground">{t.created_by_waiter || 'Handset'} · {age(t.created_at, now)}</p>
                </div>
                <Pill tone={isReady ? 'blue' : 'amber'}>{isReady ? 'Ready' : 'Cooking'}</Pill>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function BilledTable({ tickets }) {
  const rows = [...tickets].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return (
    <Panel className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="font-heading text-lg font-semibold">Bills cleared</h2>
          <p className="text-xs text-muted-foreground">Newest first</p>
        </div>
        <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-xs font-semibold tabular-nums">{tickets.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-[10px] border border-dashed border-border py-10 text-center text-sm text-muted-foreground">No bills cleared yet today.</p>
      ) : (
        <div className="max-h-[440px] overflow-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-3 font-medium">Bill</th>
                <th className="py-2 pr-3 font-medium">Table</th>
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">Waiter</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(t => (
                <tr key={t.id} className="border-t border-border/60">
                  <td className="py-3 pr-3">
                    <span className="inline-flex items-center gap-2.5 font-medium">
                      <span className="flex size-8 items-center justify-center rounded-full bg-secondary"><Receipt className="size-3.5" aria-hidden="true" /></span>
                      #{t.ticket_number}
                    </span>
                  </td>
                  <td className="py-3 pr-3">{t.table_name}</td>
                  <td className="py-3 pr-3 text-muted-foreground tabular-nums">{clock(t.updated_at)}</td>
                  <td className="py-3 pr-3 text-muted-foreground">{t.created_by_waiter || 'Handset'}</td>
                  <td className="py-3 pr-3"><Pill tone="green"><span className="size-1.5 rounded-full bg-current" aria-hidden="true" />Paid</Pill></td>
                  <td className="py-3 text-right font-semibold tabular-nums">{rupees(t.total_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

export const HubDashboardView = () => {
  // The hub that served this page (or the address set for this browser), as reception finds it: not a fixed port.
  const defaultHub = hubBase();
  const [restaurantId, setRestaurantId] = useState(knownRestaurant);

  const [hubData, setHubData] = useState(null);
  const [connectionMode, setConnectionMode] = useState('connecting'); // 'lan' | 'cloud' | 'disconnected'
  const [lastFetchErr, setLastFetchErr] = useState('');
  const activeModeRef = useRef('connecting');

  const fetchDashboardData = useCallback(async () => {
    try {
      // 1. Attempt LAN Hub Direct Fetch
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${defaultHub}/dashboard-data`, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        setHubData(data);
        setConnectionMode('lan');
        activeModeRef.current = 'lan';
        setLastFetchErr('');
        const id = data?.restaurant?.restaurant_id;
        if (id) { rememberRestaurant(id); setRestaurantId(id); }
        return;
      }
    } catch (lanErr) {
      // LAN unreachable: the cloud copy of the restaurant this browser last saw on its hub, if it has seen one.
      const known = knownRestaurant();
      if (isCloudConfigured() && known) {
        const cloudRes = await fetchCloudDashboardData(known).catch(() => ({ ok: false }));
        if (cloudRes.ok && cloudRes.data) {
          setHubData(cloudRes.data);
          setConnectionMode('cloud');
          activeModeRef.current = 'cloud';
          setLastFetchErr('');
          return;
        }
      }
      setConnectionMode('disconnected');
      activeModeRef.current = 'disconnected';
      setLastFetchErr(isCloudConfigured() && !known
        ? 'Hub out of reach, and this browser has not yet learnt which restaurant it belongs to: open it once on the restaurant\'s network'
        : 'Hub server unreachable & Cloud sync offline');
    }
  }, [defaultHub]);

  useEffect(() => {
    fetchDashboardData();
    const interval = setInterval(fetchDashboardData, 10000);
    return () => clearInterval(interval);
  }, [fetchDashboardData]);

  useEffect(() => {
    const wsHost = defaultHub.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    const wsUrl = `${wsHost}/live`;
    let ws = null;
    let isSubscribed = true;

    const connectWs = () => {
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          console.log(`📊 Dashboard WS /live connected to ${wsUrl}`);
          fetchDashboardData();
        };
        ws.onmessage = (event) => {
          if (!isSubscribed) return;
          try {
            const msg = JSON.parse(event.data);
            if (['NEW_ORDER', 'order_created', 'TICKET_READY', 'order_ready', 'CLEAR_TABLE', 'bill_cleared', 'order_cleared', 'TICKET_CANCELLED', 'SYNC_STATUS_CHANGE', 'TABLE_STATUS_CHANGE'].includes(msg.type)) {
              fetchDashboardData();
            }
          } catch (err) {}
        };
        ws.onclose = () => {
          if (isSubscribed && activeModeRef.current === 'lan') {
            setTimeout(connectWs, 4000);
          }
        };
      } catch (err) {}
    };

    connectWs();

    return () => {
      isSubscribed = false;
      if (ws) ws.close();
    };
  }, [defaultHub, fetchDashboardData]);

  // The cloud's live updates, for this restaurant only, and only once it is known.
  useEffect(() => {
    if (!restaurantId) return undefined;
    return subscribeCloudRealtime(restaurantId, () => {
      if (activeModeRef.current === 'cloud') fetchDashboardData();
    });
  }, [restaurantId, fetchDashboardData]);

  // Ticket ages count on without waiting for the next read.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const restaurant = hubData?.restaurant || {};
  const tables = hubData?.tables || [];
  const activeTickets = hubData?.active_tickets || [];
  const completedTickets = hubData?.completed_tickets || [];
  const syncStatus = hubData?.sync_status || {};
  const runningTotal = hubData?.running_total || 0;
  const connectedDevices = hubData?.connected_devices || 0;

  const tableStats = {
    total: tables.length,
    occupied: tables.filter(t => t.status === 'kot' || t.status === 'ready' || t.status === 'occupied').length,
    inKitchen: tables.filter(t => t.status === 'kot').length,
    billReady: tables.filter(t => t.status === 'ready').length,
    open: tables.filter(t => t.status === 'available').length,
  };
  const cooking = activeTickets.filter(t => t.status === 'in_progress').length;
  const ready = activeTickets.filter(t => t.status === 'ready').length;
  const queued = syncStatus.queued || 0;

  return (
    <div className="flex min-h-screen flex-col bg-secondary text-foreground">
      <TopBar name={restaurant.name || 'Restaurant'} mode={connectionMode} err={lastFetchErr} hub={defaultHub} devices={connectedDevices} />

      {lastFetchErr && (
        <div role="alert" className="mx-auto mt-4 flex w-full max-w-[1400px] px-4 sm:px-8">
          <span className="flex w-full items-center gap-2 rounded-[12px] border px-4 py-3 text-sm" style={toneStyle('rust')}>
            <AlertTriangle className="size-4" aria-hidden="true" /> {lastFetchErr}. Reconnecting…
          </span>
        </div>
      )}
      {(hubData?.uninitialized || hubData?.tables?.uninitialized) && (
        <div role="status" className="mx-auto mt-4 flex w-full max-w-[1400px] px-4 sm:px-8">
          <span className="flex w-full items-center gap-2 rounded-[12px] border px-4 py-3 text-sm" style={toneStyle('amber')}>
            <AlertTriangle className="size-4" aria-hidden="true" /> No menu yet. Connect the hub to the internet to finish setting up.
          </span>
        </div>
      )}

      <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-5 px-4 py-6 sm:px-8">
        <div>
          <p className="text-sm text-muted-foreground">
            {restaurant.pairing_code && <>Pairing code <span className="font-mono font-semibold text-foreground">{restaurant.pairing_code}</span></>}
            {connectionMode === 'cloud' && `${restaurant.pairing_code ? ' · ' : ''}showing the cloud copy`}
          </p>
          <h1 className="font-heading text-3xl font-bold tracking-tight">Service overview</h1>
        </div>

        <Reveal className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-12">
          <Reveal.Item className="md:col-span-2 xl:col-span-5"><Hero total={runningTotal} bills={completedTickets.length} hub={defaultHub} /></Reveal.Item>
          <Reveal.Item className="xl:col-span-3"><OccupancyRing seated={tableStats.occupied} total={tableStats.total} /></Reveal.Item>
          <Reveal.Item className="xl:col-span-4"><HourChart tickets={completedTickets} /></Reveal.Item>
        </Reveal>

        <Reveal className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <Reveal.Item>
            <Stat icon={Utensils} label="Kitchen tickets" accent="var(--status-amber-text)" foot={<KitchenSplit cooking={cooking} ready={ready} />}>
              <CountUp value={activeTickets.length} />
            </Stat>
          </Reveal.Item>
          <Reveal.Item>
            <Stat icon={IndianRupee} label="Average bill" foot={`Across ${completedTickets.length} bills today`}>
              <CountUp value={completedTickets.length ? runningTotal / completedTickets.length : 0} format={rupees} />
            </Stat>
          </Reveal.Item>
          <Reveal.Item>
            <Stat icon={Smartphone} label="Devices on the hub" accent="var(--color-luxe, #76abae)" foot="Waiter handsets and screens">
              <CountUp value={connectedDevices} />
            </Stat>
          </Reveal.Item>
          <Reveal.Item>
            <Stat
              icon={syncStatus.online ? Cloud : CloudOff}
              label="Cloud sync"
              accent={queued > 0 ? 'var(--status-amber-text)' : 'var(--status-green-text)'}
              foot={syncStatus.online ? (queued ? 'Sending to the cloud' : 'Everything is in the cloud') : 'Waiting for internet; kept on the hub'}
            >
              {queued ? <><CountUp value={queued} /> <span className="text-base font-medium text-muted-foreground">queued</span></> : 'Up to date'}
            </Stat>
          </Reveal.Item>
        </Reveal>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="xl:col-span-8"><FloorGrid tables={tables} stats={tableStats} /></div>
          <div className="xl:col-span-4"><KitchenQueue tickets={activeTickets} now={now} /></div>
        </div>

        <BilledTable tickets={completedTickets} />
      </main>
    </div>
  );
};
