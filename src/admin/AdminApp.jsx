import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen, CalendarDays, ChefHat, CreditCard, LayoutDashboard, LayoutGrid, MessageSquare, Monitor,
  Package, Printer, TrendingUp, Users, Wallet
} from 'lucide-react';
import { MotionConfig, motion } from 'framer-motion';
import { cn } from 'cn';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LiveDot, Panel } from '@/components/dash';
import { explainError, hubBase, hubGet, hubSend } from './api';
import { cloudState } from './lib/cloudStatus';
import { tabFromHash } from './lib/tabs';
import { Notice } from './ui';
import { MenuTab } from './MenuTab';
import { TablesTab } from './TablesTab';
import { CashTab } from './CashTab';
import { SalesTab } from './SalesTab';
import { PrintersTab } from './PrintersTab';
import { KitchenTab } from './KitchenTab';
import { PlanTab } from './PlanTab';
import { FeedbackTab } from './FeedbackTab';
import { InventoryTab } from './InventoryTab';
import { StaffTab } from './StaffTab';
import { BookingsTab } from './BookingsTab';

// The reception laptop's Menu & Tables page. It reads the menu, the table layout and the live table
// states from the hub, hands them to the two tabs, and shows one "Saved on hub" indicator. Every
// write goes through the tabs and is followed by a fresh read, so what is on screen is what the hub has.

function useCatalog() {
  const [menu, setMenu] = useState(null);
  const [layout, setLayout] = useState(null);
  const [live, setLive] = useState(null);
  const [menuError, setMenuError] = useState(null);
  const [layoutError, setLayoutError] = useState(null);
  const [hubName, setHubName] = useState('');

  const loadMenu = useCallback(async () => {
    try {
      const data = await hubGet('/menu');
      setMenu(data);
      setMenuError(null);
      return data;
    } catch (error) {
      setMenuError(error);
      return null;
    }
  }, []);

  // The layout and the live table states travel together: the layout is what gets edited, the
  // live states say which tables have an open bill (those cannot be renamed or deleted).
  const loadLayout = useCallback(async () => {
    try {
      const [nextLayout, nextLive] = await Promise.all([hubGet('/tables/layout'), hubGet('/tables')]);
      setLayout(nextLayout);
      setLive(nextLive);
      setLayoutError(null);
      return nextLayout;
    } catch (error) {
      setLayoutError(error);
      return null;
    }
  }, []);

  const loadLive = useCallback(async () => {
    try {
      setLive(await hubGet('/tables'));
    } catch {
      // keep the last known states; the next full load reports a real outage
    }
  }, []);

  useEffect(() => {
    loadMenu();
    loadLayout();
    hubGet('/pairing-info').then(info => setHubName(info?.name || ''), () => {});
  }, [loadMenu, loadLayout]);

  return { menu, layout, live, menuError, layoutError, hubName, loadMenu, loadLayout, loadLive };
}

function StatusPill({ revision, offline }) {
  const tone = offline ? 'rust' : 'green';
  return (
    <span
      className="inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium"
      style={{ background: `var(--status-${tone}-bg)`, color: `var(--status-${tone}-text)`, borderColor: `var(--status-${tone}-border)` }}
      title="Every change is saved on the hub straight away."
    >
      <LiveDot tone="currentColor" live={!offline && revision !== undefined} />
      {offline ? 'Hub not reachable' : revision === undefined ? 'Connecting to the hub…' : `Saved on hub · revision ${revision}`}
    </span>
  );
}

// The hub pushes every edit to the cloud in the background; this follows how far it has got. A local
// call, so it simply polls (and again right after the page is looked at or an edit lands).
function useCloudStatus() {
  const [status, setStatus] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await hubGet('/admin/sync-status'));
    } catch {
      // the hub's own outage is reported by the main loads; keep the last answer
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  return { status, refresh };
}

const CLOUD_TONE = { synced: 'green', pending: 'amber', failed: 'rust' };

