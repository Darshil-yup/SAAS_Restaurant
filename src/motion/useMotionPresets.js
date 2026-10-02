import { useMemo } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  backdrop, cardInteraction, fadeIn, fadeRise, motionVariants, scaleIn,
  slideInRight, slideUp, staggerContainer,
} from './presets.js';

/** Presets already adjusted for the user's prefers-reduced-motion setting. */
export function useMotionPresets() {
  const reduce = !!useReducedMotion();
  return useMemo(() => ({
    reduce,
    fadeRise: motionVariants(fadeRise, reduce),
    fadeIn: motionVariants(fadeIn, reduce),
    scaleIn: motionVariants(scaleIn, reduce),
    slideInRight: motionVariants(slideInRight, reduce),
    slideUp: motionVariants(slideUp, reduce),
    backdrop: motionVariants(backdrop, reduce),
    stagger: (gap, delay) => motionVariants(staggerContainer(gap, delay), reduce),
    card: reduce ? {} : cardInteraction,
  }), [reduce]);
}
