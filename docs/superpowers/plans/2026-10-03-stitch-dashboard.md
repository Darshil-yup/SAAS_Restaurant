# Stitch Redesign — Plan 2: Owner Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the owner dashboard (`dashboard.html`) to the Stitch "Luminous Culinary OS" Owner Overview: sidebar shell, glass KPI cards with count-up and sparkline, a revenue chart with a range switch, live kitchen tickets, floor, best sellers and billed orders. Use only data `GET /dashboard-data` already returns, and fix the cascade bug that hides every shadcn button's background.

**Architecture:** Pure derivation modules (`derive.js`, `chart.js`) turn the hub's tickets into KPI figures, time series, best sellers and SVG geometry; they are unit-tested with `node --test`. The data layer is extracted unchanged into a hook. Small presentational components (shell, KPI row, chart, panels) read only props and are rendered through Vite SSR in tests. One stylesheet, `src/dashboard/dashboard.css`, lives entirely in `@layer components` and uses tokens only. Framer Motion supplies the entrance stagger, count-up, range pill and list enter/exit through the existing `src/motion/` module.

**Tech Stack:** Vite 6, React 19, Tailwind v4, `framer-motion` 13.1, `lucide-react`, `node --test` (Node 25).

**Spec:** `docs/superpowers/specs/2026-10-02-stitch-redesign-design.md` (§1 Foundation rules, §2 step 2 "Owner dashboard", §3 Verification). Foundation: `docs/superpowers/plans/2026-10-02-stitch-foundation.md` (done). Design reference (local only, not in the repo): `C:\Users\darsh\AppData\Local\Temp\stitch\Owner_Overview_Executive_Dashboard_2219d9d3.html`.

## Global Constraints

- Primary color is `#ff5722` everywhere. Small orange text and icons use `--color-primary-ink`, never `--color-primary`.
- Untouched: `hub_server/`, `src/context/PosContext.jsx`, `src/services/*`, `public/sw.js`, `public/manifest.json`.
- No new runtime or dev dependencies. No chart library, no CDN, no external images.
- Dashboard data: only fields `GET /dashboard-data` returns (see Data Contract). No fabricated or placeholder figures. The data layer keeps the same endpoint, 10 s poll, `/live` WebSocket and cloud fallback; the only differences are the three listed in Task 4.
- Motion: respect `prefers-reduced-motion`; animate only `transform` and `opacity`; tween durations 150–350 ms (CSS hover transitions at most 250 ms).
- Touch targets: on coarse pointers every control is at least 48 px (`@media (pointer: coarse)`). Keyboard focus rings come from the global `:focus-visible` rule in `@layer base`.
- Colours, radii and shadows come from design tokens. `src/dashboard/dashboard.css` contains no raw hex or `rgb()`.
- Glass (`backdrop-filter`) only on app chrome and cards. Never nest glass; rows inside a card are solid.
- Text contrast >= 4.5:1 for the text tokens, light and dark (tested).
- The repo has no UI test runner: pure logic is unit-tested, components are SSR-rendered in tests, and looks are verified by the controller in a real browser.
- Never stage `hub_server/data/*.json`. Always `git add` explicit paths.
- Commit messages end with the exact line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` (commit command shown in each task).
- Shell is Git Bash on Windows. Work from the worktree root (your current directory) with relative paths; do not `cd` out of it. CSS files may have CRLF line endings, so tests must not depend on `\n`.
- The first run of an SSR suite takes up to a minute while Vite warms its cache; later runs take about ten seconds.
- Per `.agents/rules/darshil_documentation_rule.md`, the controller (not an implementer) writes the report and README row after Task 9.

## Data Contract (what `GET /dashboard-data` returns, verified against a live hub)

```
restaurant        { name, city, currency?, pairing_code?, ... }   // currency is usually absent: default '₹'
tables[]          { id, name, section, capacity, status: 'available'|'kot'|'ready'|'occupied', activeOrderTotal, occupiedSince? (ISO string) }
active_tickets[]  { id, ticket_number, table_name, status: 'in_progress'|'ready', items[], total_amount, created_by_waiter?, created_at }
completed_tickets[] { id, ticket_number, table_name, items[], total_amount, created_at, updated_at }   // every billed ticket the hub still stores, not only today's
items[]           { id, name, qty, price }                                // price is per unit
running_total     number                                                  // sum of ALL completed tickets (not today)
connected_devices number
sync_status       { online, queued, quarantined, isSyncing, last_synced_at }
```

## Rulings made while planning

Each is recorded in the ledger as `Ruling:`; the controller lists them in the final message.

1. **Today's sales come from today's billed tickets.** `running_total` adds up every ticket the hub ever stored (38 bills across five weeks on the reference hub) while the card says "Today's sales". The card shows today's total (local midnight to now) and keeps the hub-wide figure in its footer. Cost if wrong: the headline differs from before (₹0 on a day without sales); revert by using `sales.allTimeTotal` in `KpiRow.jsx`.
2. **Chart ranges are Today (hourly), 7 days, 30 days, 12 weeks; the default is the narrowest range that has sales.** Stitch's "MTD" is dropped because month-to-date is empty at the start of every month and the hub keeps all history. Cost: none (display only).
3. **Nothing without data.** Stitch's search box, notification bell, profile chip, covers/guests, pacing benchmark, ratings, food cost and photos are omitted: the hub provides none of it and the spec bans fabricated data. The sidebar lists only surfaces that exist (Overview, Kitchen display, Waiter app). Cost: the page is simpler than the mock-up.
4. **The cloud-sync card is worded truthfully**: the value is the queued count, the label is "All synced", "Waiting to sync" or "Offline, queued" (it used to say "Supabase synced" with 10 queued). Cost: wording differs.
5. **Cascade strategy**: element-level resets live in `@layer base`; app component classes stay unlayered; surface stylesheets use `@layer components`; `html`, `body` and `::selection` stay unlayered. Cost: shadcn `Button` variants now render as designed everywhere (waiter app, dialogs, theme toggle), a visible change on screens this plan does not redesign. The controller checks them.
6. **Semantic contrast fixes**: light `--color-warning-text` `#a06800` → `#9c6500` and light `--color-legal-link` `#428bff` → `#1a5fc2`. `--color-muted-soft` is left alone (placeholder/disabled grey, WCAG-exempt) and excluded from the new test with a comment. Cost: imperceptible colour shifts.
7. **Data hook extracted unchanged**, except it records `lastUpdated`, exposes `refresh`, and a non-OK hub response now takes the offline/cloud path (it used to leave the page on "Connecting" with no message). Cost: a 4xx now shows the offline banner.
8. **KPI numbers use the display font (Syne)** with their final width reserved in `ch`; the old monospace numerals are gone. Cost: none.
9. **Lists are ordered for display**: Active KOTs oldest first, Billed orders newest first and capped at 50 rows. Cost: the order differs from the hub's insertion order.
10. **No chart library**: a hand-rolled SVG keeps the page offline-first with no new dependency.
11. **The hard-coded demo pairing code fallback (`MJW-7492`) is dropped.** The pairing code shows only when the hub provides one. Cost: none (it used to display a made-up code).

## File Structure

| File | Responsibility |
|---|---|
| `design-system/test/cascade.test.mjs` (create) | Fails if a bare element or global-state rule sits outside an `@layer` |
| `design-system/css/components.css` (modify) | Element resets move into `@layer base` |
| `design-system/README.md` (modify) | Documents the cascade-layer strategy |
| `src/motion/presets.js` (modify) | `safeNumber`, `initialShown` |
| `src/motion/CountUp.jsx` (modify) | Tolerates missing values, reserves its final width |
| `src/motion/presets.test.mjs`, `src/motion/CountUp.test.mjs` (modify) | Tests for the above |
| `design-system/test/tokens.test.mjs` (modify) | Semantic-token contrast guard |
| `design-system/css/tokens.css` (modify) | Two light-theme values reach AA |
| `src/dashboard/derive.js` (create) | Pure derivations: ranges, series, sales, best sellers, ages, copy |
| `src/dashboard/chart.js` (create) | Pure SVG geometry |
| `src/dashboard/derive.test.mjs`, `chart.test.mjs` (create) | Unit tests |
| `src/dashboard/useDashboardData.js` (create) | Data layer extracted from the view |
| `src/dashboard/useNow.js` (create) | Ticking clock for ages and freshness |
| `src/dashboard/dashboard.css` (create) | The only stylesheet, `@layer components`, tokens only |
| `src/dashboard/states.jsx` (create) | Banner, EmptyState, skeletons |
| `src/dashboard/DashboardShell.jsx` (create) | Sidebar, top bar, compact nav, page header |
| `src/dashboard/Sparkline.jsx`, `KpiRow.jsx` (create) | Headline numbers |
| `src/dashboard/RevenueChart.jsx` (create) | Range switch, area chart, tooltip, metrics |
| `src/dashboard/FloorGrid.jsx`, `LiveOrders.jsx`, `BilledOrders.jsx`, `TopDishes.jsx` (create) | Panels |
| `src/dashboard/dashboard.test.mjs` (create) | SSR render tests, grown task by task |
| `src/dashboard/HubDashboardView.jsx` (replace) | Composition only |
| `src/dashboard_main.jsx` (modify) | Imports `dashboard.css` |
| `package.json` (modify) | `test` script includes `src/dashboard` |

---

### Task 1: Move element resets into `@layer base` (F-1) with a guard test

**Files:**
- Create: `design-system/test/cascade.test.mjs`
- Modify: `design-system/css/components.css` (the `button`, `input/select/textarea`, `::selection`, `:focus-visible` rules near the top)
- Modify: `design-system/README.md` (append a section)

**Interfaces:**
- Produces: the rule "element-level resets live in `@layer base`", enforced by `cascade.test.mjs`. Later tasks put new surface CSS in `@layer components`.

- [ ] **Step 1: Write the failing test**

Create `design-system/test/cascade.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Top-level `{ header, body }` blocks of a stylesheet fragment (at-rule statements are skipped). */
function topLevelBlocks(src) {
  const blocks = [];
  let start = 0;
  let i = 0;
  while (i < src.length) {
    if (src[i] === ';') {
      start = i + 1;
      i += 1;
    } else if (src[i] === '{') {
      let depth = 1;
      let j = i + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth += 1;
        else if (src[j] === '}') depth -= 1;
        j += 1;
      }
      blocks.push({ header: src.slice(start, i).trim(), body: src.slice(i + 1, j - 1) });
      start = j;
      i = j;
    } else {
      i += 1;
    }
  }
  return blocks;
}

/** Selectors of rules that sit outside every @layer (recurses into @media / @supports). */
export function unlayeredSelectors(css) {
  const found = [];
  for (const { header, body } of topLevelBlocks(stripComments(css))) {
    if (/^@(media|supports)\b/.test(header)) found.push(...unlayeredSelectors(body));
    else if (!header.startsWith('@')) found.push(...header.split(',').map((s) => s.trim()).filter(Boolean));
  }
  return found;
}

// An unlayered rule beats every Tailwind utility whatever its specificity, so element-level
// resets must live in @layer base. html/body/::selection are allowed: no utility targets them.
const ELEMENTS = /^(button|input|select|textarea|a|label|img|svg|table|th|td|ul|ol|li|p|form|h[1-6])(?![\w-])/;
const GLOBAL_STATE = /^:(focus|focus-visible|hover|active|disabled)\b/;

const SHEETS = [
  'design-system/css/tokens.css',
  'design-system/css/typography.css',
  'design-system/css/components.css',
  'src/index.css',
];

test('no stylesheet styles a bare element or global state outside an @layer', () => {
  for (const file of SHEETS) {
    const offenders = unlayeredSelectors(read(file)).filter((sel) => ELEMENTS.test(sel) || GLOBAL_STATE.test(sel));
    assert.deepEqual(offenders, [], `${file} has unlayered element rules: ${offenders.join(' | ')}`);
  }
});

test('the guard really catches an unlayered button rule and ignores layered ones', () => {
  assert.deepEqual(unlayeredSelectors('button { background: red; }'), ['button']);
  assert.deepEqual(unlayeredSelectors('@layer base { button { background: red; } }'), []);
  assert.deepEqual(unlayeredSelectors('@media (min-width: 1px) { a:hover { color: red; } }'), ['a:hover']);
  assert.deepEqual(unlayeredSelectors('.btn { color: red; } html, body { margin: 0; }'), ['.btn', 'html', 'body']);
  assert.ok(ELEMENTS.test('button') && ELEMENTS.test('a:hover') && !ELEMENTS.test('.btn button') && !ELEMENTS.test('body'));
  assert.ok(GLOBAL_STATE.test(':focus-visible') && !GLOBAL_STATE.test('::selection'));
});

test('components.css keeps the button, form-control and focus resets inside @layer base', () => {
  const css = stripComments(read('design-system/css/components.css'));
  const layered = topLevelBlocks(css).filter((b) => b.header === '@layer base').map((b) => b.body).join('\n');
  assert.match(layered, /\bbutton\s*\{[^}]*background:\s*transparent/);
  assert.match(layered, /input,\s*select,\s*textarea\s*\{/);
  assert.match(layered, /:focus-visible\s*\{[^}]*outline:/);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `node --test design-system/test/cascade.test.mjs`
Expected: 2 of 3 tests FAIL. The first reports `design-system/css/components.css has unlayered element rules: button | input | select | textarea | :focus-visible`; the third fails its first regex because nothing inside `@layer base` matches. The middle test (the guard checking itself) passes.

- [ ] **Step 3: Move the resets into the layer**

In `design-system/css/components.css`, replace exactly this block (the file may use CRLF line endings; match the text, not the endings):

```css
button {
  font-family: inherit;
  cursor: pointer;
  border: none;
  background: transparent;
  user-select: none;
}

input, select, textarea { font-family: inherit; }

::selection {
  background: var(--color-primary);
  color: var(--color-on-primary);
}

:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: var(--radius-xs);
}
```

with:

```css
/* Element-level resets live in @layer base so Tailwind utilities (and shadcn variants,
   which are utilities) can override them. Unlayered CSS beats every layer whatever its
   specificity, which is how a bare `button { background }` once blanked every shadcn
   Button. Keep resets here; app component classes (.btn, .card, ...) stay unlayered. */
@layer base {
  button {
    font-family: inherit;
    cursor: pointer;
    border: none;
    background: transparent;
    user-select: none;
  }

  input, select, textarea { font-family: inherit; }

  :focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
    border-radius: var(--radius-xs);
  }
}

::selection {
  background: var(--color-primary);
  color: var(--color-on-primary);
}
```

- [ ] **Step 4: Run the test and the build**

Run: `node --test design-system/test/cascade.test.mjs`
Expected: 3 tests pass.

Run: `npm run build`
Expected: the build succeeds (Tailwind processes the layered CSS).

- [ ] **Step 5: Document the strategy**

Open `design-system/README.md`, go to the end of the file, and append (leave one blank line before it):

```md
## Cascade layers

Tailwind v4 puts its utilities in `@layer utilities`, and **unlayered CSS beats every layer** whatever its specificity. So:

- Element-level resets (`button`, `input, select, textarea`, `:focus-visible`) live in `@layer base` in `components.css`. A bare `button { background: transparent }` outside a layer once blanked every shadcn `Button`, whose variants are utilities.
- App component classes (`.btn`, `.card`, `.glass`, ...) stay unlayered on purpose: they are the design system's own styles.
- New surface stylesheets (for example `src/dashboard/dashboard.css`) put everything in `@layer components`, so a utility on the same element still wins.
- `html`, `body` and `::selection` stay unlayered; no utility targets them.

