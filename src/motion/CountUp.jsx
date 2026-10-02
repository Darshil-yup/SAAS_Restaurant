import React, { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { DURATION, EASE, countAt, formatCount } from './presets.js';

/**
 * Animated number. Counts from the previously shown value to `value`
 * (so live KPI updates glide instead of restarting from 0). With reduced
 * motion it jumps straight to the value. Screen readers get the final
 * value only, never the intermediate counts. The default duration is
 * DURATION.slow, which keeps the count-up inside the 150-350 ms motion
 * rule; pass `duration` to override.
 */
export function CountUp({
  value,
  from = 0,
  duration = DURATION.slow,
  decimals = 0,
  prefix = '',
  suffix = '',
  locale = 'en-IN',
  className,
  style,
}) {
  const reduce = !!useReducedMotion();
  const format = { decimals, prefix, suffix, locale };
  const shown = useRef(reduce ? value : from);
  const [text, setText] = useState(() => formatCount(shown.current, format));

  useEffect(() => {
    if (reduce) {
      shown.current = value;
      setText(formatCount(value, { decimals, prefix, suffix, locale }));
      return undefined;
    }
    const start = shown.current;
    const controls = animate(0, 1, {
      duration,
      ease: EASE.out,
      onUpdate: (progress) => {
        shown.current = countAt(start, value, progress);
        setText(formatCount(shown.current, { decimals, prefix, suffix, locale }));
      },
    });
    return () => controls.stop();
  }, [value, reduce, duration, decimals, prefix, suffix, locale]);

  return (
    <>
      <span
        className={className}
        style={{ fontVariantNumeric: 'tabular-nums', ...style }}
        aria-hidden="true"
      >
        {text}
      </span>
      <span className="sr-only">{formatCount(value, format)}</span>
    </>
  );
}
