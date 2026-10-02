// Pure motion presets — deliberately free of React/framer-motion imports so the
// rules below can be unit-tested with `node --test`.
//
// Rules (docs/superpowers/specs/2026-10-02-stitch-redesign-design.md §1):
//   - animate only transform (x, y, scale) and opacity
//   - tween durations 150–350 ms
//   - honour prefers-reduced-motion via reduceVariants / motionVariants

export const DURATION = Object.freeze({ fast: 0.15, base: 0.25, slow: 0.35 });

export const EASE = Object.freeze({
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
});

export const SPRING = Object.freeze({
  snappy: { type: 'spring', stiffness: 380, damping: 30, mass: 0.8 },
  gentle: { type: 'spring', stiffness: 260, damping: 24 },
  sheet: { type: 'spring', stiffness: 320, damping: 34 },
});

const tween = (duration = DURATION.base, ease = EASE.out) => ({ duration, ease });

export const fadeRise = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: SPRING.gentle },
};

export const fadeIn = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: tween() },
};

export const scaleIn = {
  hidden: { opacity: 0, scale: 0.96 },
  show: { opacity: 1, scale: 1, transition: SPRING.snappy },
};

export const slideInRight = {
  hidden: { x: '100%' },
  show: { x: 0, transition: SPRING.sheet },
  exit: { x: '100%', transition: tween(DURATION.base, EASE.inOut) },
};

export const slideUp = {
  hidden: { y: '100%' },
  show: { y: 0, transition: SPRING.sheet },
  exit: { y: '100%', transition: tween(DURATION.base, EASE.inOut) },
};

export const backdrop = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: tween(DURATION.base) },
  exit: { opacity: 0, transition: tween(DURATION.fast) },
};

export const staggerContainer = (gap = 0.06, delay = 0) => ({
  hidden: {},
  show: { transition: { staggerChildren: gap, delayChildren: delay } },
});

export const cardInteraction = {
  whileHover: { y: -4 },
  whileTap: { scale: 0.98 },
  transition: SPRING.snappy,
};

const MOVEMENT_KEYS = new Set(['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotate']);

/**
 * Replace movement with a short opacity fade (and zero any stagger) for users
 * who prefer reduced motion. States named `hidden` or `exit` collapse to
 * opacity 0; every other state (`show`, or custom ones such as `rest` /
 * `pressed`) is treated as visible, so the fallback fails visible.
 */
export function reduceVariants(variants) {
  const reduced = {};
  for (const [state, def] of Object.entries(variants)) {
    const { transition = {}, ...props } = def;
    const kept = {};
    let hadMovement = false;
    for (const [key, value] of Object.entries(props)) {
      if (MOVEMENT_KEYS.has(key)) hadMovement = true;
      else kept[key] = value;
    }
    if (hadMovement && !('opacity' in kept)) kept.opacity = state === 'hidden' || state === 'exit' ? 0 : 1;
    const isStagger = 'staggerChildren' in transition || 'delayChildren' in transition;
    reduced[state] = {
      ...kept,
      transition: isStagger
        ? { staggerChildren: 0, delayChildren: 0 }
        : { duration: DURATION.fast, ease: EASE.out },
    };
  }
  return reduced;
}

export const motionVariants = (variants, reduce) => (reduce ? reduceVariants(variants) : variants);

export function countAt(from, to, progress) {
  const p = Math.min(1, Math.max(0, progress));
  return from + (to - from) * p;
}

export function formatCount(value, { decimals = 0, prefix = '', suffix = '', locale = 'en-IN' } = {}) {
  const number = value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${prefix}${number}${suffix}`;
}

/** Anything that is not a finite number counts as 0, so a KPI that has not loaded yet never throws. */
export const safeNumber = (value) => (Number.isFinite(value) ? value : 0);

/** Where a count-up starts: at its final value under reduced motion, otherwise at `from`. */
export const initialShown = ({ reduce, value, from }) => (reduce ? value : from);