`design-system/test/cascade.test.mjs` fails if a bare element selector, or a global `:focus`, `:hover`, `:active` or `:disabled` rule, appears outside a layer.
```

- [ ] **Step 6: Commit**

```bash
git add design-system/test/cascade.test.mjs design-system/css/components.css design-system/README.md
git commit -m "fix(design-system): move element resets into @layer base so utilities can override them" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```
Expected: the last command prints the subject and, after a blank line, the exact `Co-Authored-By` line.

---

### Task 2: `CountUp` tolerates missing values and reserves its width

**Files:**
- Modify: `src/motion/presets.js` (append two helpers)
- Replace: `src/motion/CountUp.jsx`
- Modify: `src/motion/presets.test.mjs` (insert two tests)
- Modify: `src/motion/CountUp.test.mjs` (insert two tests; add `ws: false`)

**Interfaces:**
- Produces: `safeNumber(value) -> number` (non-finite becomes 0); `initialShown({ reduce, value, from }) -> number`; `CountUp` renders `0` for a missing value and sets `min-width: <final text length>ch`.

- [ ] **Step 1: Write the failing tests**

In `src/motion/presets.test.mjs`, insert this immediately above the last test (`test('reduceVariants treats custom states as visible and only hidden/exit as hidden', ...`):

```js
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
```

In `src/motion/CountUp.test.mjs`, insert this immediately above `test('motion barrel exports presets and the hook', ...`:

```js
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
```

Also in `src/motion/CountUp.test.mjs`, change the Vite server option line

```js
  server: { middlewareMode: true, hmr: false, watch: null },
```

to

```js
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
```

(`ws: false` stops the test server from binding Vite's WebSocket port, which prints `Port 24678 is already in use` whenever a dev server is running.)

- [ ] **Step 2: Run them and watch them fail**

Run: `node --test src/motion/presets.test.mjs src/motion/CountUp.test.mjs`
Expected: FAIL: `P.safeNumber is not a function`, `P.initialShown is not a function`, and the two CountUp tests fail (the missing value throws; no `min-width`).

- [ ] **Step 3: Implement**

Append to the end of `src/motion/presets.js`:

```js

/** Anything that is not a finite number counts as 0, so a KPI that has not loaded yet never throws. */
export const safeNumber = (value) => (Number.isFinite(value) ? value : 0);

/** Where a count-up starts: at its final value under reduced motion, otherwise at `from`. */
export const initialShown = ({ reduce, value, from }) => (reduce ? value : from);
```

Replace the whole of `src/motion/CountUp.jsx` with:

```jsx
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
```

- [ ] **Step 4: Run the tests**

Run: `node --test src/motion/presets.test.mjs src/motion/CountUp.test.mjs`
Expected: all pass (13 preset tests + 4 CountUp tests), with no `Port 24678` line in the output.

- [ ] **Step 5: Commit**

```bash
git add src/motion/presets.js src/motion/CountUp.jsx src/motion/presets.test.mjs src/motion/CountUp.test.mjs
git commit -m "fix(motion): CountUp tolerates missing values and reserves its final width" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 3: Guard the semantic text and link tokens for contrast

**Files:**
- Modify: `design-system/test/tokens.test.mjs` (insert one test)
- Modify: `design-system/css/tokens.css` (two light-theme values)

**Interfaces:**
- Consumes: the helpers already in `tokens.test.mjs`: `light()`, `dark()`, `contrast(a, b)`.

- [ ] **Step 1: Write the failing test**

In `design-system/test/tokens.test.mjs`, insert this immediately above `test('glass and elevation tokens exist in both themes', ...`:

```js
test('semantic text and link tokens meet WCAG AA on their own tint and on the base surfaces', () => {
  // --color-muted-soft is deliberately absent: it is the placeholder/disabled grey, which WCAG exempts.
  for (const [theme, set] of [['light', light()], ['dark', dark()]]) {
    for (const family of ['error', 'success', 'warning', 'info']) {
      const text = set[`--color-${family}-text`];
      const grounds = [`--color-${family}-bg`, '--color-canvas', '--color-surface-card'];
      for (const ground of grounds) {
        const ratio = contrast(text, set[ground]);
        assert.ok(ratio >= 4.5, `${theme}: --color-${family}-text on ${ground} is ${ratio.toFixed(2)}:1`);
      }
    }
    for (const ground of ['--color-canvas', '--color-surface-card']) {
      const ratio = contrast(set['--color-legal-link'], set[ground]);
      assert.ok(ratio >= 4.5, `${theme}: --color-legal-link on ${ground} is ${ratio.toFixed(2)}:1`);
    }
  }
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `node --test design-system/test/tokens.test.mjs`
Expected: the new test FAILS with `light: --color-warning-text on --color-warning-bg is 4.42:1` (the legal link fails next, at 3.30:1, once warning is fixed). The other 8 tests pass.

- [ ] **Step 3: Fix the two light-theme values**

In the **light** `:root` block of `design-system/css/tokens.css` only (not the two dark blocks):

- change `--color-warning-text: #a06800;` to `--color-warning-text: #9c6500;`
- change `--color-legal-link: #428bff;` to `--color-legal-link: #1a5fc2;`

Then run `grep -rn "a06800" src design-system` and report every hit in your report file. Do not change `--chart-5`, `--color-warning-border` or any non-text use.

- [ ] **Step 4: Run the design-system tests**

Run: `node --test "design-system/test/**/*.test.mjs"`
Expected: all pass (the 9 token tests, including the new one, plus the cascade tests from Task 1).

- [ ] **Step 5: Commit**

```bash
git add design-system/test/tokens.test.mjs design-system/css/tokens.css
git commit -m "fix(design-system): lift warning text and legal link to AA contrast and guard semantic tokens" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 4: Dashboard data layer — derivations, chart geometry, data hook

**Files:**
- Create: `src/dashboard/derive.js`, `src/dashboard/derive.test.mjs`
- Create: `src/dashboard/chart.js`, `src/dashboard/chart.test.mjs`
- Create: `src/dashboard/useNow.js`, `src/dashboard/useDashboardData.js`
- Modify: `package.json` (`test` script)

**Interfaces:**
- Produces (used by every later task):
  - `derive.js`: `RANGES`, `rangeWindow`, `ticketTime`, `revenueSeries`, `salesSummary`, `defaultRange`, `widerRangeWithData`, `topDishes`, `tableStats`, `ticketAgeMinutes`, `formatAge`, `isStale`, `formatTicketTime`, `freshnessLabel`, `syncCopy`, `connectionCopy`, `itemsSummary`, `formatMoney`, `STALE_AFTER_MIN`.
  - `chart.js`: `chartPoints`, `linePath`, `areaPath`, `axisTicks`, `nearestIndex`.
  - `useNow(intervalMs = 10000) -> number`.
  - `useDashboardData() -> { hubUrl, hubData, connectionMode, isLoading, isRefreshing, lastFetchErr, lastUpdated, refresh }`.

- [ ] **Step 1: Write the failing tests**

Create `src/dashboard/derive.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RANGES, rangeWindow, revenueSeries, salesSummary, defaultRange, widerRangeWithData, topDishes,
  tableStats, ticketTime, ticketAgeMinutes, formatAge, isStale, formatTicketTime, freshnessLabel,
  syncCopy, connectionCopy, itemsSummary, formatMoney,
} from './derive.js';

// All fixtures are built with local-time constructors so the suite passes in any timezone.
const at = (daysAgo, hour = 12, minute = 0) => new Date(2026, 9, 2 - daysAgo, hour, minute).getTime();
const NOW = at(0, 22, 30);
const bill = (when, total, items = [], extra = {}) => ({
  id: `t${when}`, total_amount: total, items, created_at: new Date(when).toISOString(),
  updated_at: new Date(when).toISOString(), ...extra,
});

test('rangeWindow: today is local midnight to the next midnight; unknown ranges throw', () => {
  const { start, end } = rangeWindow('today', NOW);
  assert.equal(start, new Date(2026, 9, 2).getTime());
  assert.equal(end, new Date(2026, 9, 3).getTime());
  assert.throws(() => rangeWindow('1y', NOW), RangeError);
});

test('revenueSeries today: 24 hourly buckets, sums per hour, ignores other days', () => {
  const completed = [bill(at(0, 19, 15), 300), bill(at(0, 19, 45), 200), bill(at(0, 21, 5), 100), bill(at(1, 19, 15), 999)];
  const s = revenueSeries(completed, 'today', NOW);
  assert.equal(s.buckets.length, 24);
  assert.deepEqual([s.buckets[19].value, s.buckets[19].count], [500, 2]);
  assert.equal(s.buckets[21].value, 100);
  assert.equal(s.total, 600);
  assert.equal(s.count, 3);
  assert.equal(s.peakIndex, 19);
});

test('revenueSeries 7d / 30d / 12w place bills in the right bucket and drop the ones outside', () => {
  const week = revenueSeries([bill(at(0), 10), bill(at(3), 20), bill(at(6), 30), bill(at(7), 40)], '7d', NOW);
  assert.equal(week.buckets.length, 7);
  assert.deepEqual(week.buckets.map((b) => b.value), [30, 0, 0, 20, 0, 0, 10]);

  const month = revenueSeries([bill(at(29), 5), bill(at(30), 7)], '30d', NOW);
  assert.equal(month.buckets.length, 30);
  assert.equal(month.buckets[0].value, 5);
  assert.equal(month.total, 5);

  const weeks = revenueSeries([bill(at(83), 11), bill(at(84), 13), bill(at(0), 17)], '12w', NOW);
  assert.equal(weeks.buckets.length, 12);
  assert.equal(weeks.buckets[0].value, 11);
  assert.equal(weeks.buckets[11].value, 17);
  assert.equal(weeks.total, 28);
});

test('revenueSeries: empty input gives zero totals and no peak; unstamped bills are skipped', () => {
  const s = revenueSeries([{ id: 'x', total_amount: 50, items: [] }], 'today', NOW);
  assert.equal(s.total, 0);
  assert.equal(s.count, 0);
  assert.equal(s.peakIndex, -1);
  assert.equal(ticketTime({}), null);
});

test('salesSummary separates today from the hub-wide total', () => {
  const completed = [bill(at(0, 13), 400), bill(at(0, 14), 200), bill(at(20, 12), 1000), { id: 'old', total_amount: 100 }];
  const s = salesSummary(completed, NOW);
  assert.equal(s.todayTotal, 600);
  assert.equal(s.todayCount, 2);
  assert.equal(s.todayAvg, 300);
  assert.equal(s.allTimeTotal, 1700);
  assert.equal(s.allTimeCount, 4);
  assert.equal(s.lastSaleAt, at(0, 14));
  assert.deepEqual(salesSummary([], NOW), {
    todayTotal: 0, todayCount: 0, todayAvg: 0, allTimeTotal: 0, allTimeCount: 0, lastSaleAt: null,
  });
});

test('defaultRange picks the narrowest range that has sales; widerRangeWithData looks outward', () => {
  assert.equal(defaultRange([bill(at(0), 1)], NOW), 'today');
  assert.equal(defaultRange([bill(at(5), 1)], NOW), '7d');
  assert.equal(defaultRange([bill(at(20), 1)], NOW), '30d');
  assert.equal(defaultRange([bill(at(60), 1)], NOW), '12w');
  assert.equal(defaultRange([bill(at(400), 1)], NOW), 'today');
  assert.equal(defaultRange([], NOW), 'today');

  const data = [bill(at(20), 1)];
  assert.equal(widerRangeWithData(data, 'today', NOW), '30d');
  assert.equal(widerRangeWithData(data, '30d', NOW), '12w');
  assert.equal(widerRangeWithData(data, '12w', NOW), null);
  assert.equal(RANGES.length, 4);
});

test('topDishes ranks by quantity, then revenue, aggregates ids, honours the range', () => {
  const completed = [
    bill(at(0, 12), 0, [{ id: 'a', name: 'Alpha', qty: 3, price: 100 }, { id: 'b', name: 'Bravo', qty: 5, price: 120 }]),
    bill(at(0, 13), 0, [{ id: 'a', name: 'Alpha', qty: 2, price: 100 }, { id: 'c', name: 'Charlie', qty: 1, price: 50 },
      { id: 'z', name: 'Zero', qty: 0, price: 10 }]),
    bill(at(3, 13), 0, [{ id: 'c', name: 'Charlie', qty: 40, price: 50 }]),
  ];
  const today = topDishes(completed, 'today', NOW, 2);
  assert.deepEqual(today.map((d) => [d.rank, d.name, d.qty, d.revenue]), [[1, 'Bravo', 5, 600], [2, 'Alpha', 5, 500]]);
  assert.ok(Math.abs(today[0].share - 600 / 1150) < 1e-9);
  const week = topDishes(completed, '7d', NOW);
  assert.equal(week[0].name, 'Charlie');
  assert.equal(week.length, 3);
  assert.deepEqual(topDishes([], 'today', NOW), []);
});

test('tableStats counts statuses and occupancy', () => {
  const tables = [{ status: 'available' }, { status: 'kot' }, { status: 'ready' }, { status: 'occupied' }];
  assert.deepEqual(tableStats(tables), { total: 4, occupied: 3, inKitchen: 1, billReady: 1, open: 1, occupancyPct: 75 });
  assert.equal(tableStats().occupancyPct, 0);
});

test('ticket age: minutes, labels, staleness', () => {
  assert.equal(ticketAgeMinutes({ created_at: new Date(NOW - 5 * 60000).toISOString() }, NOW), 5);
  assert.equal(ticketAgeMinutes({}, NOW), null);
  assert.equal(ticketAgeMinutes({ created_at: new Date(NOW + 60000).toISOString() }, NOW), 0);
  const cases = [[0, 'just now'], [5, '5m'], [60, '1h'], [130, '2h 10m'], [1440, '1d'], [1500, '1d 1h'], [23065, '16d']];
  for (const [minutes, label] of cases) assert.equal(formatAge(minutes), label, `${minutes} min`);
  assert.equal(formatAge(null), '');
  assert.equal(isStale(719), false);
  assert.equal(isStale(720), true);
  assert.equal(isStale(null), false);
});

test('formatTicketTime says Today / Yesterday / a date', () => {
  assert.match(formatTicketTime(at(0, 18, 26), NOW), /^Today, /);
  assert.match(formatTicketTime(at(1, 18, 26), NOW), /^Yesterday, /);
  assert.match(formatTicketTime(at(14, 18, 26), NOW), /^\d{1,2} [A-Za-z]{3,4}, /); // en-IN writes "Sept"
  assert.equal(formatTicketTime(null, NOW), 'Time unknown');
});

test('freshness, sync and connection copy', () => {
  assert.equal(freshnessLabel(null, NOW), 'Not synced yet');
  assert.equal(freshnessLabel(NOW - 3000, NOW), 'Updated just now');
  assert.equal(freshnessLabel(NOW - 42000, NOW), 'Updated 42s ago');
  assert.equal(freshnessLabel(NOW - 190000, NOW), 'Updated 3m ago');

  assert.deepEqual(syncCopy({ online: true, queued: 0 }), { value: 0, label: 'All synced', tone: 'good' });
  assert.deepEqual(syncCopy({ online: true, queued: 10 }), { value: 10, label: 'Waiting to sync', tone: 'warn' });
  assert.deepEqual(syncCopy({ online: false, queued: 2 }), { value: 2, label: 'Offline, queued', tone: 'bad' });
  assert.deepEqual(syncCopy(undefined), { value: 0, label: 'Offline', tone: 'bad' });

  assert.equal(connectionCopy('lan').label, 'LAN hub live');
  assert.equal(connectionCopy('cloud').tone, 'info');
  assert.deepEqual(connectionCopy('disconnected', true), { label: 'Offline', tone: 'bad' });
  assert.deepEqual(connectionCopy('connecting'), { label: 'Connecting', tone: 'warn' });
});

test('itemsSummary truncates and formatMoney groups Indian-style', () => {
  const items = [{ qty: 2, name: 'Tikka' }, { qty: 1, name: '65' }, { qty: 4, name: 'Naan' }, { qty: 1, name: 'Chaas' }];
  assert.equal(itemsSummary(items), '2× Tikka, 1× 65, 4× Naan +1 more');
  assert.equal(itemsSummary(items.slice(0, 2)), '2× Tikka, 1× 65');
  assert.equal(itemsSummary(), '');
  assert.equal(formatMoney(45904), '₹45,904');
  assert.equal(formatMoney(100000), '₹1,00,000');
  assert.equal(formatMoney(undefined), '₹0');
  assert.equal(formatMoney(12.6, '$'), '$13');
});
```

Create `src/dashboard/chart.test.mjs`:

```js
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
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node --test src/dashboard/derive.test.mjs src/dashboard/chart.test.mjs`
Expected: FAIL: `Cannot find module './derive.js'` / `'./chart.js'`.

- [ ] **Step 3: Implement the two pure modules**

Create `src/dashboard/derive.js`:

```js
// Pure derivations for the owner dashboard. No React, no DOM, so every rule here is
// unit-tested with `node --test`. Day maths uses the viewer's local time and `now`
// is always injected, never read from the clock.

export const STALE_AFTER_MIN = 12 * 60;

export const RANGES = Object.freeze([
  { id: 'today', label: 'Today', unit: 'hour', title: 'Sales today, by hour', per: 'hour' },
  { id: '7d', label: '7 days', unit: 'day', title: 'Sales, last 7 days', per: 'day' },
  { id: '30d', label: '30 days', unit: 'day', title: 'Sales, last 30 days', per: 'day' },
  { id: '12w', label: '12 weeks', unit: 'week', title: 'Sales, last 12 weeks', per: 'week' },
]);

const dayStartOf = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const addDays = (ms, n) => {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
};
const addHours = (ms, n) => {
  const d = new Date(ms);
  d.setHours(d.getHours() + n);
  return d.getTime();
};

/** Completion time of a ticket in ms, or null when the hub gave no usable timestamp. */
export function ticketTime(ticket) {
  const ms = Date.parse(ticket?.updated_at || ticket?.created_at || '');
  return Number.isFinite(ms) ? ms : null;
}

/** [start, end) of a range, ending at tomorrow 00:00 so "today" is always included. */
export function rangeWindow(range, now) {
  const end = addDays(dayStartOf(now), 1);
  switch (range) {
    case 'today': return { start: addDays(end, -1), end };
    case '7d': return { start: addDays(end, -7), end };
    case '30d': return { start: addDays(end, -30), end };
    case '12w': return { start: addDays(end, -84), end };
    default: throw new RangeError(`unknown range: ${range}`);
  }
}

function bucketsFor(range, now) {
  const { start } = rangeWindow(range, now);
  const out = [];
  if (range === 'today') {
    for (let h = 0; h < 24; h++) out.push({ start: addHours(start, h), end: addHours(start, h + 1) });
  } else if (range === '12w') {
    for (let i = 0; i < 12; i++) out.push({ start: addDays(start, i * 7), end: addDays(start, (i + 1) * 7) });
  } else {
    const days = range === '7d' ? 7 : 30;
    for (let i = 0; i < days; i++) out.push({ start: addDays(start, i), end: addDays(start, i + 1) });
  }
  return out;
}

function bucketLabel(range, start) {
  const d = new Date(start);
  if (range === 'today') return d.toLocaleTimeString('en-IN', { hour: 'numeric' }).replace(/\s/g, '').toLowerCase();
  if (range === '7d') return d.toLocaleDateString('en-IN', { weekday: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Billed sales split into the buckets of `range`. `peakIndex` is -1 when nothing was sold. */
export function revenueSeries(completed, range, now) {
  const buckets = bucketsFor(range, now).map((b) => ({ ...b, value: 0, count: 0 }));
  for (const ticket of completed) {
    const at = ticketTime(ticket);
    if (at === null) continue;
    const bucket = buckets.find((b) => at >= b.start && at < b.end);
    if (!bucket) continue;
    bucket.value += Number(ticket.total_amount) || 0;
    bucket.count += 1;
  }
  const labelled = buckets.map((b) => ({ ...b, label: bucketLabel(range, b.start) }));
  let peakIndex = -1;
  labelled.forEach((b, i) => {
    if (b.value > 0 && (peakIndex < 0 || b.value > labelled[peakIndex].value)) peakIndex = i;
  });
  return {
    range,
    buckets: labelled,
    total: labelled.reduce((sum, b) => sum + b.value, 0),
    count: labelled.reduce((sum, b) => sum + b.count, 0),
    peakIndex,
  };
}

/**
 * Today's sales come from today's billed tickets. The hub's own `running_total`
 * adds up every ticket it has ever stored, so it is reported as `allTimeTotal`.
 */
export function salesSummary(completed, now) {
  const { start, end } = rangeWindow('today', now);
  let allTimeTotal = 0;
  let todayTotal = 0;
  let todayCount = 0;
  let lastSaleAt = null;
  for (const ticket of completed) {
    const amount = Number(ticket.total_amount) || 0;
    allTimeTotal += amount;
    const at = ticketTime(ticket);
    if (at === null) continue;
    if (lastSaleAt === null || at > lastSaleAt) lastSaleAt = at;
    if (at >= start && at < end) {
      todayTotal += amount;
      todayCount += 1;
    }
  }
  return {
    todayTotal,
    todayCount,
    todayAvg: todayCount ? todayTotal / todayCount : 0,
    allTimeTotal,
    allTimeCount: completed.length,
    lastSaleAt,
  };
}

const hasSalesIn = (completed, range, now) => {
  const { start, end } = rangeWindow(range, now);
  return completed.some((t) => {
    const at = ticketTime(t);
    return at !== null && at >= start && at < end;
  });
};

/** The narrowest range that has any sale, so the hero chart is never empty by default. */
export function defaultRange(completed, now) {
  for (const { id } of RANGES) if (hasSalesIn(completed, id, now)) return id;
  return 'today';
}

/** The next wider range that has sales, or null. Drives the empty-state hint. */
export function widerRangeWithData(completed, range, now) {
  const from = RANGES.findIndex((r) => r.id === range);
  for (const { id } of RANGES.slice(from + 1)) if (hasSalesIn(completed, id, now)) return id;
  return null;
}

/** Best sellers in a range, ranked by quantity, then revenue, then name. */
export function topDishes(completed, range, now, limit = 3) {
  const { start, end } = rangeWindow(range, now);
  const byDish = new Map();
  let revenueTotal = 0;
  for (const ticket of completed) {
    const at = ticketTime(ticket);
    if (at === null || at < start || at >= end) continue;
    for (const item of ticket.items || []) {
      const qty = Number(item.qty) || 0;
      if (qty <= 0) continue;
      const revenue = qty * (Number(item.price) || 0);
      const key = item.id ?? item.name;
      const row = byDish.get(key) || { id: key, name: item.name, qty: 0, revenue: 0 };
      row.qty += qty;
      row.revenue += revenue;
      byDish.set(key, row);
      revenueTotal += revenue;
    }
  }
  return [...byDish.values()]
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue || String(a.name).localeCompare(String(b.name)))
    .slice(0, limit)
    .map((dish, i) => ({ ...dish, rank: i + 1, share: revenueTotal ? dish.revenue / revenueTotal : 0 }));
}

export function tableStats(tables = []) {
  const count = (test) => tables.filter(test).length;
  const occupied = count((t) => t.status === 'kot' || t.status === 'ready' || t.status === 'occupied');
  return {
    total: tables.length,
    occupied,
    inKitchen: count((t) => t.status === 'kot'),
    billReady: count((t) => t.status === 'ready'),
    open: count((t) => t.status === 'available'),
    occupancyPct: tables.length ? Math.round((occupied / tables.length) * 100) : 0,
  };
}

/** Whole minutes since the ticket was created, or null without a usable timestamp. */
export function ticketAgeMinutes(ticket, now) {
  const ms = Date.parse(ticket?.created_at || '');
  return Number.isFinite(ms) ? Math.max(0, Math.floor((now - ms) / 60000)) : null;
}

export function formatAge(minutes) {
  if (minutes === null || minutes === undefined) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days}d ${restHours}h` : `${days}d`;
}

export const isStale = (minutes) => minutes !== null && minutes !== undefined && minutes >= STALE_AFTER_MIN;

export function formatTicketTime(ms, now) {
  if (!Number.isFinite(ms)) return 'Time unknown';
  const time = new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const today = dayStartOf(now);
  if (ms >= today) return `Today, ${time}`;
  if (ms >= addDays(today, -1)) return `Yesterday, ${time}`;
  const date = new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${date}, ${time}`;
}

export function freshnessLabel(updatedAt, now) {
  if (!updatedAt) return 'Not synced yet';
  const seconds = Math.max(0, Math.round((now - updatedAt) / 1000));
  if (seconds < 10) return 'Updated just now';
  if (seconds < 60) return `Updated ${seconds}s ago`;
  return `Updated ${Math.floor(seconds / 60)}m ago`;
}

export function syncCopy(sync = {}) {
  const queued = Number(sync.queued) || 0;
  if (!sync.online) return { value: queued, label: queued ? 'Offline, queued' : 'Offline', tone: 'bad' };
  if (queued > 0) return { value: queued, label: 'Waiting to sync', tone: 'warn' };
  return { value: 0, label: 'All synced', tone: 'good' };
}

export function connectionCopy(mode, hasError = false) {
  if (mode === 'lan') return { label: 'LAN hub live', tone: 'good' };
  if (mode === 'cloud') return { label: 'Cloud remote', tone: 'info' };
  return hasError ? { label: 'Offline', tone: 'bad' } : { label: 'Connecting', tone: 'warn' };
}

export function itemsSummary(items = [], max = 3) {
  const shown = items.slice(0, max).map((item) => `${item.qty}× ${item.name}`);
  const extra = items.length - shown.length;
  return extra > 0 ? `${shown.join(', ')} +${extra} more` : shown.join(', ');
}

export function formatMoney(amount, currency = '₹') {
  return `${currency}${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;
}
```

Create `src/dashboard/chart.js`:

```js
// Pure SVG geometry for the dashboard charts. Kept free of React so it can be
// unit-tested with `node --test`.

const round2 = (n) => Math.round(n * 100) / 100;

/** Map values onto a width x height box; the largest value touches `padTop`. */
export function chartPoints(values, { width = 640, height = 220, padX = 16, padTop = 28, padBottom = 12 } = {}) {
  const max = Math.max(0, ...values);
  const innerWidth = width - padX * 2;
  const innerHeight = height - padTop - padBottom;
  return values.map((value, i) => ({
    value,
    x: values.length === 1 ? width / 2 : padX + (innerWidth * i) / (values.length - 1),
    y: max === 0 ? padTop + innerHeight : padTop + innerHeight - (innerHeight * value) / max,
  }));
}

/** Smooth path through the points: horizontal tangents, so it never overshoots a value. */
export function linePath(points) {
  if (points.length === 0) return '';
  let d = `M ${round2(points[0].x)} ${round2(points[0].y)}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const mid = round2((a.x + b.x) / 2);
    d += ` C ${mid} ${round2(a.y)} ${mid} ${round2(b.y)} ${round2(b.x)} ${round2(b.y)}`;
  }
  return d;
}

/** The line closed down to `baselineY`, for the gradient fill under it. */
export function areaPath(points, baselineY) {
  if (points.length === 0) return '';
  const first = points[0];
  const last = points[points.length - 1];
  return `${linePath(points)} L ${round2(last.x)} ${round2(baselineY)} L ${round2(first.x)} ${round2(baselineY)} Z`;
}

/** Indices to label on the x axis: at most `max`, evenly spaced from the first point. */
export function axisTicks(count, max = 7) {
  const step = Math.max(1, Math.ceil(count / max));
  const out = [];
  for (let i = 0; i < count; i += step) out.push(i);
  return out;
}

/** Index of the point whose x is closest to `x` (used for the hover tooltip). */
export function nearestIndex(points, x) {
  let best = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i].x - x) < Math.abs(points[best].x - x)) best = i;
  }
  return best;
}
```

- [ ] **Step 4: Run the tests, also in other timezones**

Run: `node --test src/dashboard/derive.test.mjs src/dashboard/chart.test.mjs`
Expected: 18 tests pass.

Run: `TZ=America/Los_Angeles node --test src/dashboard/derive.test.mjs` and `TZ=Pacific/Auckland node --test src/dashboard/derive.test.mjs`
Expected: pass in both (fixtures use local-time constructors, and Auckland crosses a daylight-saving change inside the 12-week window).

- [ ] **Step 5: Create the two hooks**

Create `src/dashboard/useNow.js`:

```js
import { useEffect, useState } from 'react';

