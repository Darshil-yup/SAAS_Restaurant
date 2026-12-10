import { QrCode } from 'lucide-react';
import { LiveDot } from '../components/dash';

// The left column of the kitchen display: what the kitchen has on (a dark summary card), and how a waiter's phone joins.
export function PairingPanel({ qrCodeUrl, pairingInfo, hubHost, enrollmentCode, activeTickets, readyTickets }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-hidden rounded-[14px] p-5 text-white" style={{ background: 'var(--brand-dark, #303841)' }}>
        <svg className="pointer-events-none absolute -top-16 -right-14 size-52 opacity-60" viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="90" fill="none" style={{ stroke: 'var(--brand-red, #ff5722)' }} strokeOpacity="0.55" />
          <circle cx="100" cy="100" r="60" fill="none" style={{ stroke: 'var(--color-luxe, #76abae)' }} strokeOpacity="0.5" />
        </svg>
        <div className="relative mb-4 flex items-center gap-2 text-xs font-medium text-white/80">
          <LiveDot tone="var(--brand-red, #ff5722)" live={activeTickets.length > 0} /> Kitchen Summary
        </div>
        <div className="relative grid grid-cols-2 gap-3">
          <div>
            <div className="font-heading text-5xl font-bold tracking-tight tabular-nums">{activeTickets.length}</div>
            <div className="mt-1 text-[11px] font-semibold tracking-wide text-white/70">ACTIVE KOTS</div>
          </div>
          <div>
            <div className="font-heading text-5xl font-bold tracking-tight tabular-nums" style={{ color: '#9fd3a8' }}>{readyTickets.length}</div>
            <div className="mt-1 text-[11px] font-semibold tracking-wide text-white/70">READY TO SERVE</div>
          </div>
        </div>
      </div>

      <div className="rounded-[14px] border border-border/70 bg-card p-5 text-center">
        <div className="mb-4 flex items-center justify-center gap-2 text-sm font-semibold">
          <span className="flex size-7 items-center justify-center rounded-full bg-accent text-primary"><QrCode size={14} /></span>
          Waiter Pairing QR Code
        </div>

        {qrCodeUrl ? (
          <div className="mb-3 inline-block rounded-[14px] border border-border/70 bg-white p-3">
            <img src={qrCodeUrl} alt="Waiter App Pairing QR" className="block size-[180px]" />
          </div>
        ) : (
          <div className="skeleton mx-auto mb-3 size-[206px] rounded-[14px]" aria-label="Generating QR..." />
        )}

        <div className="text-sm font-medium">Scan with Waiter Phone Camera</div>
        <div className="mt-1 font-mono text-[11px] break-all text-muted-foreground">
          LAN Address: {pairingInfo?.server_url || hubHost}/waiter
        </div>
        <div className="mt-4 grid gap-2 text-left">
          <div className="rounded-[10px] bg-secondary px-3 py-2 text-xs">
            <span className="text-muted-foreground">Pairing Code: </span><strong className="font-mono text-sm text-primary">{pairingInfo?.pairing_code || '---'}</strong>
          </div>
          {/* Handsets that cannot scan the QR type this code once to enrol. It is only ever served to this screen, never over the LAN. */}
          <div className="rounded-[10px] bg-secondary px-3 py-2 text-xs">
            <span className="text-muted-foreground">Enrollment Code: </span><strong className="font-mono text-sm tracking-[2px] text-primary">{enrollmentCode || '---'}</strong>
            <div className="mt-0.5 text-[11px] text-muted-foreground">Type this on a waiter handset if it cannot scan the QR code.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
