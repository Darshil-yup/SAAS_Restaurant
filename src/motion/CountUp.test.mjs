import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('../..', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  cacheDir: 'node_modules/.vite-motion-test',
  plugins: [react()],
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
after(() => server.close());

test('CountUp starts from `from` visually and exposes the final value to screen readers', async () => {
  const { CountUp } = await server.ssrLoadModule('/src/motion/index.js');
  const html = renderToString(createElement(CountUp, { value: 98.4, decimals: 1, suffix: '%' }));
  assert.match(html, /<span class="sr-only">98\.4%<\/span>/);
  assert.match(html, /aria-hidden="true"[^>]*>0\.0%<\/span>/);
});

test('CountUp renders 0 instead of throwing when the value is missing or not a number', async () => {
  const { CountUp } = await server.ssrLoadModule('/src/motion/index.js');
  for (const value of [undefined, null, NaN, Infinity]) {
    const html = renderToString(createElement(CountUp, { value, prefix: '₹' }));
    assert.match(html, /<span class="sr-only">₹0<\/span>/, String(value));
    assert.match(html, /aria-hidden="true"[^>]*>₹0<\/span>/, String(value));
  }
});

test('CountUp reserves the width of its final text so the count does not shift neighbours', async () => {
  const { CountUp } = await server.ssrLoadModule('/src/motion/index.js');
  const html = renderToString(createElement(CountUp, { value: 45904, prefix: '₹' }));
  assert.match(html, /min-width:7ch/); // "₹45,904" is 7 characters
  assert.match(html, /display:inline-block/);
  assert.match(html, /font-variant-numeric:tabular-nums/);
});

test('motion barrel exports presets and the hook', async () => {
  const m = await server.ssrLoadModule('/src/motion/index.js');
  for (const name of ['fadeRise', 'slideInRight', 'staggerContainer', 'reduceVariants',
    'useMotionPresets', 'CountUp']) {
    assert.ok(name in m, `index.js should export ${name}`);
  }
});