/** Current time in ms, refreshed every `intervalMs` so ages and "updated Ns ago" stay honest. */
export function useNow(intervalMs = 10000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
```

Create `src/dashboard/useDashboardData.js`:

```js
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCloudDashboardData, subscribeCloudRealtime, isCloudConfigured } from '../services/cloudDataService';

// Hub events that should trigger an immediate refetch.
const REFRESH_EVENTS = [
  'NEW_ORDER', 'order_created', 'TICKET_READY', 'order_ready', 'CLEAR_TABLE',
  'bill_cleared', 'order_cleared', 'SYNC_STATUS_CHANGE', 'TABLE_STATUS_CHANGE',
];

/**
 * Data layer of the owner dashboard, moved out of the view unchanged: LAN hub first,
 * Supabase cloud as the fallback, a 10 s poll plus the hub's /live WebSocket.
 * The only behavioural differences: it records when data last arrived, exposes
 * `refresh`, and a non-OK hub response now takes the offline path (it used to leave
 * the page on "Connecting" with no message).
 */
export function useDashboardData() {
  const hubUrl = typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:4000`
    : 'http://localhost:4000';

  const [hubData, setHubData] = useState(null);
  const [connectionMode, setConnectionMode] = useState('connecting'); // 'lan' | 'cloud' | 'disconnected'
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastFetchErr, setLastFetchErr] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const activeModeRef = useRef('connecting');

  const fetchDashboardData = useCallback(async () => {
    try {
      // 1. Attempt LAN Hub Direct Fetch
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${hubUrl}/dashboard-data`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error(`Hub responded ${res.status}`);

      const data = await res.json();
      setHubData(data);
      setConnectionMode('lan');
      activeModeRef.current = 'lan';
      setLastFetchErr('');
      setLastUpdated(Date.now());
      setIsLoading(false);
    } catch (lanErr) {
      // LAN unreachable — attempt Cloud Remote Mode Fallback
      if (isCloudConfigured()) {
        const cloudRes = await fetchCloudDashboardData().catch(() => ({ ok: false }));
        if (cloudRes.ok && cloudRes.data) {
          setHubData(cloudRes.data);
          setConnectionMode('cloud');
          activeModeRef.current = 'cloud';
          setLastFetchErr('');
          setLastUpdated(Date.now());
          setIsLoading(false);
          return;
        }
      }
      setConnectionMode('disconnected');
      activeModeRef.current = 'disconnected';
      setLastFetchErr('Hub server unreachable & Cloud sync offline');
    } finally {
      setIsLoading(false);
    }
  }, [hubUrl]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchDashboardData();
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchDashboardData]);

  useEffect(() => {
    fetchDashboardData();
    const interval = setInterval(fetchDashboardData, 10000);
    return () => clearInterval(interval);
  }, [fetchDashboardData]);

  useEffect(() => {
    const wsHost = hubUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    const wsUrl = `${wsHost}/live`;
    let ws = null;
    let isSubscribed = true;
    let cloudUnsub = null;

    const connectWs = () => {
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          console.log(`📊 Dashboard WS /live connected to ${wsUrl}`);
          fetchDashboardData();
        };
        ws.onmessage = (event) => {
          if (!isSubscribed) return;
          try {
            const msg = JSON.parse(event.data);
            if (REFRESH_EVENTS.includes(msg.type)) fetchDashboardData();
          } catch (err) {}
        };
        ws.onclose = () => {
          if (isSubscribed && activeModeRef.current === 'lan') {
            setTimeout(connectWs, 4000);
          }
        };
      } catch (err) {}
    };

    connectWs();

    // Also register cloud realtime listener for remote cloud mode updates
    cloudUnsub = subscribeCloudRealtime('11111111-1111-1111-1111-111111111111', () => {
      if (activeModeRef.current === 'cloud') {
        fetchDashboardData();
      }
    });

    return () => {
      isSubscribed = false;
      if (ws) ws.close();
      if (cloudUnsub) cloudUnsub();
    };
  }, [hubUrl, fetchDashboardData]);

  return { hubUrl, hubData, connectionMode, isLoading, isRefreshing, lastFetchErr, lastUpdated, refresh };
}
```

**Parity check (required).** The old logic is still in `src/dashboard/HubDashboardView.jsx` (it is replaced in Task 9). Compare it with the hook line by line and record the result in your report. These must be identical: the URL (`<protocol>//<hostname>:4000/dashboard-data`), the 3500 ms abort, the cloud fallback condition (`isCloudConfigured()` then `fetchCloudDashboardData()`), the `'Hub server unreachable & Cloud sync offline'` message, the 10 s poll, the `/live` WebSocket URL, the list of refresh events, the 4 s reconnect only while in LAN mode, and the cloud realtime subscription id. These are the only intended differences: (a) `lastUpdated` is set on each successful fetch, (b) `refresh` and `isRefreshing` exist, (c) a non-OK response throws into the same `catch` as a network error.

