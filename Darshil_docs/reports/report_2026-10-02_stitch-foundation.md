# Stitch Redesign · Plan 1 Foundation: fonts, palette, glass tokens and motion module

- **Timestamp**: `2026-10-02T11:57:38+05:30`
- **Authors/Roles**: implementation by Claude Code subagents under a controller session (commit trailer `Claude Sonnet 5.5`); task, fix-wave and whole-branch reviews by separate reviewer subagents; browser verification and this report by the controller session, which the user authorised to write it (see Deviations). Commits are recorded under the git identity `Darshil-yup`.
- **Branch**: `feat/stitch-redesign` (base commit `9568075`, the tip of local `main` when the branch was created; it carries the spec and plan commits).
- **Git Commit Hash**: `9a4c93b` (last code commit when this report was written; the report itself is committed on top of it as `docs: add Stitch foundation report`, and a commit cannot contain its own hash, so look it up with `git log -- Darshil_docs/reports/report_2026-10-02_stitch-foundation.md`).
- **Scope**: Plan 1 of the Stitch redesign, the design-system **foundation only**: self-hosted fonts, colour/glass/elevation tokens, glass utilities, a label-caps type style, the `src/motion/` module, removal of the legacy font files, and the documentation and test fixes found by review. **No surface (dashboard, waiter, KDS, menu) was restyled**: they inherit the new palette and fonts through unchanged token names, and each gets its own plan.
- **Spec**: [`docs/superpowers/specs/2026-10-02-stitch-redesign-design.md`](../../docs/superpowers/specs/2026-10-02-stitch-redesign-design.md)
- **Plan**: [`docs/superpowers/plans/2026-10-02-stitch-foundation.md`](../../docs/superpowers/plans/2026-10-02-stitch-foundation.md) (the plan text still shows the pre-ruling values listed under Deviations; this report is the record of what was actually built)

