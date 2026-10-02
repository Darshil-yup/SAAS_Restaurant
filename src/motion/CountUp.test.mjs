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
  server: { middlewareMode: true, hmr: false, watch: null },
});
after(() => server.close());

test('CountUp starts from `from` visually and exposes the final value to screen readers', async () => {
  const { CountUp } = await server.ssrLoadModule('/src/motion/index.js');
  const html = renderToString(createElement(CountUp, { value: 98.4, decimals: 1, suffix: '%' }));
  assert.match(html, /<span class="sr-only">98\.4%<\/span>/);
  assert.match(html, /aria-hidden="true"[^>]*>0\.0%<\/span>/);
});

test('motion barrel exports presets and the hook', async () => {
  const m = await server.ssrLoadModule('/src/motion/index.js');
  for (const name of ['fadeRise', 'slideInRight', 'staggerContainer', 'reduceVariants',
    'useMotionPresets', 'CountUp']) {
    assert.ok(name in m, `index.js should export ${name}`);
  }
});
