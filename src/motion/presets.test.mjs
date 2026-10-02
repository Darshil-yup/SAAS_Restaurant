import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from './presets.js';

const VARIANTS = { fadeRise: P.fadeRise, fadeIn: P.fadeIn, scaleIn: P.scaleIn,
  slideInRight: P.slideInRight, slideUp: P.slideUp, backdrop: P.backdrop };
const ALLOWED = new Set(['opacity', 'x', 'y', 'scale', 'transition']);
const MOVEMENT = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotate'];

test('variants animate only transform/opacity properties', () => {
  for (const [name, variants] of Object.entries(VARIANTS)) {
    for (const [state, def] of Object.entries(variants)) {
      for (const key of Object.keys(def)) {
        assert.ok(ALLOWED.has(key), `${name}.${state} animates "${key}"`);
      }
    }
  }
});

test('tween durations stay within 150–350 ms', () => {
  for (const [name, variants] of Object.entries(VARIANTS)) {
    for (const [state, def] of Object.entries(variants)) {
      const d = def.transition?.duration;
      if (d !== undefined) assert.ok(d >= 0.15 && d <= 0.35, `${name}.${state} duration ${d}`);
    }
  }
});

test('springs are finite and not wobbly (damping ratio 0.6–1.2)', () => {
  for (const [name, s] of Object.entries(P.SPRING)) {
    assert.equal(s.type, 'spring');
    const ratio = s.damping / (2 * Math.sqrt(s.stiffness * (s.mass ?? 1)));
    assert.ok(ratio >= 0.6 && ratio <= 1.2, `${name} damping ratio ${ratio.toFixed(2)}`);
  }
});

test('every list/sheet variant defines hidden and show; sheets also define exit', () => {
  for (const v of Object.values(VARIANTS)) assert.ok(v.hidden && v.show);
  assert.ok(P.slideInRight.exit && P.slideUp.exit && P.backdrop.exit);
});

test('staggerContainer defaults to 0.06s and honours arguments', () => {
  assert.equal(P.staggerContainer().show.transition.staggerChildren, 0.06);
  const c = P.staggerContainer(0.1, 0.2);
  assert.equal(c.show.transition.staggerChildren, 0.1);
  assert.equal(c.show.transition.delayChildren, 0.2);
});

test('reduceVariants removes all movement and keeps a short fade', () => {
  for (const [name, variants] of Object.entries(VARIANTS)) {
    const reduced = P.reduceVariants(variants);
    for (const [state, def] of Object.entries(reduced)) {
      for (const key of MOVEMENT) assert.ok(!(key in def), `${name}.${state} still has ${key}`);
      assert.equal(def.transition.duration, P.DURATION.fast);
    }
  }
  const sheet = P.reduceVariants(P.slideInRight);
  assert.equal(sheet.hidden.opacity, 0);
  assert.equal(sheet.show.opacity, 1);
  assert.equal(sheet.exit.opacity, 0);
});

test('reduceVariants zeroes stagger so lists appear together', () => {
  const reduced = P.reduceVariants(P.staggerContainer(0.06, 0.2));
  assert.deepEqual(reduced.show.transition, { staggerChildren: 0, delayChildren: 0 });
});

test('motionVariants passes variants through unless reduce is true', () => {
  assert.equal(P.motionVariants(P.fadeRise, false), P.fadeRise);
  assert.deepEqual(P.motionVariants(P.fadeRise, true), P.reduceVariants(P.fadeRise));
});

test('countAt interpolates and clamps progress', () => {
  assert.equal(P.countAt(0, 100, 0.5), 50);
  assert.equal(P.countAt(10, 20, -1), 10);
  assert.equal(P.countAt(10, 20, 2), 20);
  assert.equal(P.countAt(100, 0, 0.25), 75);
});

test('formatCount groups digits, rounds, and adds prefix/suffix', () => {
  assert.equal(P.formatCount(1234567, { locale: 'en-US' }), '1,234,567');
  assert.equal(P.formatCount(1234567), '12,34,567'); // default en-IN lakh grouping
  assert.equal(P.formatCount(98.44, { decimals: 1, suffix: '%' }), '98.4%');
  assert.equal(P.formatCount(5, { decimals: 1 }), '5.0');
  assert.equal(P.formatCount(28420, { prefix: '₹', locale: 'en-US' }), '₹28,420');
});

test('safeNumber turns anything that is not a finite number into 0', () => {
  for (const bad of [undefined, null, NaN, Infinity, -Infinity, '12', {}]) assert.equal(P.safeNumber(bad), 0, String(bad));
  assert.equal(P.safeNumber(0), 0);
  assert.equal(P.safeNumber(-4.5), -4.5);
  assert.equal(P.safeNumber(45904), 45904);
});

test('reduced motion starts a count-up at its final value, full motion at `from`', () => {
  assert.equal(P.initialShown({ reduce: true, value: 90, from: 0 }), 90);
  assert.equal(P.initialShown({ reduce: false, value: 90, from: 5 }), 5);
});

test('reduceVariants treats custom states as visible and only hidden/exit as hidden', () => {
  const custom = P.reduceVariants({ rest: { scale: 1 }, pressed: { scale: 0.96 } });
  for (const state of ['rest', 'pressed']) {
    assert.equal(custom[state].opacity, 1, `${state} must stay visible`);
    assert.ok(!('scale' in custom[state]), `${state} must lose its movement`);
  }
  const named = P.reduceVariants({ hidden: { x: 10 }, show: { x: 0 }, exit: { x: -10 } });
  assert.deepEqual([named.hidden.opacity, named.show.opacity, named.exit.opacity], [0, 1, 0]);
});
