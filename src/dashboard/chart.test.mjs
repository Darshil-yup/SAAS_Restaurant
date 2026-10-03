import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartPoints, linePath, areaPath, nearestIndex, axisTicks } from './chart.js';

test('axisTicks labels at most seven evenly spaced points', () => {
  assert.deepEqual(axisTicks(24), [0, 4, 8, 12, 16, 20]);
  assert.deepEqual(axisTicks(7), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(axisTicks(30), [0, 5, 10, 15, 20, 25]);
  assert.deepEqual(axisTicks(12), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(axisTicks(0), []);
});

test('chartPoints: the largest value touches the top padding, zero sits on the baseline', () => {
  const pts = chartPoints([0, 50, 100], { width: 200, height: 100, padX: 10, padTop: 20, padBottom: 10 });
  assert.deepEqual(pts.map((p) => p.x), [10, 100, 190]);
  assert.deepEqual(pts.map((p) => p.y), [90, 55, 20]);
  assert.deepEqual(pts.map((p) => p.value), [0, 50, 100]);
});

test('chartPoints: all-zero data is flat on the baseline, one point is centred', () => {
  const flat = chartPoints([0, 0, 0], { width: 100, height: 60, padX: 0, padTop: 10, padBottom: 10 });
  assert.deepEqual(flat.map((p) => p.y), [50, 50, 50]);
  const one = chartPoints([7], { width: 100, height: 60 });
  assert.equal(one[0].x, 50);
  assert.deepEqual(chartPoints([]), []);
});

test('linePath: M then one smooth C per segment, no NaN', () => {
  const d = linePath(chartPoints([1, 3, 2, 5]));
  assert.match(d, /^M /);
  assert.equal((d.match(/ C /g) || []).length, 3);
  assert.doesNotMatch(d, /NaN/);
  assert.equal(linePath([]), '');
  assert.match(linePath(chartPoints([4])), /^M [\d.]+ [\d.]+$/);
});

test('areaPath closes the line down to the baseline', () => {
  const pts = chartPoints([1, 2, 3], { width: 100, height: 50, padX: 0, padTop: 0, padBottom: 0 });
  const d = areaPath(pts, 50);
  assert.ok(d.startsWith(linePath(pts)));
  assert.ok(d.endsWith('L 100 50 L 0 50 Z'));
  assert.equal(areaPath([], 10), '');
});

test('nearestIndex finds the closest point by x', () => {
  const pts = chartPoints([1, 2, 3, 4], { width: 300, height: 50, padX: 0, padTop: 0, padBottom: 0 });
  assert.equal(nearestIndex(pts, -20), 0);
  assert.equal(nearestIndex(pts, 140), 1);
  assert.equal(nearestIndex(pts, 160), 2);
  assert.equal(nearestIndex(pts, 999), 3);
});