- [ ] **Step 6: Add the dashboard suite to `npm test`**

In `package.json`, change the `test` script to:

```json
    "test": "node --test \"hub_server/test/**/*.test.mjs\" \"design-system/test/**/*.test.mjs\" \"src/motion/**/*.test.mjs\" \"src/dashboard/**/*.test.mjs\""
```

Run: `node --test "src/dashboard/**/*.test.mjs"`
Expected: 18 tests pass.

- [ ] **Step 7: Commit**

```bash
git add src/dashboard/derive.js src/dashboard/derive.test.mjs src/dashboard/chart.js src/dashboard/chart.test.mjs src/dashboard/useNow.js src/dashboard/useDashboardData.js package.json
git commit -m "feat(dashboard): data layer with derived sales, ranges, chart geometry and the data hook" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 5: Stylesheet, shell and states

**Files:**
- Create: `src/dashboard/dashboard.css`, `src/dashboard/states.jsx`, `src/dashboard/DashboardShell.jsx`
- Create: `src/dashboard/dashboard.test.mjs` (preamble + the shell/states tests; later tasks append)
- Modify: `design-system/test/cascade.test.mjs` (add the new stylesheet to the guard's list)

**Interfaces:**
- Consumes: `connectionCopy`, `freshnessLabel` (Task 4); `LiveClock`, `ThemeToggle` (existing).
- Produces: `DashboardShell({ restaurant, hubUrl, connectionMode, hasError, devices, lastUpdated, now, isRefreshing, onRefresh, banners, children })`, `NAV_ITEMS`; `Banner({ tone, actionLabel, onAction, children })`, `EmptyState({ title, actionLabel, onAction, children })`, `SkeletonBlock({ style })`, `DashboardSkeleton()`; every `dash-*` class used by later tasks (all defined in `dashboard.css`).

- [ ] **Step 1: Write the failing tests**

Create `src/dashboard/dashboard.test.mjs` with the shared preamble (server, helpers, fixtures) and the first three tests:

```js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

