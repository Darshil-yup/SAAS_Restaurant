import { CheckCircle2, Flame, RotateCcw } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { heldGroups } from '../lib/ticketView';

const SMALL = 'inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold whitespace-nowrap';

export function ReadyTickets({ readyTickets, shouldReduceMotion, handleFire, handleRecall }) {
  return (
    readyTickets.length > 0 ? (
      <div className="mt-8">
        <h3 className="mb-3 flex items-center gap-2 font-heading text-lg font-semibold">
          <span className="flex size-7 items-center justify-center rounded-full" style={{ background: 'var(--status-green-bg)', color: 'var(--status-green-text)' }}>
            <CheckCircle2 size={15} />
          </span>
          Ready to Serve ({readyTickets.length})
        </h3>
        <div className="flex flex-wrap gap-3">
          <AnimatePresence>
            {readyTickets.map(t => (
              <motion.div
                key={t.id || t.ticket_number}
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
                animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
                className="flex items-center gap-3 rounded-[14px] border border-border/70 bg-card py-2.5 pr-2.5 pl-3"
              >
                <span className="kl-ping flex size-2.5 rounded-full" style={{ background: 'var(--status-green-text)', '--ping': 'var(--status-green-text)' }} aria-hidden="true" />
                <div>
                  <strong className="font-heading text-base">{t.table_name || 'Table'}</strong>
                  <div className="text-xs text-muted-foreground">Ticket #{t.ticket_number} · Ready</div>
                </div>
                {/* Next course goes to the kitchen when the guests are ready; recall puts a mistaken ticket back on the board. */}
                {heldGroups(t).length > 0 && (
                  <button onClick={() => handleFire(t)} className={SMALL} style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}>
                    <Flame size={13} /> Fire course {heldGroups(t)[0].course}
                  </button>
                )}
                <button
                  onClick={() => handleRecall(t)}
                  title="Put this ticket back on the kitchen board"
                  className={SMALL}
                  style={{ background: 'var(--secondary)', color: 'var(--foreground)' }}
                >
                  <RotateCcw size={12} /> Recall
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    ) : null
  );
}
