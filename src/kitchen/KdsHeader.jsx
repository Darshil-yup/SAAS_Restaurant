import { RefreshCw, Cloud, WifiOff } from 'lucide-react';
import { motion } from 'framer-motion';
import { ThemeToggle } from '../components/ThemeToggle';
import { LiveDot } from '../components/dash';

const tone = t => ({ background: `var(--status-${t}-bg)`, color: `var(--status-${t}-text)`, borderColor: `var(--status-${t}-border)` });
const PILL = 'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap';
const LINK = 'inline-flex h-9 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground transition-shadow hover:bg-card hover:shadow-[var(--shadow-card)]';

export function KdsHeader({ pairingInfo, shouldReduceMotion, wsConnStatus, syncStatus, fetchActiveTickets, fetchSyncStatus }) {
  const lan = wsConnStatus === 'connected' ? 'green' : wsConnStatus === 'connecting' ? 'amber' : 'rust';
  const cloud = syncStatus.online && !(syncStatus.queued > 0) ? 'green' : 'amber';
  return (
    <header className="sticky top-0 z-30 -mx-4 mb-5 border-b border-border/70 bg-card/85 px-4 backdrop-blur sm:-mx-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/logos/Logo-Default.svg" alt="Kullina" className="h-6 w-auto dark:hidden" />
          <img src="/logos/Logo-White.svg" alt="Kullina" className="hidden h-6 w-auto dark:block" />
          <span className="h-5 w-px bg-border" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="font-heading text-lg leading-tight font-semibold">Kitchen Hub Display</h1>
            <div className="truncate text-xs text-muted-foreground">
              {pairingInfo ? `${pairingInfo.name}${pairingInfo.pairing_code ? ` (${pairingInfo.pairing_code})` : ''}` : 'Connecting to Reception Hub...'}
            </div>
          </div>
        </div>

        <nav aria-label="Consoles" className="flex items-center gap-1 rounded-full bg-secondary p-1">
          <span aria-current="page" className="inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap" style={{ background: 'var(--segment-bg, #303841)', color: 'var(--segment-fg, #fff)' }}>Kitchen</span>
          <a href="/admin" className={LINK}>Menu &amp; Tables</a>
          <a href="/dashboard" className={LINK}>Dashboard</a>
        </nav>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <motion.div layout={!shouldReduceMotion} className={PILL} style={tone(lan)}>
            {wsConnStatus === 'connecting' ? <RefreshCw size={14} className="spin" /> : wsConnStatus === 'connected' ? <LiveDot tone="currentColor" /> : <WifiOff size={14} />}
            {wsConnStatus === 'connected' ? 'LAN WiFi Active' : wsConnStatus === 'connecting' ? 'Connecting…' : 'LAN Disconnected'}
          </motion.div>

          <div className={PILL} style={tone(cloud)}>
            <Cloud size={14} />
            {syncStatus.online
              ? (syncStatus.queued > 0 ? `Cloud Queue (${syncStatus.queued})` : 'Cloud Synced')
              : `Local Only (${syncStatus.queued} queued)`}
          </div>

          <motion.button
            whileTap={shouldReduceMotion ? {} : { scale: 0.95 }}
            onClick={() => { fetchActiveTickets(); fetchSyncStatus(); }}
            className="inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-xs font-semibold transition-shadow hover:shadow-[var(--shadow-card)]"
            style={{ background: 'var(--card)', border: '1px solid var(--border)' }}
          >
            <RefreshCw size={14} /> Refresh
          </motion.button>
          <ThemeToggle className="size-9 rounded-full" />
        </div>
      </div>
    </header>
  );
}