// Renders the dashboard components through Vite SSR. There is no browser here, so these
// tests pin structure, copy and derived numbers; looks are verified in a real browser.
const root = fileURLToPath(new URL('../..', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  cacheDir: 'node_modules/.vite-dashboard-test',
  plugins: [react()],
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
after(() => server.close());

const load = (path) => server.ssrLoadModule(path);
// React separates adjacent text nodes with <!-- -->; drop them so assertions read naturally.
const render = (element) => renderToString(element).replace(/<!-- -->/g, '');

// Local-time fixtures so the suite passes in any timezone.
const at = (daysAgo, hour = 12, minute = 0) => new Date(2026, 9, 2 - daysAgo, hour, minute).getTime();
const NOW = at(0, 22, 30);
const iso = (ms) => new Date(ms).toISOString();
const bill = (n, when, total, items) => ({
  id: `b${n}`, ticket_number: n, table_name: `T${n}`, total_amount: total, items,
  created_at: iso(when), updated_at: iso(when), status: 'completed',
});
const completed = [
  bill(1, at(0, 13), 400, [{ id: 'a', name: 'Alpha', qty: 2, price: 100 }, { id: 'b', name: 'Bravo', qty: 1, price: 200 }]),
  bill(2, at(0, 19, 15), 200, [{ id: 'b', name: 'Bravo', qty: 1, price: 200 }]),
  bill(3, at(20, 12), 1100, [{ id: 'c', name: 'Charlie', qty: 11, price: 100 }]),
];
const active = [
  { id: 'k1', ticket_number: 90, table_name: 'T9', status: 'in_progress', total_amount: 440,
    items: [{ qty: 2, name: 'Tikka', price: 220 }], created_at: iso(NOW - 5 * 60000), created_by_waiter: 'Vikram' },
  { id: 'k2', ticket_number: 91, table_name: 'T2', status: 'ready', total_amount: 90,
    items: [{ qty: 1, name: 'Chaas', price: 90 }], created_at: iso(NOW - 20 * 86400000) },
];
const tables = [
  { id: 1, name: 'T1', capacity: 2, section: 'Main Hall', status: 'available', activeOrderTotal: 0 },
  { id: 2, name: 'T2', capacity: 4, section: 'Main Hall', status: 'kot', activeOrderTotal: 440, occupiedSince: iso(NOW - 3600000) },
  { id: 3, name: 'T3', capacity: 6, section: 'AC Room', status: 'ready', activeOrderTotal: 90 },
];

test('DashboardShell: Overview is current, venue, status, devices, freshness and pairing show', async () => {
  const { DashboardShell, NAV_ITEMS } = await load('/src/dashboard/DashboardShell.jsx');
  const html = render(h(DashboardShell, {
    restaurant: { name: 'Hotel Mejwani', city: 'Nagpur', pairing_code: 'ABC-123' },
    hubUrl: 'http://hub.local:4000', connectionMode: 'lan', devices: 6, lastUpdated: NOW - 42000, now: NOW,
    onRefresh() {},
  }, h('p', null, 'page body')));
  assert.equal(NAV_ITEMS.length, 3);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 2, 'sidebar and compact nav both mark Overview');
  assert.match(html, /<a href="\/dashboard\.html" class="dash-nav-item" aria-current="page">/);
  assert.match(html, /href="\/waiter\.html"/);
  assert.match(html, /Hotel Mejwani · Nagpur/);
  assert.match(html, /LAN hub live/);
  assert.match(html, /6 staff devices/);
  assert.match(html, /Updated 42s ago/);
  assert.match(html, /<dt>Pairing<\/dt><dd>ABC-123<\/dd>/);
  assert.match(html, /http:\/\/hub\.local:4000/);
  assert.match(html, /page body/);
  assert.match(html, /aria-label="Refresh now"/);
});

test('DashboardShell: no pairing line without a code, cloud mode names its source, refresh disables', async () => {
  const { DashboardShell } = await load('/src/dashboard/DashboardShell.jsx');
  const html = render(h(DashboardShell, {
    restaurant: { name: 'Cafe' }, hubUrl: 'http://x:4000', connectionMode: 'cloud', devices: 1, now: NOW, isRefreshing: true,
    onRefresh() {},
  }));
  assert.doesNotMatch(html, /<dt>Pairing<\/dt>/);
  assert.match(html, /Supabase cloud \(remote\)/);
  assert.match(html, /Cloud remote/);
  assert.match(html, /1 staff device(?!s)/);
  assert.match(html, /Not synced yet/);
  assert.match(html, /<button type="button" class="dash-icon-btn" disabled=""/);
});

test('states: Banner roles, EmptyState action, skeleton is announced as busy', async () => {
  const { Banner, EmptyState, DashboardSkeleton } = await load('/src/dashboard/states.jsx');
  const err = render(h(Banner, { tone: 'error', actionLabel: 'Retry now', onAction() {} }, 'Hub down'));
  assert.match(err, /role="alert"/);
  assert.match(err, /Hub down/);
  assert.match(err, />Retry now<\/button>/);
  const warn = render(h(Banner, { tone: 'warning' }, 'Heads up'));
  assert.match(warn, /role="status"/);
  assert.doesNotMatch(warn, /<button/);
  const empty = render(h(EmptyState, { title: 'Nothing', actionLabel: 'Do it', onAction() {} }, 'because'));
  assert.match(empty, /<strong>Nothing<\/strong>/);
  assert.match(empty, />Do it<\/button>/);
  assert.match(render(h(EmptyState, { title: 'Nothing' })), /^(?!.*<button)/s);
  const skeleton = render(h(DashboardSkeleton));
  assert.match(skeleton, /aria-busy="true"/);
  assert.match(skeleton, /dash-skel/);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: FAIL: `Failed to load url /src/dashboard/DashboardShell.jsx` (and `states.jsx`).

- [ ] **Step 3: Create the stylesheet**

Create `src/dashboard/dashboard.css`:

```css
/* Owner dashboard: Stitch "Luminous Culinary OS" layout.

   Everything sits in @layer components, so a Tailwind utility on the same element still
   wins. Colours, radii and shadows come from the design tokens (no raw hex). Glass is used
   on the app chrome and the cards only; rows inside a card are solid, because backdrop blur
   must not nest or sit on a scrolling list. Motion is limited to transform and opacity. */

@layer components {
  .dash-root {
    --dash-sidebar-w: 17rem;
    --dash-topbar-h: 4.5rem;
    min-height: 100vh;
    background: var(--color-canvas);
    color: var(--color-ink);
    font-family: var(--font-body);
  }

  /* ── Sidebar (>= 1024px) ── */
  .dash-sidebar {
    display: none;
    position: fixed;
    inset: 0 auto 0 0;
    width: var(--dash-sidebar-w);
    flex-direction: column;
    justify-content: space-between;
    background: var(--glass-bg);
    -webkit-backdrop-filter: blur(var(--glass-blur));
    backdrop-filter: blur(var(--glass-blur));
    border-right: 1px solid var(--glass-border);
    z-index: 40;
  }
  .dash-brand {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: var(--dash-topbar-h);
    padding: 0 1.5rem;
    border-bottom: 1px solid var(--glass-border);
  }
  .dash-brand-mark {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: var(--radius-full);
    background: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: var(--shadow-cta);
  }
  .dash-brand-name {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.01em;
  }
  .dash-brand-sub { margin-top: 0.25rem; color: var(--color-primary-ink); }
  .dash-nav { display: flex; flex-direction: column; gap: 0.25rem; padding: 1rem; }
  .dash-nav-title { padding: 0.5rem 0.75rem 0.25rem; color: var(--color-muted); }
  .dash-nav-item {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 1rem;
    border-radius: 0.75rem;
    color: var(--color-muted);
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: none;
  }
  .dash-nav-item:hover { background: var(--color-surface-strong); color: var(--color-ink); }
  .dash-nav-item[aria-current='page'] {
    background: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: var(--shadow-cta);
  }
  .dash-sidebar-foot { padding: 1rem; border-top: 1px solid var(--glass-border); }
  .dash-sidebar-status {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    border-radius: 0.75rem;
    background: var(--color-surface-soft);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .dash-sidebar-meta { display: grid; gap: 0.5rem; margin: 0.75rem 0 0; padding: 0 0.25rem; font-size: 0.6875rem; }
  .dash-sidebar-meta div { display: flex; justify-content: space-between; gap: 0.5rem; }
  .dash-sidebar-meta dt { color: var(--color-muted); }
  .dash-sidebar-meta dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); }

  .dash-dot {
    display: inline-block;
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: var(--radius-full);
    background: var(--color-muted);
  }
  .dash-dot--good { background: var(--status-green-text); }
  .dash-dot--warn { background: var(--status-amber-text); }
  .dash-dot--bad { background: var(--status-rust-text); }
  .dash-dot--info { background: var(--status-blue-text); }
  .dash-dot--live { animation: dash-pulse 1.8s ease-in-out infinite; }

  /* ── Main column, top bar, compact nav ── */
  .dash-main-col { min-width: 0; }
  .dash-topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1rem;
    min-height: var(--dash-topbar-h);
    padding: 0.75rem 1.5rem;
    background: var(--glass-bg);
    -webkit-backdrop-filter: blur(var(--glass-blur));
    backdrop-filter: blur(var(--glass-blur));
    border-bottom: 1px solid var(--glass-border);
  }
  .dash-topbar-left,
  .dash-topbar-right { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; min-width: 0; }
  .dash-venue {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.5rem 0.875rem;
    border-radius: 0.75rem;
    border: 1px solid var(--glass-border);
    background: var(--color-surface-soft);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .dash-venue > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dash-pillnav { display: flex; gap: 0.5rem; overflow-x: auto; padding: 0.75rem 1.5rem 0; }
  .dash-pillnav .dash-nav-item {
    padding: 0.5rem 1rem;
    border-radius: var(--radius-full);
    background: var(--color-surface-soft);
    white-space: nowrap;
  }
  .dash-pillnav .dash-nav-item[aria-current='page'] { background: var(--color-primary); }

  @media (min-width: 1024px) {
    .dash-sidebar { display: flex; }
    .dash-main-col { margin-left: var(--dash-sidebar-w); }
    .dash-pillnav { display: none; }
  }

  /* ── Banners ── */
  .dash-banner {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1.5rem;
    border-bottom: 1px solid;
    font-size: 0.875rem;
  }
  .dash-banner--error {
    background: var(--color-error-bg);
    color: var(--color-error-text);
    border-color: var(--color-error-border);
  }
  .dash-banner--warning {
    background: var(--color-warning-bg);
    color: var(--color-warning-text);
    border-color: var(--color-warning-border);
  }
  .dash-banner-action {
    margin-left: auto;
    padding: 0.25rem 0.75rem;
    border: 1px solid currentColor;
    border-radius: var(--radius-full);
    color: inherit;
    font-size: 0.8125rem;
    font-weight: 600;
  }

  /* ── Page header ── */
  .dash-content {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2rem;
    max-width: 1400px;
    margin: 0 auto;
    padding: 2rem 1.5rem 3rem;
  }
  .dash-header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 1rem; }
  .dash-eyebrow { color: var(--color-primary-ink); }
  .dash-title {
    margin-top: 0.5rem;
    font-family: var(--font-display);
    font-size: clamp(1.75rem, 3vw, 2.5rem);
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.025em;
  }
  .dash-subtitle { margin-top: 0.5rem; max-width: 40rem; color: var(--color-muted); font-size: 0.9375rem; line-height: 1.5; }
  .dash-fresh { display: inline-flex; align-items: center; gap: 0.5rem; color: var(--color-muted); font-size: 0.8125rem; }
  .dash-icon-btn {
    display: inline-grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 0.75rem;
    background: var(--color-surface-soft);
    color: var(--color-ink);
  }
  .dash-icon-btn:hover { background: var(--color-surface-strong); }
  .dash-icon-btn:disabled { opacity: 0.6; cursor: progress; }
  .dash-spin { animation: dash-spin 0.9s linear infinite; }

  /* ── Grids ── */
  .dash-kpis { display: grid; grid-template-columns: 1fr; gap: 1.5rem; }
  .dash-split { display: grid; grid-template-columns: 1fr; gap: 1.5rem; }
  @media (min-width: 640px) { .dash-kpis { grid-template-columns: repeat(2, 1fr); } }
  @media (min-width: 1280px) {
    .dash-kpis { grid-template-columns: repeat(4, 1fr); }
    .dash-split--chart { grid-template-columns: 7fr 5fr; }
  }

  /* ── Cards: the only glass in the page body ── */
  .dash-card {
    position: relative;
    min-width: 0;
    padding: 1.5rem;
    border: 1px solid var(--glass-border);
    border-radius: 1rem;
    background: var(--glass-bg);
    -webkit-backdrop-filter: blur(var(--glass-blur));
    backdrop-filter: blur(var(--glass-blur));
    box-shadow: var(--shadow-card);
  }
  /* The lifted shadow fades in on a pseudo-element, so hover only animates opacity. */
  .dash-card::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: var(--shadow-card-float);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.25s ease;
  }
  .dash-card--lift { transition: transform 0.25s ease; }
  .dash-card--lift:hover { transform: translateY(-2px); }
  .dash-card--lift:hover::after { opacity: 1; }
  .dash-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 1.25rem; }
  .dash-card-title {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: -0.01em;
  }
  .dash-card-sub { margin-top: 0.25rem; color: var(--color-muted); font-size: 0.8125rem; }
  .dash-label { color: var(--color-muted); }

  .dash-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.125rem 0.625rem;
    border-radius: var(--radius-full);
    background: var(--color-surface-strong);
    color: var(--color-ink);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.5;
    white-space: nowrap;
  }
  .dash-chip--primary { background: var(--color-primary-bg); color: var(--color-primary-ink); }
  .dash-chip--good { background: var(--status-green-bg); color: var(--status-green-text); }
  .dash-chip--warn { background: var(--status-amber-bg); color: var(--status-amber-text); }
  .dash-chip--info { background: var(--status-blue-bg); color: var(--status-blue-text); }
  .dash-chip--bad { background: var(--status-rust-bg); color: var(--status-rust-text); }

  /* ── KPI cards ── */
  .dash-kpi { display: flex; flex-direction: column; gap: 1rem; }
  .dash-kpi-top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .dash-kpi-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 2rem;
    height: 2rem;
    border-radius: 0.75rem;
    background: var(--color-primary-bg);
    color: var(--color-primary-ink);
  }
  .dash-kpi-icon--good { background: var(--status-green-bg); color: var(--status-green-text); }
  .dash-kpi-icon--warn { background: var(--status-amber-bg); color: var(--status-amber-text); }
  .dash-kpi-icon--info { background: var(--status-blue-bg); color: var(--status-blue-text); }
  .dash-kpi-icon--bad { background: var(--status-rust-bg); color: var(--status-rust-text); }
  .dash-kpi-value {
    font-family: var(--font-display);
    font-size: 2rem;
    font-weight: 800;
    line-height: 1.2;
    letter-spacing: -0.02em;
  }
  .dash-kpi-unit { margin-left: 0.5rem; color: var(--color-muted); font-size: 0.9375rem; font-weight: 600; letter-spacing: 0; }
  .dash-kpi-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
  .dash-kpi-foot { margin-top: auto; padding-top: 0.25rem; }
  .dash-kpi-note { margin-top: 0.5rem; color: var(--color-muted); font-size: 0.75rem; }
  .dash-kpi-note--warn { color: var(--status-amber-text); font-weight: 600; }
  .dash-spark-wrap { position: relative; }
  .dash-spark { display: block; width: 100%; height: 3rem; overflow: visible; }
  .dash-spark-dot {
    position: absolute;
    width: 0.4375rem;
    height: 0.4375rem;
    border-radius: var(--radius-full);
    background: var(--color-primary);
    transform: translate(-50%, -50%);
  }
  .dash-progress { height: 0.5rem; overflow: hidden; border-radius: var(--radius-full); background: var(--color-surface-strong); }
  .dash-progress > span { display: block; height: 100%; border-radius: inherit; background: var(--color-primary); transform-origin: left center; }

  /* ── Revenue chart ── */
  .dash-range { display: inline-flex; gap: 0.25rem; padding: 0.25rem; border-radius: var(--radius-full); background: var(--color-surface-strong); }
  .dash-range button {
    position: relative;
    padding: 0.375rem 0.875rem;
    border-radius: var(--radius-full);
    color: var(--color-muted);
    font-size: 0.8125rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .dash-range button[aria-pressed='true'] { color: var(--color-on-primary); }
  .dash-range button > span:not(.dash-range-pill) { position: relative; z-index: 1; }
  .dash-range-pill {
    position: absolute;
    inset: 0;
    z-index: 0;
    border-radius: var(--radius-full);
    background: var(--color-primary);
    box-shadow: var(--shadow-cta);
  }
  .dash-chart { position: relative; margin-top: 2.5rem; outline-offset: 4px; }
  .dash-chart svg { display: block; width: 100%; height: auto; overflow: visible; }
  .dash-chart-grid { stroke: var(--color-hairline); stroke-dasharray: 4 4; }
  .dash-chart-line { fill: none; stroke: var(--color-primary); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
  .dash-chart-dot { fill: var(--color-surface-card); stroke: var(--color-primary); stroke-width: 3; }
  .dash-chart-tip {
    position: absolute;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    margin-top: -0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: 0.75rem;
    background: var(--color-ink);
    color: var(--color-canvas);
    box-shadow: var(--shadow-card-float);
    font-size: 0.75rem;
    line-height: 1.4;
    white-space: nowrap;
    pointer-events: none;
    transform: translate(-50%, -100%);
  }
  .dash-chart-tip-top { display: flex; align-items: center; gap: 0.5rem; }
  .dash-chart-peak { display: inline-flex; align-items: center; gap: 0.25rem; font-weight: 700; }
  .dash-chart-axis { position: relative; height: 1.25rem; margin-top: 0.5rem; color: var(--color-muted); font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.04em; }
  .dash-chart-axis span { position: absolute; white-space: nowrap; transform: translateX(-50%); }
  .dash-metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
    margin-top: 1.25rem;
    padding: 1rem;
    border-radius: 0.75rem;
    background: var(--color-surface-soft);
  }
  .dash-metric-label { color: var(--color-muted); }
  .dash-metric-value { margin-top: 0.125rem; font-size: 1rem; font-weight: 700; }

  /* ── Lists and rows ── */
  .dash-list { display: flex; flex-direction: column; gap: 0.625rem; max-height: 26rem; margin: 0; padding: 0 0.25rem 0 0; overflow-y: auto; list-style: none; }
  .dash-row { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.875rem; border-radius: 0.75rem; background: var(--color-surface-soft); }
  .dash-row--line { flex-direction: row; align-items: center; justify-content: space-between; }
  .dash-row-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; }
  .dash-row-id { font-size: 0.9375rem; font-weight: 800; }
  .dash-row-meta { color: var(--color-muted); font-size: 0.8125rem; }
  .dash-row-items { font-size: 0.8125rem; font-weight: 500; }
  .dash-row-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; color: var(--color-muted); font-size: 0.75rem; }
  .dash-row-amount { color: var(--color-ink); font-weight: 800; }
  .dash-row-paid { color: var(--status-green-text); font-weight: 800; }
  .dash-stale { color: var(--status-amber-text); font-weight: 700; }
  .dash-link {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    margin-top: 1rem;
    padding: 0.625rem;
    border-radius: 0.75rem;
    background: var(--color-surface-strong);
    color: var(--color-ink);
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: none;
  }
  .dash-link:hover { background: var(--color-primary); color: var(--color-on-primary); }

  /* ── Floor ── */
  .dash-legend { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; }
  .dash-legend-item { display: inline-flex; align-items: center; gap: 0.375rem; color: var(--color-muted); font-size: 0.75rem; font-weight: 600; }
  .dash-tables { display: grid; grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr)); gap: 0.75rem; }
  .dash-table {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    padding: 0.875rem 0.5rem;
    border: 1px solid transparent;
    border-radius: 0.875rem;
    background: var(--color-surface-soft);
    text-align: center;
    transition: transform 0.2s ease;
  }
  .dash-table:hover { transform: translateY(-2px); }
  .dash-table--kot { border-color: var(--status-amber-border); }
  .dash-table--ready { border-color: var(--status-blue-border); }
  .dash-table-name { font-family: var(--font-display); font-size: 1.125rem; font-weight: 700; }
  .dash-table-meta { color: var(--color-muted); font-size: 0.6875rem; }
  .dash-table-amount { color: var(--color-primary-ink); font-size: 0.8125rem; font-weight: 800; }

  /* ── Top dishes ── */
  .dash-dishes { display: grid; grid-template-columns: 1fr; gap: 1.5rem; }
  @media (min-width: 768px) { .dash-dishes { grid-template-columns: repeat(3, 1fr); } }
  .dash-dish { display: flex; flex-direction: column; gap: 1rem; }
  .dash-dish-rank { align-self: flex-start; }
  .dash-dish-name { font-family: var(--font-display); font-size: 1.25rem; font-weight: 700; line-height: 1.3; letter-spacing: -0.01em; }
  .dash-dish-stats { display: grid; gap: 0.5rem; padding: 0.875rem; border-radius: 0.75rem; background: var(--color-surface-soft); }
  .dash-dish-stat { display: flex; justify-content: space-between; gap: 0.75rem; color: var(--color-muted); font-size: 0.8125rem; }
  .dash-dish-stat strong { color: var(--color-ink); }

  /* ── Empty and loading states ── */
  .dash-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2rem 1rem;
    border: 1px dashed var(--color-border-strong);
    border-radius: 0.75rem;
    color: var(--color-muted);
    font-size: 0.875rem;
    text-align: center;
  }
  .dash-empty strong { color: var(--color-ink); }
  .dash-empty button {
    margin-top: 0.5rem;
    padding: 0.375rem 0.875rem;
    border-radius: var(--radius-full);
    background: var(--color-primary-bg);
    color: var(--color-primary-ink);
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .dash-skel { border-radius: 0.5rem; background: var(--color-surface-strong); animation: dash-skel 1.4s ease-in-out infinite; }

  /* Touch screens: every control reaches the 48 px target from the spec. */
  @media (pointer: coarse) {
    .dash-nav-item,
    .dash-icon-btn,
    .dash-range button,
    .dash-banner-action,
    .dash-empty button,
    .dash-link,
    .dash-topbar button { min-width: 3rem; min-height: 3rem; }
    .dash-range button { display: inline-flex; align-items: center; justify-content: center; }
  }

  @media (max-width: 479px) {
    .dash-topbar,
    .dash-pillnav { padding-left: 1rem; padding-right: 1rem; }
    .dash-content { padding: 1.5rem 1rem 2.5rem; }
    .dash-card { padding: 1.25rem; }
    .dash-range button { padding: 0.375rem 0.625rem; }
  }

  @keyframes dash-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  @keyframes dash-spin { to { transform: rotate(360deg); } }
  @keyframes dash-skel { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }

  @media (prefers-reduced-motion: reduce) {
    .dash-dot--live,
    .dash-spin,
    .dash-skel { animation: none; }
    .dash-card--lift,
    .dash-table { transition: none; }
    .dash-card--lift:hover,
    .dash-table:hover { transform: none; }
    .dash-card::after { transition: none; }
  }
}
```

- [ ] **Step 4: Create `states.jsx` and `DashboardShell.jsx`**

Create `src/dashboard/states.jsx`:

```jsx
import React from 'react';
import { AlertTriangle } from 'lucide-react';

/** Full-width status strip under the top bar. Errors are announced, warnings are polite. */
export function Banner({ tone = 'error', children, actionLabel = 'Retry', onAction }) {
  return (
    <div className={`dash-banner dash-banner--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <AlertTriangle size={16} aria-hidden="true" />
      <span>{children}</span>
      {onAction && (
        <button type="button" className="dash-banner-action" onClick={onAction}>{actionLabel}</button>
      )}
    </div>
  );
}

/** Dashed placeholder for a panel with nothing to show, with an optional next step. */
export function EmptyState({ title, children, actionLabel, onAction }) {
  return (
    <div className="dash-empty">
      <strong>{title}</strong>
      {children ? <span>{children}</span> : null}
      {onAction ? <button type="button" onClick={onAction}>{actionLabel}</button> : null}
    </div>
  );
}

export function SkeletonBlock({ style }) {
  return <div className="dash-skel" style={style} aria-hidden="true" />;
}

/** Shown on the very first load, before the hub has answered. */
export function DashboardSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading dashboard" className="flex flex-col gap-8">
      <div className="dash-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="dash-card flex flex-col gap-4">
            <SkeletonBlock style={{ height: '0.75rem', width: '45%' }} />
            <SkeletonBlock style={{ height: '2.25rem', width: '60%' }} />
            <SkeletonBlock style={{ height: '2.5rem' }} />
          </div>
        ))}
      </div>
      <div className="dash-card">
        <SkeletonBlock style={{ height: '16rem' }} />
      </div>
    </div>
  );
}
```

Create `src/dashboard/DashboardShell.jsx`:

```jsx
import React from 'react';
import { Activity, ChefHat, LayoutDashboard, RefreshCw, Smartphone, Store } from 'lucide-react';
import { LiveClock } from '../components/LiveClock';
import { ThemeToggle } from '../components/ThemeToggle';
import { connectionCopy, freshnessLabel } from './derive.js';

// Only surfaces that exist today. New modules get a nav entry when they ship.
export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', href: '/dashboard.html', Icon: LayoutDashboard },
  { id: 'kitchen', label: 'Kitchen display', href: '/', Icon: ChefHat },
  { id: 'waiter', label: 'Waiter app', href: '/waiter.html', Icon: Smartphone },
];