function CloudPill({ state, onRetry }) {
  if (!state) return null;
  const tone = CLOUD_TONE[state.state];
  return (
    <span
      className="inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium"
      style={{ background: `var(--status-${tone}-bg)`, color: `var(--status-${tone}-text)`, borderColor: `var(--status-${tone}-border)` }}
      title="The hub keeps its own copy and sends changes to the cloud whenever it has internet."
    >
      <span className="size-2 rounded-full bg-current" aria-hidden="true" />
      {state.label}
      {state.state === 'failed' && (
        <button type="button" className="underline underline-offset-2 focus-visible:outline focus-visible:outline-2" onClick={onRetry}>
          Retry
        </button>
      )}
    </span>
  );
}

export const AdminApp = () => {
  const catalog = useCatalog();
  const cloud = useCloudStatus();
  const [tab, setTab] = useState(() => tabFromHash(window.location.hash));
  const [toast, setToast] = useState(null);
  const [stale, setStale] = useState(null); // 'menu' | 'layout' | null: a write found the hub ahead of the page
  const [epoch, setEpoch] = useState(0); // bumping it remounts the tabs, discarding open editors and drafts
  const { menu, layout, live, loadMenu, loadLayout, loadLive } = catalog;

  const notify = useCallback((message, tone = 'success') => setToast({ message, tone }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Table states change while the page is open (orders come in); look again when the laptop comes back to it.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') loadLive(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [loadLive]);

  const reloadAll = useCallback(async () => {
    setStale(null);
    await Promise.all([loadMenu(), loadLayout()]);
    setEpoch(n => n + 1);
  }, [loadMenu, loadLayout]);

  const onTabChange = value => {
    setTab(value);
    if (value === 'tables') loadLive();
  };

  const revision = tab === 'menu' ? menu?.revision : layout?.revision;
  const offline = Boolean(catalog.menuError && catalog.layoutError && !menu && !layout);
  const cloudStatus = cloud.status && (tab === 'menu' ? cloud.status.menu : tab === 'stock' ? cloud.status.inventory : cloud.status.tables);
  const cloudNow = offline ? null : cloudState(cloudStatus, cloud.status?.online !== false);

  const retryCloud = async () => {
    try {
      await hubSend('POST', '/admin/sync/retry');
    } catch (error) {
      notify(explainError(error), 'error');
    }
    cloud.refresh();
  };

  // On a phone the sections are a sideways strip: keep the open one in view.
  useEffect(() => {
    document.querySelector('[data-slot="tabs-trigger"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [tab]);

  const [title, blurb] = SECTIONS[tab];
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <MotionConfig reducedMotion="user">
      <Tabs value={tab} onValueChange={onTabChange} orientation="vertical" className="min-h-screen gap-0 bg-secondary text-foreground max-lg:flex-col!">
        <aside className="flex shrink-0 flex-col border-border/70 bg-card max-lg:border-b lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:border-r">
          <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
            <img src="/logos/Logo-Default.svg" alt="Kullina" className="h-6 w-auto dark:hidden" />
            <img src="/logos/Logo-White.svg" alt="Kullina" className="hidden h-6 w-auto dark:block" />
            <ThemeToggle className="size-9 rounded-full lg:hidden" />
          </div>

          <div className="mx-3 mb-3 flex items-center gap-3 rounded-[12px] bg-secondary px-3 py-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}>
              <ChefHat className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-heading text-sm font-semibold">{catalog.hubName || 'Restaurant'}</p>
              <p className="text-xs text-muted-foreground">Reception</p>
            </div>
          </div>

          <TabsList variant="line" aria-label="Reception sections" className="h-auto! w-full items-stretch gap-0.5 px-3 pb-3 max-lg:flex-row! max-lg:justify-start max-lg:overflow-x-auto lg:flex-1 lg:overflow-y-auto">
            <Group>Service</Group>
            <TabsTrigger value="tables" className={NAV}><Marker on={tab === 'tables'} /><LayoutGrid aria-hidden="true" /><span className="relative">Tables</span></TabsTrigger>
            <TabsTrigger value="bookings" className={NAV}><Marker on={tab === 'bookings'} /><CalendarDays aria-hidden="true" /><span className="relative">Bookings</span></TabsTrigger>
            <TabsTrigger value="kitchen" className={NAV}><Marker on={tab === 'kitchen'} /><ChefHat aria-hidden="true" /><span className="relative">Kitchen</span></TabsTrigger>
            <Group>Money</Group>
            <TabsTrigger value="cash" className={NAV}><Marker on={tab === 'cash'} /><Wallet aria-hidden="true" /><span className="relative">Cash &amp; payments</span></TabsTrigger>
            <TabsTrigger value="sales" className={NAV}><Marker on={tab === 'sales'} /><TrendingUp aria-hidden="true" /><span className="relative">Sales</span></TabsTrigger>
            <Group>Menu</Group>
            <TabsTrigger value="menu" className={NAV}><Marker on={tab === 'menu'} /><BookOpen aria-hidden="true" /><span className="relative">Menu</span></TabsTrigger>
            <TabsTrigger value="stock" className={NAV}><Marker on={tab === 'stock'} /><Package aria-hidden="true" /><span className="relative">Stock</span></TabsTrigger>
            <Group>Team</Group>
            <TabsTrigger value="staff" className={NAV}><Marker on={tab === 'staff'} /><Users aria-hidden="true" /><span className="relative">Staff</span></TabsTrigger>
            <TabsTrigger value="feedback" className={NAV}><Marker on={tab === 'feedback'} /><MessageSquare aria-hidden="true" /><span className="relative">Feedback</span></TabsTrigger>
            <Group>Setup</Group>
            <TabsTrigger value="printers" className={NAV}><Marker on={tab === 'printers'} /><Printer aria-hidden="true" /><span className="relative">Printers</span></TabsTrigger>
            <TabsTrigger value="plan" className={NAV}><Marker on={tab === 'plan'} /><CreditCard aria-hidden="true" /><span className="relative">Plan</span></TabsTrigger>
          </TabsList>

          <nav aria-label="Other screens" className="hidden flex-col gap-0.5 border-t border-border/70 p-3 lg:flex">
            <a href={`${hubBase()}/dashboard`} className={OUT}><LayoutDashboard className="size-4" aria-hidden="true" />Hub dashboard</a>
            <a href={`${hubBase()}/`} className={OUT}><Monitor className="size-4" aria-hidden="true" />Kitchen display</a>
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-border/70 bg-secondary/85 backdrop-blur max-lg:static">
            <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-end justify-between gap-x-4 gap-y-3 px-4 py-5 sm:px-8">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{today}</p>
                <h1 className="font-heading text-[28px] leading-tight font-bold tracking-tight">{title}</h1>
                <p className="mt-0.5 text-sm text-muted-foreground">{blurb}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* The saved-revision pill describes the menu and table catalog only; the cloud pill also follows stock. */}
                {(tab === 'menu' || tab === 'tables') && <StatusPill revision={revision} offline={offline} />}
                {(tab === 'menu' || tab === 'tables' || tab === 'stock') && <CloudPill state={cloudNow} onRetry={retryCloud} />}
                <a href={`${hubBase()}/`} className="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-card px-3.5 text-sm font-medium transition-shadow hover:shadow-[var(--shadow-card)] lg:hidden">
                  <Monitor className="size-4" aria-hidden="true" />Kitchen display
                </a>
                <ThemeToggle className="hidden size-9 rounded-full border border-border bg-card lg:inline-flex" />
              </div>
            </div>
          </header>

          <main className="mx-auto flex w-full max-w-[1240px] flex-col gap-4 px-4 py-6 sm:px-8">
            {stale && (
              <Notice
                tone="warning"
                title={stale === 'menu' ? 'The menu changed somewhere else' : 'The table layout changed somewhere else'}
                action={<Button className="h-10" onClick={reloadAll}>Reload</Button>}
              >
                Another screen or an import saved changes after you opened this page, so this one is out of date. Reload to see the latest; edits you have not saved are lost.
              </Notice>
            )}

            <TabsContent value="menu" keepMounted className={PANEL}>
              <Panel className="p-4 sm:p-6">
                <MenuTab
                  key={`menu-${epoch}`}
                  menu={menu}
                  error={catalog.menuError}
                  onRetry={loadMenu}
                  onReload={loadMenu}
                  onStale={() => setStale('menu')}
                  notify={notify}
                />
              </Panel>
            </TabsContent>
            <TabsContent value="tables" keepMounted className={PANEL}>
              <Panel className="p-4 sm:p-6">
                <TablesTab
                  key={`tables-${epoch}`}
                  layout={layout}
                  live={live}
                  error={catalog.layoutError}
                  onRetry={loadLayout}
                  onReload={loadLayout}
                  onRefreshLive={loadLive}
                  onStale={() => setStale('layout')}
                  notify={notify}
                />
              </Panel>
            </TabsContent>
            {/* The rest load on demand (default unmounted), so opening the page stays as light as before. */}
            <TabsContent value="bookings" className={PANEL}><BookingsTab notify={notify} /></TabsContent>
            <TabsContent value="cash" className={PANEL}><CashTab notify={notify} /></TabsContent>
            <TabsContent value="sales" className={PANEL}><SalesTab notify={notify} /></TabsContent>
            <TabsContent value="stock" className={PANEL}><InventoryTab menu={menu} notify={notify} /></TabsContent>
            <TabsContent value="kitchen" className={PANEL}><KitchenTab notify={notify} /></TabsContent>
            <TabsContent value="printers" className={PANEL}><PrintersTab notify={notify} /></TabsContent>
            <TabsContent value="staff" className={PANEL}><StaffTab notify={notify} /></TabsContent>
            <TabsContent value="feedback" className={PANEL}><FeedbackTab /></TabsContent>
            <TabsContent value="plan" className={PANEL}><PlanTab notify={notify} /></TabsContent>
          </main>
        </div>
      </Tabs>

      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4" aria-live="polite">
        {toast && <Notice tone={toast.tone} className="pointer-events-auto shadow-lg">{toast.message}</Notice>}
      </div>
    </MotionConfig>
  );
};

// ─── The sidebar ────────────────────────────────────────────────────────────

const SECTIONS = {
  tables: ['Tables', 'The floor plan, and which tables have an open bill right now.'],
  bookings: ['Bookings', 'Reservations and requests from the booking page.'],
  kitchen: ['Kitchen', 'Stations, screens and how tickets reach them.'],
  cash: ['Cash & payments', 'The drawer, payments taken and the day’s close.'],
  sales: ['Sales', 'What sold, when, and how it was paid for.'],
  menu: ['Menu', 'Dishes, prices and what is available today.'],
  stock: ['Stock', 'Ingredients on hand and what is running low.'],
  staff: ['Staff', 'Waiters, their handsets and their PINs.'],
  feedback: ['Feedback', 'What diners said after their meal.'],
  printers: ['Printers', 'Bill and kitchen printers on the network.'],
  plan: ['Plan', 'Your Kullina plan and billing.']
};

// Hover gives no colour change (brand rule); the active tab gets a soft brand fill that slides between items.
const NAV = cn(
  'relative h-10 flex-none justify-start gap-3 rounded-[10px] border-0 px-3 text-sm font-medium text-muted-foreground after:hidden [&_svg]:relative',
  'data-active:font-semibold data-active:text-foreground data-active:[&_svg]:text-primary max-lg:w-auto!'
);
const OUT = 'inline-flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm font-medium text-muted-foreground transition-shadow hover:bg-card hover:shadow-[var(--shadow-card)]';
const PANEL = 'kl-enter pt-0';

function Group({ children }) {
  return <p aria-hidden="true" className="px-3 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase max-lg:hidden">{children}</p>;
}

function Marker({ on }) {
  if (!on) return null;
  return (
    <motion.span
      layoutId="reception-nav"
      aria-hidden="true"
      className="absolute inset-0 rounded-[10px]"
      style={{ background: 'var(--accent)' }}
      transition={{ type: 'spring', stiffness: 520, damping: 40 }}
    />
  );
}
