import { useEffect, useState } from 'react';
import { visibleLines, stationStates, heldGroups, STATION_LABEL } from '../lib/ticketView';
import { motion } from 'framer-motion';
import { Check, Loader, Flame, StickyNote, Receipt, Timer } from 'lucide-react';

// How long a ticket may cook before its card starts to breathe in red.
const LATE_MIN = 12;
const WARN_MIN = 8;

/** Minutes since `iso`, moving on by itself every half minute. */
function useMinutesSince(iso) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const at = new Date(iso).getTime();
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 60000)) : null;
}

const waitText = m => (m < 60 ? `${m} min` : m < 24 * 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : 'over a day');

// One ticket on the rail. The ref is passed to the card because the rail animates tickets in and out with AnimatePresence
// in "popLayout" mode, which needs to measure the element it is animating.
export function TicketCard({ ticket, stationFilter, allCheckedFor, shouldReduceMotion, checkedItems, toggleCheck, handleFire, handleStationReady, handleMarkReady, openBill, ref }) {
    const lines = visibleLines(ticket, stationFilter);
    const canMark = allCheckedFor(ticket, lines);
    const states = stationStates(ticket);
    const held = heldGroups(ticket);
    const stationMode = stationFilter !== 'all';
    const minutes = useMinutesSince(ticket.created_at);
    const urgency = minutes === null ? 'ok' : minutes >= LATE_MIN ? 'late' : minutes >= WARN_MIN ? 'warn' : 'ok';
    const ageTone = urgency === 'late' ? 'rust' : urgency === 'warn' ? 'amber' : 'green';
    return (
      <motion.div
        ref={ref}
        className={urgency === 'late' ? 'kl-late' : undefined}
        layout={!shouldReduceMotion}
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -45, scale: 0.94, rotateX: -10 }}
        animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1, rotateX: 0 }}
        exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: 60, scale: 0.9 }}
        transition={shouldReduceMotion ? { duration: 0.01 } : {
          type: 'spring',
          stiffness: 380,
          damping: 24,
          mass: 0.8
        }}
        style={{
          background: 'var(--card)',
          border: `1px solid ${urgency === 'late' ? 'var(--status-rust-border)' : 'color-mix(in srgb, var(--border) 70%, transparent)'}`,
          borderRadius: 'var(--kl-radius-card, 14px)',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          transformOrigin: 'top center'
        }}
      >
        <div>
          {/* Ticket Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', paddingBottom: '12px', marginBottom: '12px', borderBottom: '1px dashed var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
              <span className="font-heading" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: '46px', height: '46px', padding: '0 8px', borderRadius: 'var(--radius-full, 9999px)', background: 'var(--accent)', color: 'var(--primary)', fontSize: '17px', fontWeight: 700 }}>
                {ticket.table_name || 'Table'}
              </span>
              <div style={{ minWidth: 0 }}>
                <span className="font-mono" style={{ color: 'var(--muted-foreground)', fontSize: '11px', fontWeight: 700, letterSpacing: '0.5px' }}>
                  TICKET #{ticket.ticket_number}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
                  {minutes !== null && (
                    <span className="tabular-nums" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', fontWeight: 600, padding: '2px 8px', borderRadius: 'var(--radius-full, 9999px)', background: `var(--status-${ageTone}-bg)`, color: `var(--status-${ageTone}-text)` }}>
                      {urgency === 'late' ? <Flame size={11} /> : <Timer size={11} />} {waitText(minutes)}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <span title={ticket.synced_to_cloud ? 'Saved to the cloud' : 'Waiting to reach the cloud'} style={{ background: ticket.synced_to_cloud ? 'var(--status-green-bg)' : 'var(--status-amber-bg)', color: ticket.synced_to_cloud ? 'var(--status-green-text)' : 'var(--status-amber-text)', padding: '3px 8px', borderRadius: 'var(--radius-full, 9999px)', fontSize: '11px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
              {ticket.synced_to_cloud ? <><Check size={10} /> Synced</> : <><Loader size={10} className="spin" /> Queued</>}
            </span>
          </div>
  
          {/* Where each station stands, and which course this is (shown only when it helps) */}
          {(states.length > 1 || ticket.staged) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: 'var(--spacing-md)' }}>
              {ticket.staged && (
                <span className="typography-badge" style={{ background: 'var(--status-blue-bg)', color: 'var(--status-blue-text)', border: '1px solid var(--status-blue-border)', padding: '2px 8px', borderRadius: 'var(--radius-full)', fontWeight: 700 }}>
                  Course {Math.max(...(ticket.fired_courses || [1]))}
                </span>
              )}
              {states.map(s => (
                <span
                  key={s.station}
                  className="typography-badge"
                  style={{
                    background: s.done ? 'var(--status-green-bg)' : 'var(--status-amber-bg)',
                    color: s.done ? 'var(--status-green-text)' : 'var(--status-amber-text)',
                    border: `1px solid ${s.done ? 'var(--status-green-border)' : 'var(--status-amber-border)'}`,
                    padding: '2px 8px', borderRadius: 'var(--radius-full)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px'
                  }}
                >
                  {s.done && <Check size={10} />}{STATION_LABEL[s.station]}
                </span>
              ))}
            </div>
          )}
  
          {/* Items Checklist */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-sm)', marginBottom: 'var(--spacing-md)' }}>
            {lines.map(({ item, idx }) => {
              const isChecked = !!checkedItems[`${ticket.id}_${idx}`];
              return (
                <div
                  key={idx}
                  onClick={() => toggleCheck(ticket.id, idx)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)', cursor: 'pointer',
                    opacity: isChecked ? 0.4 : 1, textDecoration: isChecked ? 'line-through' : 'none'
                  }}
                >
                  <div style={{
                    width: '22px', height: '22px', borderRadius: 'var(--kl-radius-check, 9999px)', flexShrink: 0, transition: 'background 0.15s ease, border-color 0.15s ease',
                    border: `1.5px solid ${isChecked ? 'var(--status-green-text)' : 'var(--muted-foreground)'}`,
                    background: isChecked ? 'var(--status-green-text)' : 'transparent',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'var(--color-on-primary)', fontSize: '10px', fontWeight: 800
                  }}>
                    {isChecked && <Check size={10} />}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ color: 'var(--foreground)', fontSize: '15px', fontWeight: 500, lineHeight: 1.35 }}>
                      {item.qty > 1 && <strong style={{ color: 'var(--color-primary)' }}>{item.qty}× </strong>}
                      {item.name}
                      {item.variant_label && (
                        <span style={{ fontSize: '12px', color: 'var(--color-muted)', fontWeight: 500, marginLeft: 4 }}>
                          · {item.variant_label}
                        </span>
                      )}
                      {item.day_part_label && (
                        <span
                          title={`Billed at ${item.day_part_label}`}
                          style={{
                            fontSize: 10, color: 'var(--status-green-text)', fontFamily: 'var(--font-mono)',
                            background: 'var(--status-green-bg)', border: '1px solid var(--status-green-border)',
                            padding: '1px 6px', borderRadius: 'var(--radius-full)', marginLeft: 6, verticalAlign: 'middle'
                          }}
                        >
                          {String(item.day_part_label).toUpperCase()}
                        </span>
                      )}
                      {/* Station routing tag (M2 · PR 15). Only
                          surfaced when the item was explicitly
                          routed off the default hot line, so
                          curries don't get a "HOT" tag on every
                          ticket — only bar drinks and cold-
                          prep items call for a routing note. */}
                      {item.station && item.station !== 'hot' && (
                        <span
                          title={`Fires to ${item.station} station`}
                          style={{
                            fontSize: 10, color: 'var(--color-primary)', fontFamily: 'var(--font-mono)',
                            background: 'var(--status-amber-bg)', border: '1px solid var(--status-amber-border)',
                            padding: '1px 6px', borderRadius: 'var(--radius-full)', marginLeft: 6, verticalAlign: 'middle',
                            fontWeight: 700
                          }}
                        >
                          {String(item.station).toUpperCase()}
                        </span>
                      )}
                    </span>
                    {/* KDS modifier lines (M2 · PR 12). The kitchen
                        sees "· Spice level: Hot" for prep instructions
                        and "+ Extra cheese" for paid extras (delta is
                        priced elsewhere; on the KDS card we highlight
                        what the cook needs to prep). */}
                    {Array.isArray(item.modifiers) && item.modifiers.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1, paddingLeft: 4 }}>
                        {item.modifiers.map((m, mi) => {
                          const delta = Number(m.price_delta) || 0;
                          return (
                            <span key={mi} style={{
                              fontSize: 11,
                              color: delta > 0 ? 'var(--color-primary)' : 'var(--color-muted)',
                              fontWeight: delta > 0 ? 600 : 500
                            }}>
                              {delta === 0
                                ? `· ${m.group_label ? m.group_label + ': ' : ''}${m.option_label}`
                                : `+ ${m.option_label}`}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
  
          {/* Courses held back until someone fires them (hold and fire) */}
          {held.length > 0 && (
            <div style={{ border: '1px dashed var(--color-hairline)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', marginBottom: 'var(--spacing-md)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', background: 'var(--color-surface-soft)' }}>
              <span className="typography-badge" style={{ color: 'var(--color-muted)' }}>
                On hold: {held.map(h => `course ${h.course} (${h.count})`).join(', ')}
              </span>
              {/* Firing is a front-of-house decision: station screens only show what is held. */}
              {!stationMode && (
                <button
                  onClick={() => handleFire(ticket)}
                  style={{ background: 'var(--color-primary)', color: 'var(--color-on-primary)', border: 'none', borderRadius: 'var(--radius-full)', padding: '6px 12px', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}
                >
                  <Flame size={13} /> Fire course {held[0].course}
                </button>
              )}
            </div>
          )}
  
          {ticket.note && (
            <div className="ticket-note" style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--spacing-xs)', marginBottom: 'var(--spacing-md)' }}>
              <StickyNote size={13} style={{ flexShrink: 0, marginTop: '1px' }} /> {ticket.note}
            </div>
          )}
        </div>
  
        {/* Bottom Action */}
        <div style={{ borderTop: '1px solid color-mix(in srgb, var(--border) 70%, transparent)', paddingTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: 'var(--muted-foreground)', fontSize: '12px', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            By {ticket.created_by_waiter || 'Waiter'}
          </span>
          <button
            onClick={() => openBill(ticket.table_id)}
            disabled={!ticket.table_id && ticket.table_id !== 0}
            title={`View bill for ${ticket.table_name || 'this table'}`}
            style={{
              background: 'var(--secondary)',
              color: 'var(--foreground)',
              border: 'none',
              height: '36px',
              padding: '0 12px',
              borderRadius: 'var(--radius-full, 9999px)',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <Receipt size={13} /> Bill
          </button>
          <motion.button
            className={canMark ? 'kl-sheen' : undefined}
            whileTap={shouldReduceMotion || !canMark ? {} : { scale: 0.95 }}
            onClick={() => (stationMode ? handleStationReady(ticket, stationFilter) : handleMarkReady(ticket))}
            disabled={!canMark || lines.length === 0}
            style={{
              background: canMark ? 'var(--status-green-text)' : 'var(--secondary)',
              color: canMark ? '#fff' : 'var(--muted-foreground)',
              border: 'none', height: '36px', padding: '0 16px', borderRadius: 'var(--radius-full, 9999px)',
              display: 'inline-flex', alignItems: 'center', gap: '5px',
              fontWeight: 700, fontSize: '13px', cursor: canMark ? 'pointer' : 'not-allowed'
            }}
          >
            {canMark ? <><Check size={14} /> {stationMode ? `${STATION_LABEL[stationFilter]} ready` : 'Mark Ready'}</> : 'Tick All'}
          </motion.button>
        </div>
      </motion.div>
    );
  }
