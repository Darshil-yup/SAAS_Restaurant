import React, { useEffect, useRef, useState } from 'react';
import { animate, motion, useReducedMotion } from 'framer-motion';
import { cn } from 'cn';

// Shared pieces for the console pages (hub dashboard, reception): a card surface, an entrance that rises a few pixels
// and fades in, and a number that counts to its new value. Motion is short, eased out and never loops; with reduced
// motion asked for, everything simply appears.

export const EASE = [0.22, 1, 0.36, 1];

/** A white card on the soft page floor. `lift` gives it the one shadow tier on hover (no colour change). */
export function Panel({ as: Tag = 'section', className, lift = false, children, ...props }) {
  return (
    <Tag
      className={cn(
        'rounded-[14px] border border-border/70 bg-card text-card-foreground',
        lift && 'transition-shadow duration-200 hover:shadow-[var(--shadow-card)]',
        className
      )}
      {...props}
    >
      {children}
    </Tag>
  );
}

/** Children rise into place one after another. Wrap the grid; mark each child with <Reveal.Item>. */
export function Reveal({ className, children, stagger = 0.05 }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="shown"
      variants={{ hidden: {}, shown: { transition: { staggerChildren: reduce ? 0 : stagger } } }}
    >
      {children}
    </motion.div>
  );
}

Reveal.Item = function RevealItem({ className, children, ...props }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={{
        hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 8 },
        shown: { opacity: 1, y: 0, transition: { duration: reduce ? 0.01 : 0.35, ease: EASE } }
      }}
      {...props}
    >
      {children}
    </motion.div>
  );
};

/** A number that counts from what it showed to its new value. `format` turns the running value into text. */
export function CountUp({ value, format = n => Math.round(n).toLocaleString('en-IN'), duration = 0.6, className }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) { setShown(value); from.current = value; return undefined; }
    const controls = animate(from.current, value, { duration, ease: EASE, onUpdate: setShown });
    from.current = value;
    return () => controls.stop();
  }, [value, reduce, duration]);
  return <span className={cn('tabular-nums', className)}>{format(shown)}</span>;
}

/** A small round status dot that breathes once every few seconds when `live`. */
export function LiveDot({ tone = 'var(--status-green-text)', live = true }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative inline-flex size-2" aria-hidden="true">
      {live && !reduce && (
        <motion.span
          className="absolute inset-0 rounded-full"
          style={{ background: tone }}
          animate={{ scale: [1, 2.2], opacity: [0.45, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 2.4, ease: 'easeOut' }}
        />
      )}
      <span className="relative size-2 rounded-full" style={{ background: tone }} />
    </span>
  );
}