function NavLinks({ activeId }) {
  return NAV_ITEMS.map(({ id, label, href, Icon }) => (
    <a key={id} href={href} className="dash-nav-item" aria-current={id === activeId ? 'page' : undefined}>
      <Icon size={18} aria-hidden="true" />
      <span>{label}</span>
    </a>
  ));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Page chrome: sidebar (>= 1024 px), sticky top bar, compact nav pills (< 1024 px),
 * banner slot and the content column. Presentational: all data arrives as props.
 */
export function DashboardShell({
  restaurant = {}, hubUrl, connectionMode, hasError = false, devices = 0,
  lastUpdated, now, isRefreshing = false, onRefresh, banners = null, children,
}) {
  const conn = connectionCopy(connectionMode, hasError);
  const name = restaurant.name || 'Hotel Mejwani';
  const place = restaurant.city ? `${name} · ${restaurant.city}` : name;
  const source = connectionMode === 'cloud' ? 'Supabase cloud (remote)' : hubUrl;

  return (
    <div className="dash-root">
      <aside className="dash-sidebar" aria-label="Dashboard sections">
        <div>
          <div className="dash-brand">
            <span className="dash-brand-mark"><Activity size={18} aria-hidden="true" /></span>
            <div>
              <div className="dash-brand-name">Kullina</div>
              <div className="dash-brand-sub type-label-caps">Hub console</div>
            </div>
          </div>
          <nav className="dash-nav" aria-label="Primary">
            <div className="dash-nav-title type-label-caps">Operations</div>
            <NavLinks activeId="overview" />
          </nav>
        </div>
        <div className="dash-sidebar-foot">
          <div className="dash-sidebar-status">
            <span className="inline-flex items-center gap-2">
              <span className={`dash-dot dash-dot--${conn.tone} dash-dot--live`} />
              {conn.label}
            </span>
            <span>{plural(devices, 'device', 'devices')}</span>
          </div>
          <dl className="dash-sidebar-meta">
            {restaurant.pairing_code ? (
              <div><dt>Pairing</dt><dd>{restaurant.pairing_code}</dd></div>
            ) : null}
            {source ? <div><dt>Source</dt><dd>{source}</dd></div> : null}
          </dl>
        </div>
      </aside>

      <div className="dash-main-col ambient-glow">
        <header className="dash-topbar">
          <div className="dash-topbar-left">
            <div className="dash-venue">
              <Store size={16} aria-hidden="true" style={{ color: 'var(--color-primary-ink)' }} />
              <span>{place}</span>
            </div>
            <span className={`dash-chip dash-chip--${conn.tone}`}>
              <span className={`dash-dot dash-dot--${conn.tone}`} />
              {conn.label}
            </span>
          </div>
          <div className="dash-topbar-right">
            <span className="dash-chip">{plural(devices, 'staff device', 'staff devices')}</span>
            <LiveClock />
            <ThemeToggle />
          </div>
        </header>

        <nav className="dash-pillnav" aria-label="Dashboard sections (compact)">
          <NavLinks activeId="overview" />
        </nav>

        {banners}

        <main className="dash-content">
          <div className="dash-header">
            <div>
              <div className="dash-eyebrow type-label-caps">Owner overview</div>
              <h1 className="dash-title">{name}</h1>
              <p className="dash-subtitle">
                Sales, kitchen and floor at a glance. Figures come from your hub and refresh on their own.
              </p>
            </div>
            <div className="dash-fresh">
              <span>{freshnessLabel(lastUpdated, now)}</span>
              <button type="button" className="dash-icon-btn" onClick={onRefresh} disabled={isRefreshing} aria-label="Refresh now">
                <RefreshCw size={16} className={isRefreshing ? 'dash-spin' : undefined} aria-hidden="true" />
              </button>
            </div>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Run the tests and sanity-check the CSS**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: 3 tests pass.

Run: `grep -nE "#[0-9a-fA-F]{3,8}\b|rgba?\(" src/dashboard/dashboard.css`
Expected: no output (tokens only).

Run: `grep -n "transition" src/dashboard/dashboard.css`
Expected: only `transition: transform ...` and `transition: opacity ...` lines, plus the `transition: none` lines in the reduced-motion block; no colour, background or shadow transitions.

In `design-system/test/cascade.test.mjs`, add the new stylesheet to the guard so it can never leave its layer:

```js
const SHEETS = [
  'design-system/css/tokens.css',
  'design-system/css/typography.css',
  'design-system/css/components.css',
  'src/index.css',
  'src/dashboard/dashboard.css',
];
```

Run: `node --test design-system/test/cascade.test.mjs`
Expected: 3 tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/dashboard/dashboard.css src/dashboard/states.jsx src/dashboard/DashboardShell.jsx src/dashboard/dashboard.test.mjs design-system/test/cascade.test.mjs
git commit -m "feat(dashboard): Stitch shell, glass card stylesheet and loading/empty/error states" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 6: KPI row with count-up and sparkline

**Files:**
- Create: `src/dashboard/Sparkline.jsx`, `src/dashboard/KpiRow.jsx`
- Modify: `src/dashboard/dashboard.test.mjs` (append tests)

**Interfaces:**
- Consumes: `CountUp`, `SPRING`, `useMotionPresets` (`src/motion`); `salesSummary`, `revenueSeries`, `tableStats`, `syncCopy`, `ticketAgeMinutes`, `formatAge`, `isStale`, `formatMoney` (Task 4); `SkeletonBlock` (Task 5); `chartPoints`, `linePath`, `areaPath` (Task 4).
- Produces: `Sparkline({ values, label })`; `KpiRow({ completed, activeTickets, tables, syncStatus, currency, now, loading })`.

- [ ] **Step 1: Append the failing tests**

Append to `src/dashboard/dashboard.test.mjs`:

```js
test('Sparkline: dashed baseline when there is no data, line, area and end dot otherwise', async () => {
  const { Sparkline } = await load('/src/dashboard/Sparkline.jsx');
  const flat = render(h(Sparkline, { values: [0, 0, 0], label: 'Flat' }));
  assert.match(flat, /stroke-dasharray="4 4"/);
  assert.doesNotMatch(flat, /<path/);
  assert.doesNotMatch(flat, /dash-spark-dot/);
  const live = render(h(Sparkline, { values: [0, 5, 10], label: 'Rising' }));
  assert.match(live, /aria-label="Rising"/);
  assert.equal((live.match(/<path d="M /g) || []).length, 2);
  assert.match(live, /dash-spark-dot/);
  assert.match(live, /url\(#spark-/);
});

test('KpiRow: today vs all-time sales, kitchen, occupancy and sync copy', async () => {
  const { KpiRow } = await load('/src/dashboard/KpiRow.jsx');
  const html = render(h(KpiRow, {
    completed, activeTickets: active, tables, syncStatus: { online: true, queued: 10 }, currency: '₹', now: NOW,
  }));
  assert.match(html, /Today&#x27;s sales/);
  assert.match(html, /<span class="sr-only">₹600<\/span>/, 'today = the two bills billed today');
  assert.match(html, /2 bills today/);
  assert.match(html, /Avg ₹300/);
  assert.match(html, /all time ₹1,700 across 3 bills/);
  assert.match(html, /Kitchen KOTs/);
  assert.match(html, /1 cooking/);
  assert.match(html, /1 ready/);
  assert.match(html, /Oldest ticket 20d/);
  assert.match(html, /dash-kpi-note dash-kpi-note--warn/);
  assert.match(html, /\/ 3 tables/);
  assert.match(html, /aria-valuenow="67"/);
  assert.match(html, /1 open/);
  assert.match(html, /1 bill ready/);
  assert.match(html, /Waiting to sync/);
  assert.match(html, /<span class="sr-only">10<\/span>/);
});

test('KpiRow: loading shows skeletons instead of numbers; an empty kitchen says so', async () => {
  const { KpiRow } = await load('/src/dashboard/KpiRow.jsx');
  const loading = render(h(KpiRow, { completed: [], activeTickets: [], tables: [], syncStatus: undefined, currency: '₹', now: NOW, loading: true }));
  assert.match(loading, /dash-skel/);
  assert.doesNotMatch(loading, /class="sr-only"/);
  const quiet = render(h(KpiRow, { completed: [], activeTickets: [], tables: [], syncStatus: { online: false, queued: 0 }, currency: '₹', now: NOW }));
  assert.match(quiet, /Kitchen is clear/);
  assert.match(quiet, /0 bills today/);
  assert.match(quiet, /Offline/);
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: the 3 earlier tests pass; the new ones FAIL with `Failed to load url /src/dashboard/Sparkline.jsx`.

- [ ] **Step 3: Create the components**

Create `src/dashboard/Sparkline.jsx`:

```jsx
import React, { useId } from 'react';
import { motion } from 'framer-motion';
import { areaPath, chartPoints, linePath } from './chart.js';

const W = 200;
const H = 48;

/**
 * Tiny trend line for a KPI card. Stretches to the card width; the end dot is HTML so
 * it stays a circle, and the stroke is non-scaling so it keeps its weight.
 * All-zero data draws a dashed baseline instead of a flat orange line.
 */
export function Sparkline({ values, label }) {
  const gradient = `spark-${useId().replace(/:/g, '')}`;
  const flat = values.every((v) => v === 0);
  const points = chartPoints(values, { width: W, height: H, padX: 2, padTop: 6, padBottom: 4 });
  const last = points[points.length - 1];

  return (
    <div className="dash-spark-wrap">
      <svg className="dash-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {flat ? (
          <line x1="2" x2={W - 2} y1={H - 4} y2={H - 4} stroke="var(--color-hairline)" strokeWidth="2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        ) : (
          <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
            <path d={areaPath(points, H - 4)} fill={`url(#${gradient})`} />
            <path d={linePath(points)} fill="none" stroke="var(--color-primary)" strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </motion.g>
        )}
      </svg>
      {flat ? null : (
        <span
          className="dash-spark-dot"
          style={{ left: `${(last.x / W) * 100}%`, top: `${(last.y / H) * 100}%` }}
        />
      )}
    </div>
  );
}
```

Create `src/dashboard/KpiRow.jsx`:

```jsx
import React from 'react';
import { motion } from 'framer-motion';
import { Cloud, CloudOff, IndianRupee, Users, Utensils } from 'lucide-react';
import { CountUp, SPRING, useMotionPresets } from '../motion';
import { Sparkline } from './Sparkline.jsx';
import { SkeletonBlock } from './states.jsx';
import {
  formatAge, formatMoney, isStale, revenueSeries, salesSummary, syncCopy, tableStats, ticketAgeMinutes,
} from './derive.js';

function KpiCard({ label, Icon, tone, loading, foot, variants, children }) {
  return (
    <motion.article className="dash-card dash-card--lift dash-kpi" variants={variants}>
      <div className="dash-kpi-top">
        <span className="type-label-caps dash-label">{label}</span>
        <span className={`dash-kpi-icon${tone ? ` dash-kpi-icon--${tone}` : ''}`}>
          <Icon size={16} aria-hidden="true" />
        </span>
      </div>
      {loading ? (
        <>
          <SkeletonBlock style={{ height: '2.25rem', width: '60%' }} />
          <SkeletonBlock style={{ height: '1.25rem', width: '40%' }} />
        </>
      ) : children}
      {foot && !loading ? <div className="dash-kpi-foot">{foot}</div> : null}
    </motion.article>
  );
}

/** The four headline numbers. Sales are today's; the hub-wide total stays visible underneath. */
export function KpiRow({ completed, activeTickets, tables, syncStatus, currency, now, loading = false }) {
  const { reduce, fadeRise, stagger } = useMotionPresets();

  const sales = salesSummary(completed, now);
  const week = revenueSeries(completed, '7d', now).buckets.map((b) => b.value);
  const stats = tableStats(tables);
  const sync = syncCopy(syncStatus);
  const cooking = activeTickets.filter((t) => t.status === 'in_progress').length;
  const ready = activeTickets.filter((t) => t.status === 'ready').length;
  const oldest = activeTickets.reduce((max, t) => Math.max(max, ticketAgeMinutes(t, now) ?? 0), 0);
  const billWord = (n) => (n === 1 ? 'bill' : 'bills');

  return (
    <motion.div className="dash-kpis" variants={stagger(0.06)}>
      <KpiCard
        label="Today's sales"
        Icon={IndianRupee}
        loading={loading}
        variants={fadeRise}
        foot={(
          <>
            <Sparkline values={week} label="Sales over the last 7 days" />
            <p className="dash-kpi-note">
              {`Last 7 days · all time ${formatMoney(sales.allTimeTotal, currency)} across ${sales.allTimeCount} ${billWord(sales.allTimeCount)}`}
            </p>
          </>
        )}
      >
        <div className="dash-kpi-value"><CountUp value={sales.todayTotal} prefix={currency} /></div>
        <div className="dash-kpi-meta">
          <span className="dash-chip dash-chip--primary">{`${sales.todayCount} ${billWord(sales.todayCount)} today`}</span>
          {sales.todayCount > 0 ? <span className="dash-chip">{`Avg ${formatMoney(sales.todayAvg, currency)}`}</span> : null}
        </div>
      </KpiCard>

      <KpiCard
        label="Kitchen KOTs"
        Icon={Utensils}
        tone="warn"
        loading={loading}
        variants={fadeRise}
        foot={(
          <p className={`dash-kpi-note${isStale(oldest) ? ' dash-kpi-note--warn' : ''}`}>
            {activeTickets.length ? `Oldest ticket ${formatAge(oldest)}` : 'Kitchen is clear'}
          </p>
        )}
      >
        <div className="dash-kpi-value"><CountUp value={activeTickets.length} /></div>
        <div className="dash-kpi-meta">
          <span className="dash-chip dash-chip--warn">{`${cooking} cooking`}</span>
          <span className="dash-chip dash-chip--info">{`${ready} ready`}</span>
        </div>
      </KpiCard>

      <KpiCard
        label="Floor occupancy"
        Icon={Users}
        tone="info"
        loading={loading}
        variants={fadeRise}
        foot={(
          <div className="dash-progress" role="progressbar" aria-label="Tables occupied" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.occupancyPct}>
            <motion.span
              initial={reduce ? false : { scaleX: 0 }}
              animate={{ scaleX: stats.occupancyPct / 100 }}
              transition={reduce ? { duration: 0 } : SPRING.gentle}
            />
          </div>
        )}
      >
        <div className="dash-kpi-value">
          <CountUp value={stats.occupied} />
          <span className="dash-kpi-unit">{`/ ${stats.total} tables`}</span>
        </div>
        <div className="dash-kpi-meta">
          <span className="dash-chip dash-chip--good">{`${stats.open} open`}</span>
          {stats.billReady > 0 ? <span className="dash-chip dash-chip--info">{`${stats.billReady} bill ready`}</span> : null}
        </div>
      </KpiCard>

      <KpiCard
        label="Cloud sync"
        Icon={syncStatus?.online ? Cloud : CloudOff}
        tone={sync.tone}
        loading={loading}
        variants={fadeRise}
      >
        <div className="dash-kpi-value">
          <CountUp value={sync.value} />
          <span className="dash-kpi-unit">queued</span>
        </div>
        <div className="dash-kpi-meta">
          <span className={`dash-chip dash-chip--${sync.tone}`}>{sync.label}</span>
        </div>
      </KpiCard>
    </motion.div>
  );
}
```

- [ ] **Step 4: Run the tests**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: 6 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/dashboard/Sparkline.jsx src/dashboard/KpiRow.jsx src/dashboard/dashboard.test.mjs
git commit -m "feat(dashboard): KPI row with count-up, sparkline and honest today-versus-all-time sales" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 7: Revenue chart

**Files:**
- Create: `src/dashboard/RevenueChart.jsx`
- Modify: `src/dashboard/dashboard.test.mjs` (append tests)

**Interfaces:**
- Consumes: `RANGES`, `revenueSeries`, `salesSummary`, `widerRangeWithData`, `formatMoney`, `formatTicketTime` (Task 4); `chartPoints`, `linePath`, `areaPath`, `axisTicks`, `nearestIndex` (Task 4); `EmptyState` (Task 5); `DURATION`, `SPRING`, `useMotionPresets` (`src/motion`).
- Produces: `RevenueChart({ completed, now, currency, range, onRangeChange, variants })`. `range` is one of `'today' | '7d' | '30d' | '12w'` and is controlled by the parent.

- [ ] **Step 1: Append the failing tests**

Append to `src/dashboard/dashboard.test.mjs`:

```js
test('RevenueChart: range switch, peak tooltip, metrics and a screen-reader table', async () => {
  const { RevenueChart } = await load('/src/dashboard/RevenueChart.jsx');
  const html = render(h(RevenueChart, { completed, now: NOW, currency: '₹', range: 'today', onRangeChange() {} }));
  assert.match(html, /Sales today, by hour/);
  assert.match(html, /₹600 from 2 bills/);
  assert.match(html, /aria-pressed="true"[^>]*>[\s\S]*?<span>Today<\/span>/);
  assert.match(html, /aria-pressed="false"[^>]*><span>7 days<\/span>/);
  assert.match(html, /<path class="dash-chart-line"/);
  assert.match(html, /class="dash-chart-tip"/);
  assert.match(html, /Peak/);
  assert.match(html, /Busiest hour/);
  assert.match(html, /Average bill/);
  assert.match(html, /2 of 24/);
  assert.match(html, /<table class="sr-only"><caption>Sales today, by hour<\/caption>/);
  assert.match(html, /aria-label="Sales today, by hour\. Use the left and right arrow keys/);
});

test('RevenueChart: empty range explains itself and offers the next range that has sales', async () => {
  const { RevenueChart } = await load('/src/dashboard/RevenueChart.jsx');
  const html = render(h(RevenueChart, { completed: [completed[2]], now: NOW, currency: '₹', range: 'today', onRangeChange() {} }));
  assert.match(html, /No billed sales in this range/);
  assert.match(html, /Last billed sale: /);
  assert.match(html, />Show 30 days<\/button>/);
  assert.doesNotMatch(html, /dash-chart-tip/);
  const none = render(h(RevenueChart, { completed: [], now: NOW, currency: '₹', range: 'today', onRangeChange() {} }));
  assert.match(none, /Sales appear here as soon as a bill is settled/);
  assert.doesNotMatch(none, />Show /);
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: the new tests FAIL with `Failed to load url /src/dashboard/RevenueChart.jsx`.

- [ ] **Step 3: Create the component**

Create `src/dashboard/RevenueChart.jsx`:

```jsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Flame } from 'lucide-react';
import { DURATION, SPRING, useMotionPresets } from '../motion';
import {
  RANGES, formatMoney, formatTicketTime, revenueSeries, salesSummary, widerRangeWithData,
} from './derive.js';
import { areaPath, axisTicks, chartPoints, linePath, nearestIndex } from './chart.js';
import { EmptyState } from './states.jsx';

const W = 640;
const H = 220;
const BOX = { width: W, height: H, padX: 16, padTop: 40, padBottom: 12 };
const BASE = H - BOX.padBottom;
const GRID = [0.25, 0.5, 0.75, 1];

const bills = (n) => `${n} ${n === 1 ? 'bill' : 'bills'}`;

function RangeSwitch({ value, onChange, reduce }) {
  return (
    <div className="dash-range" role="group" aria-label="Chart range">
      {RANGES.map((r) => (
        <button key={r.id} type="button" aria-pressed={r.id === value} onClick={() => onChange(r.id)}>
          {r.id === value ? (
            <motion.span layoutId="dash-range-pill" className="dash-range-pill" transition={reduce ? { duration: 0 } : SPRING.snappy} />
          ) : null}
          <span>{r.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Billed sales over time: SVG area chart with a range switch, a tooltip that follows the
 * pointer (or the arrow keys) and parks on the busiest bucket, plus a plain-text table
 * for screen readers. `range` is controlled by the parent.
 */
export function RevenueChart({ completed, now, currency, range, onRangeChange, variants }) {
  const { reduce } = useMotionPresets();
  const gradient = `rev-${useId().replace(/:/g, '')}`;
  const [hover, setHover] = useState(null);
  useEffect(() => setHover(null), [range]);

  const series = useMemo(() => revenueSeries(completed, range, now), [completed, range, now]);
  const meta = RANGES.find((r) => r.id === range) ?? RANGES[0];
  const points = useMemo(() => chartPoints(series.buckets.map((b) => b.value), BOX), [series]);
  const wider = series.count === 0 ? widerRangeWithData(completed, range, now) : null;
  const lastSale = salesSummary(completed, now).lastSaleAt;

  const peak = series.peakIndex >= 0 ? series.buckets[series.peakIndex] : null;
  const active = hover ?? (series.peakIndex >= 0 ? series.peakIndex : null);
  const point = active === null ? null : points[active];
  const bucket = active === null ? null : series.buckets[active];
  const busy = series.buckets.filter((b) => b.count > 0).length;
  const avgBill = series.count ? series.total / series.count : 0;

  const onPointerMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width) setHover(nearestIndex(points, ((e.clientX - rect.left) / rect.width) * W));
  };
  const onKeyDown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const from = hover ?? (series.peakIndex >= 0 ? series.peakIndex : 0);
    setHover(e.key === 'ArrowRight' ? Math.min(points.length - 1, from + 1) : Math.max(0, from - 1));
  };

  return (
    <motion.section className="dash-card" variants={variants} aria-labelledby="revenue-title">
      <div className="dash-card-head">
        <div>
          <h2 className="dash-card-title" id="revenue-title">{meta.title}</h2>
          <p className="dash-card-sub">{`${formatMoney(series.total, currency)} from ${bills(series.count)}`}</p>
        </div>
        <RangeSwitch value={range} onChange={onRangeChange} reduce={reduce} />
      </div>

      {series.count === 0 ? (
        <EmptyState
          title="No billed sales in this range"
          actionLabel={wider ? `Show ${RANGES.find((r) => r.id === wider).label}` : undefined}
          onAction={wider ? () => onRangeChange(wider) : undefined}
        >
          {lastSale ? `Last billed sale: ${formatTicketTime(lastSale, now)}` : 'Sales appear here as soon as a bill is settled.'}
        </EmptyState>
      ) : (
        <>
          <div
            className="dash-chart"
            tabIndex={0}
            role="group"
            aria-label={`${meta.title}. Use the left and right arrow keys to inspect each ${meta.per}.`}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            onBlur={() => setHover(null)}
            onKeyDown={onKeyDown}
          >
            <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.32" />
                  <stop offset="70%" stopColor="var(--color-primary)" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {GRID.map((f) => {
                const y = BOX.padTop + (BASE - BOX.padTop) * (1 - f);
                return <line key={f} className="dash-chart-grid" x1={BOX.padX} x2={W - BOX.padX} y1={y} y2={y} />;
              })}
              <motion.g
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: reduce ? 0 : DURATION.slow }}
              >
                <path d={areaPath(points, BASE)} fill={`url(#${gradient})`} />
                <path className="dash-chart-line" d={linePath(points)} />
              </motion.g>
              {point ? <circle className="dash-chart-dot" cx={point.x} cy={point.y} r="6" /> : null}
            </svg>
            {point ? (
              <div
                className="dash-chart-tip"
                style={{ left: `${Math.min(88, Math.max(12, (point.x / W) * 100))}%`, top: `${(point.y / H) * 100}%` }}
              >
                <div className="dash-chart-tip-top">
                  <strong>{formatMoney(bucket.value, currency)}</strong>
                  {active === series.peakIndex ? (
                    <span className="dash-chart-peak"><Flame size={12} aria-hidden="true" /> Peak</span>
                  ) : null}
                </div>
                <span>{`${bucket.label} · ${bills(bucket.count)}`}</span>
              </div>
            ) : null}
          </div>

          <div className="dash-chart-axis" aria-hidden="true">
            {axisTicks(points.length).map((i) => (
              <span key={i} style={{ left: `${(points[i].x / W) * 100}%` }}>{series.buckets[i].label}</span>
            ))}
          </div>

          <div className="dash-metrics">
            <div>
              <div className="type-label-caps dash-metric-label">{`Busiest ${meta.per}`}</div>
              <div className="dash-metric-value">{peak ? formatMoney(peak.value, currency) : '—'}</div>
              <div className="dash-row-meta">{peak ? peak.label : ''}</div>
            </div>
            <div>
              <div className="type-label-caps dash-metric-label">Average bill</div>
              <div className="dash-metric-value">{formatMoney(avgBill, currency)}</div>
              <div className="dash-row-meta">{bills(series.count)}</div>
            </div>
            <div>
              <div className="type-label-caps dash-metric-label">Active</div>
              <div className="dash-metric-value">{`${busy} of ${series.buckets.length}`}</div>
              <div className="dash-row-meta">{`${meta.per}s with sales`}</div>
            </div>
          </div>

          <table className="sr-only">
            <caption>{meta.title}</caption>
            <thead><tr><th>{meta.per}</th><th>Sales</th><th>Bills</th></tr></thead>
            <tbody>
              {series.buckets.filter((b) => b.count > 0).map((b) => (
                <tr key={b.start}><td>{b.label}</td><td>{formatMoney(b.value, currency)}</td><td>{b.count}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </motion.section>
  );
}
```

- [ ] **Step 4: Run the tests**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/dashboard/RevenueChart.jsx src/dashboard/dashboard.test.mjs
git commit -m "feat(dashboard): revenue chart with range switch, tooltip and keyboard support" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 8: Floor, live KOTs, best sellers and billed orders

**Files:**
- Create: `src/dashboard/FloorGrid.jsx`, `src/dashboard/LiveOrders.jsx`, `src/dashboard/BilledOrders.jsx`, `src/dashboard/TopDishes.jsx`
- Modify: `src/dashboard/dashboard.test.mjs` (append tests)

**Interfaces:**
- Consumes: `tableStats`, `formatAge`, `formatMoney`, `ticketAgeMinutes`, `isStale`, `itemsSummary`, `formatTicketTime`, `ticketTime` (Task 4); `EmptyState` (Task 5); `DURATION`, `EASE`, `SPRING`, `useMotionPresets` (`src/motion`).
- Produces: `FloorGrid({ tables, currency, now, variants })`, `LiveOrders({ tickets, currency, now, variants })`, `BilledOrders({ tickets, currency, now, variants })`, `TopDishes({ dishes, rangeLabel, currency, variants })` where `dishes` is the output of `topDishes()`.

- [ ] **Step 1: Append the failing tests**

Append to `src/dashboard/dashboard.test.mjs`:

```js
test('FloorGrid: legend counts, status chips, amounts and how long a table has been seated', async () => {
  const { FloorGrid } = await load('/src/dashboard/FloorGrid.jsx');
  const html = render(h(FloorGrid, { tables, currency: '₹', now: NOW }));
  assert.match(html, /1 open/);
  assert.match(html, /1 in kitchen/);
  assert.match(html, /1 bill ready/);
  assert.match(html, /class="dash-table dash-table--kot"/);
  assert.match(html, /class="dash-table dash-table--ready"/);
  assert.match(html, />In kitchen<\/span>/);
  assert.match(html, /₹440/);
  assert.match(html, /Seated 1h/);
  assert.match(html, /2 seats · Main Hall/);
  assert.match(render(h(FloorGrid, { tables: [], currency: '₹', now: NOW })), /No tables yet/);
});

test('LiveOrders: oldest first, stale tickets are flagged, copy and link', async () => {
  const { LiveOrders } = await load('/src/dashboard/LiveOrders.jsx');
  const html = render(h(LiveOrders, { tickets: active, currency: '₹', now: NOW }));
  assert.ok(html.indexOf('#91') < html.indexOf('#90'), 'the 20 day old ticket sorts first');
  assert.match(html, /Open 20d, check it/);
  assert.match(html, /dash-stale/);
  assert.match(html, />Cooking<\/span>/);
  assert.match(html, />Ready<\/span>/);
  assert.match(html, /2× Tikka/);
  assert.match(html, /Vikram/);
  assert.match(html, /Handset/);
  assert.match(html, /<a class="dash-link" href="\/">Open kitchen display/);
  const empty = render(h(LiveOrders, { tickets: [], currency: '₹', now: NOW }));
  assert.match(empty, /No active kitchen tickets/);
});

test('BilledOrders: newest first, day-aware times, capped at 50', async () => {
  const { BilledOrders } = await load('/src/dashboard/BilledOrders.jsx');
  const html = render(h(BilledOrders, { tickets: completed, currency: '₹', now: NOW }));
  assert.ok(html.indexOf('#2') < html.indexOf('#1') && html.indexOf('#1') < html.indexOf('#3'), 'sorted by time, newest first');
  assert.match(html, /Today, /);
  assert.match(html, /\d{1,2} [A-Za-z]{3,4}, /);
  assert.match(html, /₹1,100/);
  assert.doesNotMatch(html, /Showing the latest/);
  const many = Array.from({ length: 60 }, (_, i) => bill(100 + i, at(0, 10, i % 60), 10, []));
  assert.match(render(h(BilledOrders, { tickets: many, currency: '₹', now: NOW })), /Showing the latest 50 of 60 bills\./);
  assert.match(render(h(BilledOrders, { tickets: [], currency: '₹', now: NOW })), /No billed orders yet/);
});

test('TopDishes: rank chips, stats, share and empty state', async () => {
  const { TopDishes } = await load('/src/dashboard/TopDishes.jsx');
  const dishes = [
    { id: 'b', name: 'Bravo', qty: 2, revenue: 400, share: 0.4, rank: 1 },
    { id: 'a', name: 'Alpha', qty: 2, revenue: 200, share: 0.2, rank: 2 },
  ];
  const html = render(h(TopDishes, { dishes, rangeLabel: '7 days', currency: '₹' }));
  assert.match(html, /Top dishes · 7 days/);
  assert.match(html, /#1 · Top seller/);
  assert.match(html, />#2<\/span>/);
  assert.match(html, /<strong>₹400<\/strong>/);
  assert.match(html, /<strong>40%<\/strong>/);
  assert.match(render(h(TopDishes, { dishes: [], rangeLabel: 'Today', currency: '₹' })), /No dishes sold in this range/);
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: the new tests FAIL with `Failed to load url /src/dashboard/FloorGrid.jsx` (and the others).

- [ ] **Step 3: Create the four components**

Create `src/dashboard/FloorGrid.jsx`:

```jsx
import React from 'react';
import { motion } from 'framer-motion';
import { LayoutGrid } from 'lucide-react';
import { EmptyState } from './states.jsx';
import { formatAge, formatMoney, tableStats } from './derive.js';

const STATUS = {
  available: { label: 'Open', tone: 'good', cls: '' },
  kot: { label: 'In kitchen', tone: 'warn', cls: 'dash-table--kot' },
  ready: { label: 'Bill ready', tone: 'info', cls: 'dash-table--ready' },
  occupied: { label: 'Occupied', tone: '', cls: '' },
};

const sinceMinutes = (iso, now) => {
  const ms = typeof iso === 'number' ? iso : Date.parse(iso || '');
  return Number.isFinite(ms) ? Math.max(0, Math.floor((now - ms) / 60000)) : null;
};

/** Every table with its live status; seated tables show how long they have been seated. */
export function FloorGrid({ tables, currency, now, variants }) {
  const stats = tableStats(tables);
  return (
    <motion.section className="dash-card" variants={variants} aria-labelledby="floor-title">
      <div className="dash-card-head">
        <h2 className="dash-card-title" id="floor-title">
          <LayoutGrid size={18} aria-hidden="true" style={{ color: 'var(--color-primary-ink)' }} />
          Live floor
        </h2>
        <div className="dash-legend">
          <span className="dash-legend-item"><span className="dash-dot dash-dot--good" />{`${stats.open} open`}</span>
          <span className="dash-legend-item"><span className="dash-dot dash-dot--warn" />{`${stats.inKitchen} in kitchen`}</span>
          <span className="dash-legend-item"><span className="dash-dot dash-dot--info" />{`${stats.billReady} bill ready`}</span>
        </div>
      </div>

      {tables.length === 0 ? (
        <EmptyState title="No tables yet">Tables appear here once the hub has a floor plan.</EmptyState>
      ) : (
        <div className="dash-tables">
          {tables.map((t) => {
            const st = STATUS[t.status] || { label: String(t.status), tone: '', cls: '' };
            const seated = t.status === 'available' ? null : sinceMinutes(t.occupiedSince, now);
            return (
              <div key={t.id} className={`dash-table ${st.cls}`.trim()}>
                <div className="dash-table-name">{t.name}</div>
                <div className="dash-table-meta">{`${t.capacity} seats · ${t.section}`}</div>
                <span className={`dash-chip${st.tone ? ` dash-chip--${st.tone}` : ''}`}>{st.label}</span>
                {t.activeOrderTotal > 0 ? <div className="dash-table-amount">{formatMoney(t.activeOrderTotal, currency)}</div> : null}
                {seated !== null ? <div className="dash-table-meta">{`Seated ${formatAge(seated)}`}</div> : null}
              </div>
            );
          })}
        </div>
      )}
    </motion.section>
  );
}
```

Create `src/dashboard/LiveOrders.jsx`:

```jsx
import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Timer, Utensils } from 'lucide-react';
import { DURATION, EASE, useMotionPresets } from '../motion';
import { EmptyState } from './states.jsx';
import { formatAge, formatMoney, isStale, itemsSummary, ticketAgeMinutes } from './derive.js';

const createdAt = (ticket) => Date.parse(ticket.created_at || '') || 0;

/** Kitchen tickets still in flight, oldest first, with how long each has been open. */
export function LiveOrders({ tickets, currency, now, variants }) {
  const { reduce } = useMotionPresets();
  const sorted = [...tickets].sort((a, b) => createdAt(a) - createdAt(b));
  const enter = reduce
    ? {}
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0 },
        transition: { duration: DURATION.base, ease: EASE.out },
      };

  return (
    <motion.section className="dash-card" variants={variants} aria-labelledby="live-title">
      <div className="dash-card-head">
        <h2 className="dash-card-title" id="live-title">
          <Utensils size={18} aria-hidden="true" style={{ color: 'var(--status-amber-text)' }} />
          Active KOTs
          <span className="dash-chip">{tickets.length}</span>
        </h2>
      </div>

      {sorted.length === 0 ? (
        <EmptyState title="No active kitchen tickets">New orders show up here the moment a waiter sends them.</EmptyState>
      ) : (
        <ul className="dash-list" role="list">
          <AnimatePresence initial={false}>
            {sorted.map((t) => {
              const age = ticketAgeMinutes(t, now);
              const stale = isStale(age);
              const ready = t.status === 'ready';
              return (
                <motion.li key={t.id} className="dash-row" {...enter}>
                  <div className="dash-row-top">
                    <span>
                      <span className="dash-row-id">{`#${t.ticket_number}`}</span>
                      {' '}
                      <span className="dash-row-meta">{t.table_name}</span>
                    </span>
                    <span className={`dash-chip ${ready ? 'dash-chip--info' : 'dash-chip--warn'}`}>{ready ? 'Ready' : 'Cooking'}</span>
                  </div>
                  <p className="dash-row-items">{itemsSummary(t.items)}</p>
                  <div className="dash-row-foot">
                    <span className={`inline-flex items-center gap-1${stale ? ' dash-stale' : ''}`}>
                      <Timer size={13} aria-hidden="true" />
                      {age === null ? 'Time unknown' : stale ? `Open ${formatAge(age)}, check it` : formatAge(age)}
                    </span>
                    <span>{t.created_by_waiter || 'Handset'}</span>
                    <strong className="dash-row-amount">{formatMoney(t.total_amount, currency)}</strong>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}

      <a className="dash-link" href="/">
        Open kitchen display
        <ArrowRight size={16} aria-hidden="true" />
      </a>
    </motion.section>
  );
}
```

Create `src/dashboard/BilledOrders.jsx`:

```jsx
import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
import { EmptyState } from './states.jsx';
import { formatMoney, formatTicketTime, ticketTime } from './derive.js';

const LIMIT = 50;

/** Settled bills, newest first. Each row says which day it was, not just the time. */
export function BilledOrders({ tickets, currency, now, variants }) {
  const recent = [...tickets]
    .sort((a, b) => (ticketTime(b) ?? 0) - (ticketTime(a) ?? 0))
    .slice(0, LIMIT);

  return (
    <motion.section className="dash-card" variants={variants} aria-labelledby="billed-title">
      <div className="dash-card-head">
        <h2 className="dash-card-title" id="billed-title">
          <CheckCircle2 size={18} aria-hidden="true" style={{ color: 'var(--status-green-text)' }} />
          Billed orders
          <span className="dash-chip">{tickets.length}</span>
        </h2>
      </div>

      {recent.length === 0 ? (
        <EmptyState title="No billed orders yet">Settled bills are listed here, newest first.</EmptyState>
      ) : (
        <>
          <ul className="dash-list" role="list">
            {recent.map((t) => (
              <li key={t.id} className="dash-row dash-row--line">
                <div>
                  <div>
                    <span className="dash-row-id">{`#${t.ticket_number}`}</span>
                    {' '}
                    <span className="dash-row-meta">{t.table_name}</span>
                  </div>
                  <div className="dash-row-meta">{formatTicketTime(ticketTime(t), now)}</div>
                </div>
                <strong className="dash-row-paid">{formatMoney(t.total_amount, currency)}</strong>
              </li>
            ))}
          </ul>
          {tickets.length > LIMIT ? (
            <p className="dash-kpi-note">{`Showing the latest ${LIMIT} of ${tickets.length} bills.`}</p>
          ) : null}
        </>
      )}
    </motion.section>
  );
}
```

Create `src/dashboard/TopDishes.jsx`:

```jsx
import React from 'react';
import { motion } from 'framer-motion';
import { SPRING, useMotionPresets } from '../motion';
import { EmptyState } from './states.jsx';
import { formatMoney } from './derive.js';

/** Best sellers for the range shown in the chart. Typographic cards: the menu has no photos. */
export function TopDishes({ dishes, rangeLabel, currency, variants }) {
  const { reduce, fadeRise, stagger } = useMotionPresets();
  return (
    <motion.section variants={variants} aria-labelledby="dishes-title" className="flex flex-col gap-4">
      <div>
        <div className="dash-eyebrow type-label-caps">Best sellers</div>
        <h2 className="dash-card-title" id="dishes-title">{`Top dishes · ${rangeLabel}`}</h2>
        <p className="dash-card-sub">Ranked by portions sold in billed orders.</p>
      </div>

      {dishes.length === 0 ? (
        <div className="dash-card">
          <EmptyState title="No dishes sold in this range">Billed orders rank here as they come in.</EmptyState>
        </div>
      ) : (
        <motion.div className="dash-dishes" variants={stagger(0.06)}>
          {dishes.map((d) => (
            <motion.article key={d.id} className="dash-card dash-card--lift dash-dish" variants={fadeRise}>
              <span className={`dash-chip dash-dish-rank${d.rank === 1 ? ' dash-chip--primary' : ''}`}>
                {d.rank === 1 ? '#1 · Top seller' : `#${d.rank}`}
              </span>
              <h3 className="dash-dish-name">{d.name}</h3>
              <div className="dash-dish-stats">
                <div className="dash-dish-stat"><span>Portions sold</span><strong>{d.qty}</strong></div>
                <div className="dash-dish-stat"><span>Revenue</span><strong>{formatMoney(d.revenue, currency)}</strong></div>
                <div className="dash-dish-stat"><span>Share of sales</span><strong>{`${Math.round(d.share * 100)}%`}</strong></div>
                <div className="dash-progress" aria-hidden="true">
                  <motion.span
                    initial={reduce ? false : { scaleX: 0 }}
                    animate={{ scaleX: d.share }}
                    transition={reduce ? { duration: 0 } : SPRING.gentle}
                  />
                </div>
              </div>
            </motion.article>
          ))}
        </motion.div>
      )}
    </motion.section>
  );
}
```

- [ ] **Step 4: Run the tests**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: 12 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/dashboard/FloorGrid.jsx src/dashboard/LiveOrders.jsx src/dashboard/BilledOrders.jsx src/dashboard/TopDishes.jsx src/dashboard/dashboard.test.mjs
git commit -m "feat(dashboard): floor, live KOTs, best sellers and billed-order panels" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 9: Assemble the dashboard

**Files:**
- Replace: `src/dashboard/HubDashboardView.jsx`
- Modify: `src/dashboard_main.jsx` (import the stylesheet)
- Modify: `src/dashboard/dashboard.test.mjs` (append one test)

**Interfaces:**
- Consumes: everything from Tasks 4–8.
- Produces: the finished page. `HubDashboardView` keeps its name and named export; `dashboard_main.jsx` still renders `<HubDashboardView />`.

- [ ] **Step 1: Append the failing test**

Append to `src/dashboard/dashboard.test.mjs`:

```js
test('HubDashboardView: first paint is the shell with a loading skeleton and no crash without a hub', async () => {
  const { HubDashboardView } = await load('/src/dashboard/HubDashboardView.jsx');
  const html = render(h(HubDashboardView));
  assert.match(html, /Owner overview/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Connecting/);
  assert.match(html, /Not synced yet/);
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: the new test FAILS (the old view has no "Owner overview" text and no `aria-busy`); the 12 earlier tests pass.

- [ ] **Step 3: Replace the view and import the stylesheet**

Replace the whole of `src/dashboard/HubDashboardView.jsx` with:

```jsx
import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useMotionPresets } from '../motion';
import { DashboardShell } from './DashboardShell.jsx';
import { Banner, DashboardSkeleton, EmptyState } from './states.jsx';
import { KpiRow } from './KpiRow.jsx';
import { RevenueChart } from './RevenueChart.jsx';
import { LiveOrders } from './LiveOrders.jsx';
import { FloorGrid } from './FloorGrid.jsx';
import { TopDishes } from './TopDishes.jsx';
import { BilledOrders } from './BilledOrders.jsx';
import { RANGES, defaultRange, topDishes } from './derive.js';
import { useDashboardData } from './useDashboardData.js';
import { useNow } from './useNow.js';

export const HubDashboardView = () => {
  const {
    hubUrl, hubData, connectionMode, isLoading, isRefreshing, lastFetchErr, lastUpdated, refresh,
  } = useDashboardData();
  const now = useNow(10000);
  const { fadeRise, stagger } = useMotionPresets();
  const [pickedRange, setPickedRange] = useState(null);

  const restaurant = hubData?.restaurant || {};
  const tables = hubData?.tables || [];
  const activeTickets = hubData?.active_tickets || [];
  const completed = hubData?.completed_tickets || [];
  const currency = restaurant.currency || '₹';

  const range = pickedRange ?? defaultRange(completed, now);
  const rangeLabel = (RANGES.find((r) => r.id === range) ?? RANGES[0]).label;
  const dishes = useMemo(() => topDishes(completed, range, now), [completed, range, now]);
  const uninitialized = hubData?.uninitialized || hubData?.tables?.uninitialized;

  const banners = (
    <>
      {lastFetchErr ? (
        <Banner tone="error" actionLabel="Retry now" onAction={refresh}>
          {`${lastFetchErr}. Re-connecting...`}
        </Banner>
      ) : null}
      {uninitialized ? (
        <Banner tone="warning">No menu data — connect hub to internet to complete setup.</Banner>
      ) : null}
    </>
  );

  let body;
  if (!hubData && isLoading) {
    body = <DashboardSkeleton />;
  } else if (!hubData) {
    body = (
      <div className="dash-card">
        <EmptyState title="No data from the hub yet" actionLabel="Try again" onAction={refresh}>
          Check that the hub is running on this network. This page keeps retrying on its own.
        </EmptyState>
      </div>
    );
  } else {
    body = (
      <motion.div className="flex flex-col gap-8" variants={stagger(0.06)} initial="hidden" animate="show">
        <KpiRow
          completed={completed}
          activeTickets={activeTickets}
          tables={tables}
          syncStatus={hubData.sync_status}
          currency={currency}
          now={now}
        />
        <div className="dash-split dash-split--chart">
          <RevenueChart
            completed={completed}
            now={now}
            currency={currency}
            range={range}
            onRangeChange={setPickedRange}
            variants={fadeRise}
          />
          <LiveOrders tickets={activeTickets} currency={currency} now={now} variants={fadeRise} />
        </div>
        <FloorGrid tables={tables} currency={currency} now={now} variants={fadeRise} />
        <TopDishes dishes={dishes} rangeLabel={rangeLabel} currency={currency} variants={fadeRise} />
        <BilledOrders tickets={completed} currency={currency} now={now} variants={fadeRise} />
      </motion.div>
    );
  }

  return (
    <DashboardShell
      restaurant={restaurant}
      hubUrl={hubUrl}
      connectionMode={connectionMode}
      hasError={Boolean(lastFetchErr)}
      devices={hubData?.connected_devices || 0}
      lastUpdated={lastUpdated}
      now={now}
      isRefreshing={isRefreshing}
      onRefresh={refresh}
      banners={banners}
    >
      {body}
    </DashboardShell>
  );
};
```

In `src/dashboard_main.jsx`, add `import './dashboard/dashboard.css';` on the line directly after `import './index.css';`. Order matters: `index.css` declares the cascade layers first, then the dashboard stylesheet joins `@layer components`.

- [ ] **Step 4: Run the suite, the build and the whole test script**

Run: `node --test src/dashboard/dashboard.test.mjs`
Expected: 13 tests pass.

Run: `npm run build`
Expected: the build succeeds, and `dist/dashboard.html` is produced.

Run: `npm test`
Expected: everything passes except the one known, pre-existing `hub_server` SyncQueue "quarantine" test. Report the exact pass/fail counts and name any other failure.

Run: `grep -rn "components/ui/" src/dashboard`
Expected: no output (the dashboard no longer imports the shadcn Card, Badge, Button or Separator).

- [ ] **Step 5: Commit**

```bash
git add src/dashboard/HubDashboardView.jsx src/dashboard_main.jsx src/dashboard/dashboard.test.mjs
git commit -m "feat(dashboard): assemble the Stitch owner dashboard" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git log -1 --format=%B
```

---

### Task 10: Controller verification, report and docs (not dispatched)

The controller does this after Task 9, not an implementer:

- [ ] Browser audit of `dashboard.html` against fixture data (a harness page that fills `/dashboard-data` and pins the clock) and against the live hub, light and dark, at 1280, 1024, 768 and 390 px: layout, overflow, contrast, tooltip placement, range switch, empty states, offline banner and retry, skeleton.
- [ ] Regression audit of the screens affected by Task 1 (waiter app: login, floor, menu, cart, modifier sheet; KDS; theme toggle) before/after: shadcn buttons now show their backgrounds, nothing else shifts.
- [ ] Reduced-motion check; keyboard check of the chart and range switch.
- [ ] `Darshil_docs/reports/report_2026-10-03_stitch-dashboard.md` and a row in `Darshil_docs/README.md`.
