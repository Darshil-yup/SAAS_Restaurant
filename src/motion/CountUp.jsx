import React, { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { DURATION, EASE, countAt, formatCount, initialShown, safeNumber } from './presets.js';

/**
 * Animated number. Counts from the previously shown value to `value`
 * (so live KPI updates glide instead of restarting from 0). With reduced
 * motion it jumps straight to the value. Screen readers get the final
 * value only, never the intermediate counts. The default duration is
 * DURATION.slow, which keeps the count-up inside the 150-350 ms motion
 * rule; pass `duration` to override.
 *
 * A value that is not a finite number (for example a KPI that has not loaded
 * yet) is shown as 0 instead of throwing. The span reserves the width of the
 * final text, in `ch`, so digits appearing mid-count do not shove neighbours.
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
  const target = safeNumber(value);
  const origin = safeNumber(from);
  const format = { decimals, prefix, suffix, locale };
  const finalText = formatCount(target, format);
  const shown = useRef(initialShown({ reduce, value: target, from: origin }));
  const [text, setText] = useState(() => formatCount(shown.current, format));

  useEffect(() => {
    if (reduce) {
      shown.current = target;
      setText(formatCount(target, { decimals, prefix, suffix, locale }));
      return undefined;
    }
    const start = shown.current;
    const controls = animate(0, 1, {
      duration,
      ease: EASE.out,
      onUpdate: (progress) => {
        shown.current = countAt(start, target, progress);
        setText(formatCount(shown.current, { decimals, prefix, suffix, locale }));
      },
    });
    return () => controls.stop();
  }, [target, reduce, duration, decimals, prefix, suffix, locale]);

  return (
    <>
      <span
        className={className}
        style={{
          display: 'inline-block',
          minWidth: `${finalText.length}ch`,
          fontVariantNumeric: 'tabular-nums',
          ...style,
        }}
        aria-hidden="true"
      >
        {text}
      </span>
      <span className="sr-only">{finalText}</span>
    </>
  );
}