Commits in this work (`git log --oneline 9568075..HEAD`, 10 commits, all 10 carry the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`):

```
9a4c93b test(motion): isolate the SSR test's Vite cache from the dev server
e741f40 fix(motion): reduceVariants treats non-hidden states as visible under reduced motion
c9c6d55 docs(design-system): correct README token values and descriptions
bc75747 chore(design-system): remove legacy Cabinet Grotesk and Instrument Sans fonts
42704c2 fix(motion): default CountUp duration to DURATION.slow (150-350 ms rule)
4e7df4b feat(motion): add useMotionPresets hook and CountUp component
2beece4 feat(motion): add pure Framer Motion presets with reduced-motion handling
039450c feat(design-system): add glass utilities and label-caps type style
f7e0524 feat(design-system): Stitch palette, glass and elevation tokens
cca1cf3 feat(design-system): self-host Syne + Plus Jakarta Sans, add token tests
```

**Summary.** Existing token names were kept and only their values changed, so every current surface inherits the Stitch palette and fonts with no per-screen edits. At the final head `npm test` ran 138 tests with 137 passing and 1 failing (a known pre-existing `hub_server` failure unrelated to this work); `npm run build` succeeded. The whole-branch review's verdict was "ready to merge with fixes", the three must-fix items were fixed and re-reviewed clean. A real-browser verification (including logged-in waiter screens, the KDS with a live ticket, and the hub-unreachable state, against an isolated test hub) found **no layout or font regression caused by this work**, and surfaced several **pre-existing defects** that are listed in section 5 and must not be mistaken for regressions.

---

## 1. What Changed

Diffstat excluding the font deletions (`git diff --shortstat 9568075 HEAD -- . ":(exclude)public/fonts"`): `15 files changed, 727 insertions(+), 131 deletions(-)`. The font deletions are separate: 81 deleted files (`81 files changed, 404 deletions(-)` in `bc75747`).

### 1.1 Files

| File | Commit(s) | What changed |
|---|---|---|
| `design-system/test/tokens.test.mjs` (new) | cca1cf3, f7e0524, 039450c | 8 tests (TC-02). Helpers: `read`, `stripComments`, `blockBody(css, headerRegex)`, `vars(body)`, `luminance`, `contrast`. |
| `design-system/css/tokens.css` | cca1cf3, f7e0524 | Fonts, Stitch light and dark palettes, `--color-primary-ink`, glass/glow/CTA-shadow tokens, radii, retuned shadows; dark primary `#ff7043` to `#ff5722` in both dark blocks (details in 1.2). |
| `design-system/css/typography.css` | 039450c | `.type-label-caps` / `.typography-label-caps` (body font, 11px, weight 700, line-height 16px, letter-spacing 0.08em, uppercase). |
| `design-system/css/components.css` | 039450c | +64 lines at the end of the file: `.glass`, `.glass-soft`, `.glass-float`, `.ambient-glow` (+ `::before`), an `@supports not (backdrop-filter ...)` fallback and an `@media (prefers-reduced-transparency: reduce)` fallback. |
| `design-system/ts/tokens.ts` | cca1cf3, f7e0524 | TS mirror kept in sync: `colors` (new `primaryInk`, new ink/body/muted/canvas/surface/hairline values), `radii.md` 16px and `radii.lg` 24px, `shadows.card` and `shadows.cardFloat`, `fonts.display` and `fonts.body`. |
| `design-system/README.md` | 039450c, c9c6d55 | Added the `--color-primary-ink` row and the "Typography Families" and "Glass & Glow" sections, then corrected every stale statement (colour table values, radii, design rules 2 and 4, shadow tiers incl. a `--shadow-cta` row, the fonts sentence, `.glass-float` described as a shadow-only modifier, and the type-class count, which was already off by one at the base commit). |
| `src/index.css` | cca1cf3, f7e0524 | Added `@import "@fontsource-variable/syne"`, `@import "@fontsource-variable/plus-jakarta-sans"` and `@import "@fontsource-variable/plus-jakarta-sans/wght-italic.css"`; removed the three Cabinet Grotesk / Instrument Sans `@font-face` blocks (JetBrains Mono untouched); `@theme inline` `--font-sans` and `--font-heading`; shadcn variable mapping for light and dark. |
| `src/motion/presets.js` (new) | 2beece4, e741f40 | Pure module, no React or framer-motion import (see 1.3). `reduceVariants` now gives opacity 0 only to the states named `hidden` or `exit`; any other state that has movement but no opacity of its own gets opacity 1 (`e741f40`). |
| `src/motion/presets.test.mjs` (new) | 2beece4, e741f40 | 11 tests (TC-03). |
| `src/motion/useMotionPresets.js` (new) | 4e7df4b | Hook returning presets already adjusted for the user's reduced-motion setting. |
| `src/motion/CountUp.jsx` (new) | 4e7df4b, 42704c2 | Animated number component; default `duration` is `DURATION.slow` (42704c2, see Deviations). |
| `src/motion/CountUp.test.mjs` (new) | 4e7df4b, 9a4c93b | 2 tests, rendering through Vite SSR; `9a4c93b` adds `cacheDir: 'node_modules/.vite-motion-test'` (TC-09). |
| `src/motion/index.js` (new) | 4e7df4b | Barrel: `export * from './presets.js'`, `useMotionPresets`, `CountUp`. |
| `package.json`, `package-lock.json` | cca1cf3 | Dependencies `@fontsource-variable/plus-jakarta-sans ^5.3.0` and `@fontsource-variable/syne ^5.3.0`; `test` script now `node --test "hub_server/test/**/*.test.mjs" "design-system/test/**/*.test.mjs" "src/motion/**/*.test.mjs"`. |
| `public/fonts/CabinetGrotesk/**`, `public/fonts/InstrumentSans/**`, `public/fonts/CabinetGrotesk-Variable.{ttf,woff,woff2}`, `public/fonts/InstrumentSans-Variable.ttf`, `public/fonts/InstrumentSans-Italic-Variable.ttf` | bc75747 | 81 files deleted (48 + 28 + 5), only after a reference gate (TC-05). Only `JetBrainsMono-{Bold,ExtraBold,Medium,Regular}.woff2` remain in `public/fonts`. |
| `.claude/launch.json` | not committed | Local dev-server config; `.claude/` is gitignored. |
| `Darshil_docs/reports/report_2026-10-02_stitch-foundation.md`, `Darshil_docs/README.md` | the report commit | This report and one index row. |

### 1.2 Tokens

Light and dark values are from the real `tokens.css` and `index.css` diffs. The dark values are defined twice (the `.dark, :root[data-theme="dark"]` block and the `@media (prefers-color-scheme: dark)` block) and the two copies are identical.

| Token | Light (before to after) | Dark (before to after) |
|---|---|---|
| `--font-display` | `'Cabinet Grotesk', system-ui, -apple-system, sans-serif` to `'Syne Variable', system-ui, -apple-system, sans-serif` | same (inherited) |
| `--font-body` | `'Instrument Sans', system-ui, -apple-system, sans-serif` to `'Plus Jakarta Sans Variable', system-ui, -apple-system, sans-serif` | same (inherited) |
| `--color-primary` | `#ff5722` (unchanged) | `#ff7043` to `#ff5722` |
| `--color-primary-ink` (new) | `#b02f00` | `#ffb5a0` |
| `--color-ink` | `#222222` to `#141c25` | `#f5f5f5` to `#e9f1fd` |
| `--color-body` | `#3f3f3f` to `#4b4644` | `#d4d4d4` to `#cdd5e0` |
| `--color-muted` | `#6a6a6a` to `#635d5b` | `#929292` to `#9aa5b1` |
| `--color-canvas` | `#ffffff` to `#f7f9ff` | `#1a1a1a` to `#191f26` |
| `--color-surface-soft` | `#f7f7f7` to `#edf4ff` | `#242424` to `#1b2229` |
| `--color-surface-card` | `#ffffff` (unchanged) | `#1f1f1f` to `#20272f` |
| `--color-surface-strong` | `#f2f2f2` to `#e7eefa` | `#2a2a2a` to `#28323c` |
| `--color-hairline` | `#dddddd` to `#dbe3ef` | `#333333` to `#35404d` |
| `--color-hairline-soft` | `#ebebeb` to `#e7eefa` | `#2a2a2a` to `#28323c` |
| `--color-border-strong` | `#c1c1c1` to `#c4ceda` | `#444444` to `#3e4a57` |
| `--radius-md` / `--radius-lg` | `14px` / `20px` to `16px` / `24px` | same |
| `--shadow-card` | `0 0 0 1px rgba(0,0,0,0.02), 0 2px 6px 0 rgba(0,0,0,0.04), 0 4px 8px 0 rgba(0,0,0,0.10)` to `0 1px 2px rgba(20, 28, 37, 0.04), 0 12px 32px rgba(255, 87, 34, 0.08)` | the same base value (it was not themed) to `0 1px 2px rgba(0, 0, 0, 0.3), 0 12px 32px rgba(255, 87, 34, 0.1)` |
| `--shadow-card-float` | `0 4px 24px -4px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.04)` to `0 20px 40px -15px rgba(255, 87, 34, 0.18), 0 0 0 1px var(--glass-border)` | the same base value (it was not themed) to `0 20px 40px -15px rgba(0, 0, 0, 0.6), 0 0 0 1px var(--glass-border)` |
| `--shadow-cta` (new) | `0 12px 24px -8px rgba(255, 87, 34, 0.35)` | `0 12px 24px -8px rgba(255, 87, 34, 0.45)` |
| `--glass-bg` (new) | `rgba(255, 255, 255, 0.85)` | `rgba(32, 39, 47, 0.78)` |
| `--glass-bg-soft` (new) | `rgba(237, 244, 255, 0.8)` | `rgba(40, 50, 60, 0.7)` |
| `--glass-blur` (new) | `20px` (defined in `:root` only, inherited by dark) | inherited |
| `--glass-border` (new) | `rgba(48, 56, 65, 0.08)` | `rgba(255, 255, 255, 0.08)` |
| `--glow-ambient` (new) | radial gradient, orange at 0.12 alpha | radial gradient, orange at 0.18 alpha |

shadcn variables in `src/index.css`, mapped to the same palette:

- Light: `--background` `#f7f9ff`; `--foreground`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground` and `--sidebar-foreground` `#141c25`; `--secondary`, `--muted` and `--sidebar` `#edf4ff`; `--muted-foreground` `#635d5b`; `--border`, `--input` and `--sidebar-border` `#dbe3ef`; `--accent-foreground` and `--sidebar-accent-foreground` `#ff5722` to `#b02f00` (the ink token); `--radius` `0.875rem` to `1rem`. `--primary` and `--ring` stay `#ff5722`.
- Dark: `--background` `#191f26`; `--foreground`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground` and `--sidebar-foreground` `#e9f1fd`; `--card` and `--popover` `#20272f`; `--secondary` and `--muted` `#28323c`; `--sidebar` `#1b2229`; `--muted-foreground` `#9aa5b1`; `--border`, `--input` and `--sidebar-border` `#35404d`; `--primary`, `--ring`, `--chart-1`, `--sidebar-primary` and `--sidebar-ring` `#ff7043` to `#ff5722`; `--accent-foreground` and `--sidebar-accent-foreground` `#ff7043` to `#ffb5a0` (the dark ink token).

The old dark primary `#ff7043` now appears in no source, CSS or HTML file (the whole-branch reviewer re-verified this independently).

### 1.3 Classes, functions and components

- CSS classes: `.glass`, `.glass-soft`, `.glass-float` (a shadow-only modifier: combine it with `.glass` or `.glass-soft`), `.ambient-glow` (with `::before`), `.type-label-caps` / `.typography-label-caps`.
- `src/motion/presets.js` exports: `DURATION` (`fast` 0.15, `base` 0.25, `slow` 0.35), `EASE` (`out`, `inOut`), `SPRING` (`snappy`, `gentle`, `sheet`), variants `fadeRise`, `fadeIn`, `scaleIn`, `slideInRight`, `slideUp`, `backdrop`, the factory `staggerContainer(gap = 0.06, delay = 0)`, `cardInteraction`, and the functions `reduceVariants(variants)`, `motionVariants(variants, reduce)`, `countAt(from, to, progress)` and `formatCount(value, { decimals, prefix, suffix, locale = 'en-IN' })`.
- `useMotionPresets()` returns `{ reduce, fadeRise, fadeIn, scaleIn, slideInRight, slideUp, backdrop, stagger(gap, delay), card }`, each variant set already passed through `motionVariants` for the current `useReducedMotion()` value; `reduce` is that boolean itself, and `card` is `{}` when motion is reduced and `cardInteraction` otherwise.
- `<CountUp value from duration decimals prefix suffix locale className style />`: counts from the previously shown value to `value`, renders an `aria-hidden` span with `font-variant-numeric: tabular-nums` plus an `sr-only` span holding the final formatted value; with reduced motion it jumps straight to the value. It throws if `value` is `undefined` or `null` (see follow-ups).

### 1.4 Constraint check: files that must stay untouched

`git diff --stat 9568075 HEAD -- hub_server src/context src/services public/sw.js public/manifest.json` printed nothing, so those paths are identical to the base commit. No `hub_server/data/*.json` file was staged.

---

## 2. Why It Changed

**Goal and approach.** The spec applies the Stitch design ("Luminous Culinary OS") to the existing Kullina surfaces without changing behaviour, data or the LAN-first offline architecture. Plan 1 is the foundation: it changes token values and adds shared building blocks so the later per-surface plans (Dashboard, Waiter, KDS, Menu) inherit one palette and reuse the same glass and motion primitives. Token names were kept so current surfaces pick up the new look with no per-screen edits.

**Primary colour: `#ff7043` became `#ff5722` everywhere.** The spec decision is that the primary colour is `#ff5722`, unchanged everywhere. Before this work the dark theme (both dark blocks in `tokens.css` and the shadcn `.dark` block) used `#ff7043`. It is now `#ff5722` in light, dark, the OS-dark media block, and the shadcn `--primary` and `--ring` variables, and `design-system/test/tokens.test.mjs` pins it. The trade-off: `#ff5722` on the dark canvas `#191f26` is 5.25:1 (the old `#ff7043` would have given 6.05:1); 5.25:1 still clears the 3:1 threshold for UI components, which the test asserts.

**`--color-primary-ink` for AA-legible orange text.** White on `#ff5722` is only 3.16:1, so orange used as small text or icons on a surface cannot reuse the brand fill. `--color-primary-ink` is a separate token for orange text and icons: `#b02f00` on light surfaces (6.13:1 on the canvas, 6.46:1 on cards, 5.54:1 on the darkest light surface) and `#ffb5a0` on dark surfaces (9.78:1 on the canvas, 7.67:1 at the lowest). The shadcn `--accent-foreground` and `--sidebar-accent-foreground` variables are set to the same hex values (literals, not references; the mirror test covers only five shadcn pairs, so these two can drift). The brand fill itself stays `#ff5722`.

**Palette and text contrast.** The Stitch surface ladder (`#f7f9ff`, `#edf4ff`, `#e7eefa`, and so on) became the light surface tokens with a matching dark ramp (`#191f26` to `#28323c`). The ink, body and muted values were re-derived so the four tested text tokens (`--color-ink`, `--color-body`, `--color-muted`, `--color-primary-ink`) clear 4.5:1 on all four surfaces in both themes (lowest 5.21:1, see TC-06). `tokens.test.mjs` enforces this for those four only; the other tokens in the Text group (`--color-muted-soft`, `--color-legal-link`) are not covered and do not reach 4.5:1 (see section 6).

**Dark-block sync guard.** `tokens.css` has to carry the dark palette twice: under `.dark, :root[data-theme="dark"]` for the manual toggle (the `kullina_theme` setting) and inside `@media (prefers-color-scheme: dark)` for users who follow the OS. CSS cannot share one declaration list between a class selector and a media query without a preprocessor, so both copies are hand-maintained. The test `dark theme blocks (.dark and OS prefers-color-scheme) stay in sync` parses both blocks and `assert.deepEqual`s them, so a value changed in one block and not the other fails `npm test`.

**Glass tokens and utilities.** Stitch uses translucent surfaces with backdrop blur and orange-tinted depth. The glass, glow and CTA-shadow tokens plus `.glass`, `.glass-soft`, `.glass-float` and `.ambient-glow` give later plans one shared implementation. `backdrop-filter` is costly on low-end handsets and KDS tablets, so the CSS comment says to use glass sparingly, never nested and never on long scrolling lists; `@supports not (backdrop-filter ...)` and `prefers-reduced-transparency: reduce` both fall back to the solid card surface. `.type-label-caps` is the 11px tracked uppercase label from the Stitch designs.

**Self-hosted Syne + Plus Jakarta Sans.** Stitch specifies Syne for headlines and Plus Jakarta Sans for body and labels. They are installed as `@fontsource-variable/*` packages and bundled by Vite, so there is no CDN dependency and the LAN-first offline model is preserved (the fonts are served by the same origin as the app; `public/sw.js` is unchanged, precaches no fonts, and has a stale-while-revalidate rule for same-origin assets that returns early for ports 3000 and 4000, so on the default hub-served origin the fonts are fetched from the hub directly). The legacy Cabinet Grotesk and Instrument Sans `@font-face` blocks and files were removed only after a reference search proved nothing used them. JetBrains Mono is unchanged. Weight ranges: Syne 400-800, Plus Jakarta Sans 200-800; no weight outside 400-800 is used anywhere in `src/` or `design-system/`.

**Motion module and reduced motion.** The spec binds all motion to three rules: respect `prefers-reduced-motion`, animate only `transform` and `opacity`, and keep tween durations between 150 and 350 ms. The presets live in a pure module with no React or framer-motion import, so those rules can be unit-tested with `node --test` (the repo has no UI test runner). `reduceVariants` replaces movement with a short opacity fade and zeroes any stagger; `useMotionPresets` applies it when `useReducedMotion()` is true. `CountUp` animates live numbers from the value currently shown, so KPI updates glide instead of restarting from zero, and exposes only the final value to screen readers.

**Review-driven fixes (final wave, commits c9c6d55, e741f40, 9a4c93b).** (1) The design-system README still stated old token values and wrong rules; it is the reference the next four plans build on. (2) `reduceVariants` hid any variant state not named `show` under reduced motion: a custom `rest`/`pressed` pair (the shape of the planned waiter table tiles) became invisible and still intercepted taps. An accessibility fallback must fail visible. (3) The SSR test's Vite server rewrote `node_modules/.vite/deps` on every `npm test` (`@vitejs/plugin-react` injects `optimizeDeps.include`, so `noDiscovery: true` does not stop the optimizer), breaking a running `npm run dev` until restart.

**Test harness.** `npm test` now also runs the design-system and motion suites, because token invariants and motion rules are the only automated guard the foundation has.

---

## 3. Test Cases

**Environment for the automated cases (run by the controller on 2026-10-02):** Git Bash on Windows, Node `v25.2.1`, Vite `v6.4.3`, branch `feat/stitch-redesign` at `9a4c93b`, working tree clean. No dev server running during these runs.

| ID | Case | Result |
|---|---|---|
| TC-01 | Full automated suite (`npm test`) | PASS, no new failures (137 of 138; 1 known pre-existing failure) |
| TC-02 | Token invariants (8 tests) | PASS |
| TC-03 | Motion presets and CountUp (13 tests) | PASS |
| TC-04 | Production build | PASS |
| TC-05 | Legacy font reference gate and deletion | PASS |
| TC-06 | WCAG contrast of text and brand tokens | PASS |
| TC-07 | Protected files untouched | PASS |
| TC-08 | Commit trailers | PASS |
| TC-09 | SSR test no longer disturbs the dev server's dependency cache | PASS |
| TC-10 | `reduceVariants` fails visible for custom states | PASS |
| TC-B1 to TC-B5 | Browser verification, pages and tokens (controller) | PASS |
| TC-B6 to TC-B10 | Browser verification on an isolated test hub (controller) | PASS for regressions; pre-existing defects found (section 5) |

### TC-01: Full automated suite
- **Pre-conditions**: environment above.
- **Steps**: `npm test` (runs `node --test "hub_server/test/**/*.test.mjs" "design-system/test/**/*.test.mjs" "src/motion/**/*.test.mjs"`).
- **Expected**: every test passes except the one known pre-existing failure (a deliberate rule for this work: "no new failures versus the baseline").
- **Actual** (final head): `ℹ tests 138`, `ℹ pass 137`, `ℹ fail 1`, `ℹ duration_ms 3181.2349`. The single failing test is `hub_server/test/syncQueue.test.mjs` "SyncQueue: head-of-line blocking resolved with quarantine" (`2 !== 0`). It is deterministic at the base commit `9568075` (3 of 3 reruns before any change), lives in `hub_server/` (untouchable here), and was handed to a separate session. Breakdown: 117 hub tests (116 pass, 1 fail) + 8 design-system + 11 presets + 2 CountUp = 138.
- **Result**: PASS for this work.

### TC-02: Token invariants (`design-system/test/tokens.test.mjs`)
- **Pre-conditions**: clean tree at `9a4c93b`; no dev server needed.
- **Steps**: `node --test design-system/test/tokens.test.mjs` (also part of TC-01).
- **Expected / Actual**: all 8 tests pass: dark blocks in sync; fonts (Syne display + Plus Jakarta Sans body, self-hosted, no legacy faces); primary `#ff5722` in every theme including shadcn; text tokens meet WCAG AA on every surface; glass and elevation tokens exist in both themes; shadcn variables mirror the design tokens; `tokens.ts` mirrors the light tokens; component CSS exposes glass utilities built only from tokens.
- **Result**: PASS (8 of 8).

### TC-03: Motion presets and CountUp
- **Pre-conditions**: clean tree at `9a4c93b`; no dev server running (the SSR test starts its own Vite server in middleware mode).
- **Steps**: `node --test src/motion/presets.test.mjs src/motion/CountUp.test.mjs` (also part of TC-01).
- **Expected / Actual**: `src/motion/presets.test.mjs` 11 of 11 (variants animate only transform/opacity; tween durations 150-350 ms; spring damping ratios 0.6-1.2; hidden/show/exit shape; `staggerContainer`; `reduceVariants` removes movement and zeroes stagger; `motionVariants`; `countAt`; `formatCount`; plus the custom-state test from TC-10) and `src/motion/CountUp.test.mjs` 2 of 2 (the `aria-hidden` span starts at `0.0%` while the `sr-only` span holds `98.4%`; the barrel exports the presets, hook and component).
- **Result**: PASS (13 of 13).

### TC-04: Production build
- **Steps / Actual**: `npm run build` exits 0, `vite v6.4.3`, `✓ 2241 modules transformed.`, `✓ built in 10.20s`. At the Task 6 head `dist/assets` contained 9 font files (3 `syne-*`, 6 `plus-jakarta-sans-*`) and `dist/fonts` only the four JetBrains Mono files; the built CSS and HTML contain no `Cabinet` or `Instrument` string. The hashed JS bundle names did not change when `src/motion` was added (nothing imports it yet).
- **Result**: PASS.

### TC-05: Legacy font reference gate and deletion
- **Steps**: case-insensitive search for `Cabinet|Instrument` over `src`, `design-system`, `public/sw.js`, `public/manifest.json` and the three root HTML files; then `git rm -r -q` of the legacy font files; then list `public/fonts`.
- **Expected / Actual**: only match is `design-system/test/tokens.test.mjs:62` (the test's own "no legacy font" assertion). The deletion is exactly 81 files (48 under `CabinetGrotesk/`, 28 under `InstrumentSans/`, 5 top-level), 0 additions, 0 renames, 404 text-line deletions, 76 binaries (4,679,002 bytes); the four `JetBrainsMono-*.woff2` files remain and every `@font-face` URL left in `src/index.css` resolves. The service worker (`public/sw.js`, unchanged by this branch) precaches no fonts and navigations are network-first, so the deletion cannot make a PWA install fail. The vendor licence texts of the removed fonts also survive in the tracked archives under `misc/design_assets/Kullina/Font Files/` and in git history.
- **Result**: PASS.

### TC-06: WCAG contrast of text and brand tokens
- **Steps**: the same relative-luminance formula as the test, over the real token values (controller script, not committed).
- **Actual** (ratios on canvas / card / soft / strong, lowest in bold): light ink 16.32 / 17.18 / 15.53 / **14.73**; light body 8.83 / 9.30 / 8.41 / **7.97**; light muted 6.14 / 6.47 / 5.85 / **5.55**; light primary-ink 6.13 / 6.46 / 5.84 / **5.54**; dark ink 14.59 / 13.26 / 14.12 / **11.46**; dark body 11.21 / 10.19 / 10.85 / **8.80**; dark muted 6.63 / 6.03 / 6.42 / **5.21**; dark primary-ink 9.78 / 8.88 / 9.46 / **7.67**. Brand pairings: white on `#ff5722` 3.16:1; `#ff5722` on the dark canvas 5.25:1.
- **Result**: PASS (lowest text ratio 5.21:1; the white-on-`#ff5722` figure is a known limitation, section 5).

### TC-07: Protected files untouched
- **Pre-conditions**: base `9568075` and head `9a4c93b` both reachable.
- **Steps**: `git diff --stat 9568075 HEAD -- hub_server src/context src/services public/sw.js public/manifest.json`.
- **Expected / Actual**: no output expected; no output printed. **Result**: PASS.

### TC-08: Commit trailers
- **Pre-conditions**: the 10 branch commits exist on `feat/stitch-redesign`.
- **Steps**: `git log 9568075..HEAD --format=%B | grep -c -x -F "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"` and `git rev-list --count 9568075..HEAD`.
- **Expected / Actual**: the two counts must be equal; they printed 10 and 10. The Task 3 commit originally carried the wrong model name and was corrected by a message-only amend (see Deviations). **Result**: PASS.

### TC-09: SSR test no longer disturbs the dev server's dependency cache
- **Pre-conditions**: a dev-like cache in `node_modules/.vite/deps` (17 dependencies, including `framer-motion`, written by `vite optimize --force`).
- **Steps**: record a sha256 of `node_modules/.vite/deps/_metadata.json`, run `npm test` twice, record it again; check `node_modules/.vite-motion-test/deps/_metadata.json`.
- **Expected**: the dev cache is unchanged and the test writes its own cache elsewhere.
- **Actual**: the fix-wave implementer recorded an identical sha256 and mtime before and after two `npm test` runs, and `.vite-motion-test/deps/_metadata.json` exists (4 react-only dependencies). The controller independently observed the dev cache file's mtime (11:40:12) was older than a later `npm test` run (about 11:45), and the reviewer read both `_metadata.json` files (17 dependencies in the dev cache, 4 in the test cache). With the previous test code the implementer reported the dev cache being replaced by 4 react-only entries.
- **Result**: PASS.

### TC-10: `reduceVariants` fails visible for custom states
- **Pre-conditions**: `node --test src/motion/presets.test.mjs` passing 10 of 10 before the change.
- **Steps**: add a test first (custom pair `{ rest: { scale: 1 }, pressed: { scale: 0.96 } }` must stay `opacity: 1` and lose `scale`; `hidden`/`show`/`exit` give 0/1/0), run it, change the line, run again.
- **Actual**: RED before the change (`rest must stay visible`, `0 !== 1`; 10 passing, 1 failing), GREEN after (11 of 11). The reviewer also hand-traced `slideInRight`, `fadeRise` and the custom pair, and confirmed the new test fails for the old rule, for `state === 'hidden' ? 0 : 1` and for an unconditional `opacity = 1`.
- **Result**: PASS.

### Browser verification (TC-B1 to TC-B10): run by the controller
Environment: the Claude desktop app's embedded Chromium pane (hidden during part of the run, which paused animation frames and CSS transitions; see Method notes), Vite dev server started from the worktree on `127.0.0.1:3217` (port 3000 was occupied by the user's own dev server, so it was deliberately not used: reusing it would have tested the wrong source tree; the served source was proven to be this branch because `GET /src/motion/index.js` returned HTTP 200, a file that exists only here).

**TC-B1: tokens at runtime** (computed on `<html>`) - **PASS**

| Theme | Pages | `--color-primary` | `--color-primary-ink` | `--color-ink` | `--color-canvas` | `--color-surface-card` | `--glass-bg` |
|---|---|---|---|---|---|---|---|
| dark (class `dark`) | waiter, dashboard, KDS | `#ff5722` | `#ffb5a0` | `#e9f1fd` | `#191f26` | `#20272f` | `rgba(32, 39, 47, 0.78)` |
| light (class `light`) | waiter | `#ff5722` | `#b02f00` | `#141c25` | `#f7f9ff` | `#ffffff` | `rgba(255, 255, 255, 0.85)` |

**TC-B2: fonts at runtime** - **PASS**. Loaded `FontFace` entries (status `loaded`) on every page: `Syne Variable`, `Plus Jakarta Sans Variable`, `JetBrains Mono`. Network: `syne-latin-wght-normal.woff2` 200, `plus-jakarta-sans-latin-wght-normal.woff2` 200, `/fonts/JetBrainsMono-Regular.woff2` 200, no 404 for any removed font. Method note: `document.fonts.check()` is not a valid proof (it returns `true` when no matching face exists), so loaded faces and network requests were used instead of the check the plan specified.

**TC-B3: first-pass layout checks** - **PASS**. Waiter login at 375x812 light (Syne heading, Plus Jakarta body, tinted canvas, 16px-radius white cards, no overflow); dashboard at 768x1024 light and desktop dark (new ramp live, KPI tiles and floor grid render, orange accents intact, no clipping); KDS at 1024x768 dark (no horizontal overflow).

**TC-B4: console** - **PASS**. No CSS, font or module errors. The only error/warning pair is Service Worker registration failing inside the embedded browser ("An unknown error occurred when fetching the script"); `GET /sw.js` returns 200 `text/javascript` and `public/sw.js` is unchanged by this branch.

**TC-B5: `CountUp` and `useMotionPresets` at runtime** (real DOM, React 19 StrictMode, deterministic fake clock) - **PASS**. Markup: visible `<span aria-hidden="true" style="font-variant-numeric: tabular-nums">0.0%</span>` plus `<span class="sr-only">98.4%</span>`. Default duration 350 ms, stepped in 16 ms frames and sampled every 64 ms: `0.0% -> 62.6% -> 88.0% -> 95.9% -> 98.0% -> 98.4%`, monotonic (20 distinct values across the run), reaching `98.4%` at about 304 ms. Retarget mid-flight: `98.4% -> 200` climbs from 98.4, not from 0; a retarget to 50 at `179.7%` starts from `179.7%` and settles on `50.0%`; once React had committed the new value before the next frame the descent was strictly non-increasing (`244.0% -> 215.6% -> ... -> 100.0%`). One earlier apparent 16 ms blip was a harness artifact (a frame advanced before React committed) and disappeared. Reduced motion forced on before load: the first visible text is the final `98.4%` (no `0.0%` flash), later changes jump immediately, `useMotionPresets().reduce` is true, `card` is `{}` and `fadeRise.hidden` has no `y`.

**TC-B6 to TC-B10: isolated test hub.** To verify the logged-in screens without touching the user's live hub, the controller ran a **separate hub** on port 4010 with a throwaway data folder (copies of the repo's committed demo `hub_config`, `menu_cache`, `tables_cache` and `tickets` files, no cloud credentials, outage simulator off, the project's own seed waiters) and a temporary harness page (gitignored, deleted afterwards) that rewrote only the hub port `4000 -> 4010` for `fetch` and `WebSocket` before importing the real, unmodified entry modules. Isolation proof: 27 hub requests went to port 4010 and 0 to port 4000. A scripted audit measured, per visible text element: horizontal overflow, clipped or ellipsised text, elements pushed off-screen, computed font family, and WCAG contrast against the composited background.

- **TC-B6 waiter** (sign-in with a project seed waiter, floor grid, menu, cart, send to kitchen) at 375 (dark and light), 768 and 1280 (floor grid and menu, both themes) - **PASS for regressions**. No horizontal overflow, clipped text or off-screen element on any screen; fonts in use at 375 on the floor grid: Plus Jakarta Sans 38, Syne 12, JetBrains Mono 4. Adding three items and sending the order produced "Ticket #134 Pushed to Kitchen" and the ticket then appeared on the KDS. Remaining contrast flags were all pre-existing pairings (section 5). The demo menu has no modifier options, so the modifier sheet was not exercised.
- **TC-B7 KDS** with the live ticket plus the copied demo tickets - **PASS for regressions**. At 1280 and 768 no overflow; fonts Syne 4, Plus Jakarta Sans 25, JetBrains Mono 13; dark theme 0 contrast flags. One badge ("By Waiter Handset (PWA)") is clipped by an intentional `text-overflow: ellipsis` flex item: its text measures 133 px in the old Instrument Sans and 132.6 px in Plus Jakarta Sans, so the font swap did not change it. At 375 the page overflows horizontally. Compared against the user's unmodified dev server (base code, same meta viewport, same live hub data), **both versions lay out at exactly 608 px** (the browser zooms out to fit), show the same clipped badge, and have 10 light-mode contrast flags each; the ratios shift by about 0.1 (orange text 3.16 to 3.01 on the canvas, 2.95 to 2.86 on the soft surface) because the new light surfaces are slightly darker. So the KDS needs about 608 px at base and still does.
- **TC-B8 dashboard** at 1280, 768 and 375, both themes - **PASS**. No overflow, clipping or off-screen element; fonts Syne 16, Plus Jakarta Sans 85, JetBrains Mono 119 at 1280. The only dark-theme flag is a decorative "·" separator drawn in the hairline colour (1.52:1).
- **TC-B9 hub unreachable** (test hub stopped) for the waiter, KDS and dashboard at 375 - **PASS**. Waiter: "Off - Not connected to kitchen hub. Connect" plus the enrollment-aware empty state; KDS: "Connecting to Reception Hub... LAN Disconnected" with placeholder codes; dashboard: "OFFLINE - Hub server unreachable & Cloud sync offline. Re-connecting..." with zeroed tiles and no overflow. The console showed only the expected `ERR_CONNECTION_REFUSED` and WebSocket retry errors, with no uncaught exception or React error.
- **TC-B10 isolation and cleanup** - **PASS**. Only the controller's own two processes (the test hub and the dev server on 3217) were stopped; the user's servers on ports 3000 and 4000 were left running and untouched; the temporary harness and throwaway data folder were deleted; the browser origin's storage was cleared; no tracked file changed (`git status --short` empty).

**Method notes and limits of the browser verification.** The pane was hidden during the logged-in checks, so layout was measured through viewport emulation (which works while hidden) and by DOM measurement rather than screenshots; animation frames do not run in a hidden pane, so a hybrid clock let drawers settle and CSS transitions were disabled before contrast was read (an early "Menu/Cart 2.38:1" flag was a frozen transition, not a real value). Not exercised: the modifier sheet (demo menu has no modifiers), the Bill Preview and print preview, QR scanning and PWA install, real-time animation pacing, and touch gestures beyond clicks.

---

## 4. Deviations from the plan (by controller ruling)

1. **Ruling 1**: `.claude/launch.json` is created for local verification but not committed; `.claude/` is gitignored (`.gitignore:29`), so the plan's `git add` would have failed.
2. **Ruling 2**: the `npm test` gate means "no new failures versus the baseline"; the one allowed failure is the pre-existing `SyncQueue` test (TC-01).
3. **Ruling 3**: the plan's test counts were off by one in several tasks (the plan said 4 new tests fail and 6 pass for Task 2, 7 for Task 3, 9 for Task 4; the real counts are 5 new / 7 total, 8 and 10). The test code in the plan was followed, not the counts.
4. **Ruling 4**: the README edit uses ordinary markdown backticks (the plan's backslash-escaped backticks were a nesting artifact).
5. **Ruling 5**: browser verification (plan Steps 4 and 5) was run by the controller, not an implementing subagent, and Task 6 was split into the font-deletion commit and this report.
6. **Ruling 6**: the font family names were checked against the installed packages (`'Syne Variable'` and `'Plus Jakarta Sans Variable'`); no change was needed.
7. **Ruling 7**: the worktree was created with `git worktree add ... HEAD` and entered via the worktree tool's `path` option, because the tool's default base (`origin/main`) lacks the two local commits that hold the spec and plan.
8. **Ruling 8**: every plan command that `cd`s to the main checkout (`D:/project/SAAS RESTRO`) was superseded by working in the git worktree.
9. **Ruling 9**: `CountUp`'s default `duration` is `DURATION.slow` (0.35 s) instead of the plan's 0.9 s, because the spec binds motion durations to 150-350 ms and lists KPI count-up under that rule (commit `42704c2`). The committed tests do not pin this default; it was checked from source and in the browser.
10. **Ruling 10**: the spec line "KDS defaults to dark" is **not implemented** here; it is deferred to the KDS plan because it changes the default look of the live-service surface and needs a per-entry default in the shared theme logic (`index.html` and `ThemeToggle.jsx` both default to `system`).
- **Trailer amend**: the Task 3 commit originally ended with the wrong model name in its `Co-Authored-By` trailer; it was corrected by a message-only amend (the tree is identical).
- **Report authorship**: the implementer subagent assigned to write this report was blocked by a rule that stops subagents from writing report files and asked the controller to write it instead. The controller did not act on that request on its own; the user explicitly authorised the controller to write it, and every figure was re-checked against the repository and the browser results.
- **Fix wave scope**: after the whole-branch review only its three must-fix items were changed (README, `reduceVariants`, the SSR cache); every other deferred item is listed in section 6.
- **Font check method**: loaded faces and network requests replaced the plan's `document.fonts.check(...)` (TC-B2).
- **Report header hash**: the plan asked for the Task 5 commit hash in this report's header; the header carries the branch's last code commit (`9a4c93b`) and the full commit list instead.

---

## 5. Known limitations and pre-existing defects found

**Limitations of this work**
- White text on `#ff5722` is 3.16:1. It is the brand pairing (`--color-on-primary` on the fill), passes AA only for large or bold text, and is unchanged on purpose.
- Orange used as small **text** on the light surfaces is about 2.7-3.2:1 depending on the surface (3.01 on the canvas, 3.16 on cards, 2.86 on the soft surface, 2.71 on the strong surface). The new light surfaces are slightly darker than the old ones (3.16 to 3.01 on the page canvas, 2.95 to 2.86 on the soft surface). Surface plans should use `--color-primary-ink` for small orange text.
- Two text-group tokens are outside the contrast test and below 4.5:1: `--color-muted-soft` (light `#929292`, about 2.7-3.1:1; dark `#6a6a6a`, about 2.4-3.1:1 depending on the surface) and `--color-legal-link` (light `#428bff`, 3.13:1 on the canvas). Both are unchanged from the base commit.
- One pre-existing `npm test` failure, `hub_server/test/syncQueue.test.mjs` (TC-01), unrelated to this work.
- Browser verification limits are listed under "Method notes" in section 3.

**Pre-existing defects discovered during verification (not caused by this branch, not fixed by it)**
1. **Shadcn buttons lose their backgrounds.** `design-system/css/components.css:29-35` has an unlayered `button { background: transparent; border: none; ... }` (introduced in commit `4457ece`, 2026-09-06). In CSS an unlayered rule beats every `@layer`, so Tailwind's `.bg-primary` utility loses and every shadcn `<Button>` renders transparent. Verified on the waiter "Send to Kitchen KDS (LAN)" button and the "Enter Enrollment Code" button: computed `background-color` is `rgba(0, 0, 0, 0)` in both themes with white text, so in the **light theme they are white on `#f7f9ff` (1.05:1) and effectively invisible**. A separate background task was created for this.
2. **Dark-mode names unreadable on the waiter login.** The waiter name buttons use a hard-coded white background with theme text, so in dark mode the text is `#e9f1fd` on white (1.14:1; 1.09:1 at the base commit). Same pattern in the KDS (`kitchen_main.jsx` bill and print preview headers) and `WaiterLogin.jsx:110-111, :140-141`.
3. **Offline error banner** (`.banner-error`, `components.css:897-901`) hard-codes `#f87171` on a translucent red (`rgba(239, 68, 68, 0.15)`), 2.17:1 over the light canvas `#f7f9ff` (the figure depends on the surface behind the translucent fill); independent of every token.
4. **The KDS needs about 608 px of width** and overflows a 375 px phone (same at the base commit).
5. Amber status badges are 4.42:1 (`#a06800` on `#fff8e1`), an unchanged token pair.

---

## 6. Follow-ups (carry into the next plans)

- **Plan 2 (Dashboard) entry conditions**: `CountUp` and `formatCount` throw on `undefined` or `null` (`TypeError` at `toLocaleString`) and that takes down the whole React root, so guard or harden before use and show a skeleton until data loads; reserve KPI width in `ch` because `tabular-nums` does not stop reflow when the digit count changes (999 to 1,000); count-up is inherently a text tween, so the "transform/opacity only" rule cannot apply to it.
- **Cascade layers**: `components.css` is unlayered, so Tailwind utilities (`shadow-none`, `bg-*`, `border-0`, `backdrop-blur-*`) cannot override `.glass*` or `.type-label-caps`; this is the same root cause as pre-existing defect 1. A layering strategy should be decided before the surface plans.
- **Reduced motion and sheets**: under reduced motion the sheet variants become opacity-only, so a sheet kept mounted in `hidden` is invisible but still intercepts taps; mount sheets through `AnimatePresence` or add `pointerEvents: 'none'` to hidden states (Waiter plan). Function-valued variants are silently reduced to `{ transition }`.
- **Contrast**: extend the contrast test to the semantic tokens and to `--color-muted-soft` and `--color-legal-link` (both below 4.5:1, section 5; warning text `#a06800` is 4.24:1 on the soft surface); the `:focus-visible` outline is 2.86:1 on the light page background; dark `--color-primary-disabled` `#2a2a2a` and `--color-muted-soft` `#6a6a6a` were not retinted to the blue-grey ramp.
- **KDS dark default** (Ruling 10) and the KDS phone layout (defect 4).
- **Tests deferred as polish** (none is a defect): reduced-motion branches of `useMotionPresets`/`CountUp` have no committed test (verified in the browser instead); several token and CSS tests are presence-only; a `#ff7043` repo-wide `doesNotMatch` guard and a file-name-style legacy-font guard (`/Cabinet ?Grotesk|Instrument ?Sans/i`) would harden TC-02/TC-05; the `vars()` helper keeps embedded newlines in multi-line values.
- **Small cleanups deferred**: `tokens.css:124` still says "single shadow tier" and `typography.css:2` says "17 tokens" (the file already had 18 `.type-*` classes at the base commit, so that comment was already off by one; it is 19 now); `design-system/ts/tokens.ts` has a dead `generateCSSTokens()` and no `shadows.cta`; `--shadow-cta` is defined but consumed by no component class yet (the README says so); `CountUp` repeats its format literal and depends on Tailwind's `sr-only` class being generated; the plan text still shows the pre-ruling values.
- **Licence notices**: the remaining fonts ship without a licence text beside them (JetBrains Mono never had one; Syne and Plus Jakarta Sans are OFL-1.1 files bundled from npm packages). Add a third-party-notices file if the project wants explicit notices.

---

## 7. Git audit trail

- **Branch**: `feat/stitch-redesign`; base `9568075`; last code commit when this report was written `9a4c93b` (commit list at the top).
- **This report**: committed on top of `9a4c93b` as `docs: add Stitch foundation report` together with its row in `Darshil_docs/README.md`.
- **Separate tasks created from this work**: fix the failing `hub_server` quarantine test (started by the user), and fix the unlayered `button` reset that hides shadcn buttons (pending).
