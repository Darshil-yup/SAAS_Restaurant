# Experiment: a vanilla palette, Playfair headings and hard corners on every console

**Date:** 2026-12-03T01:00:00+05:30
**Branch:** `feat/m2-kitchen-ops`
**Scope:** presentation only, and switchable: three stylesheets loaded by each console's entry file. Delete the imports and every console looks as it did in `report_2026-11-28_003000_console_redesign.md`.

---

## WHAT CHANGED

Three stylesheets in `src/admin/`, each loaded by reception, the hub dashboard, the kitchen display, the station screens, the waiter handset (`src/*_main.jsx`) and the super admin console (`admin_web/src/main.jsx`):

- **`vanilla.css`: no brand colours.** Light: near-black (`#18181b`) for primary actions, neutral greys for borders, muted text and the page floor, the wordmark drawn in ink. Dark: a black floor, near-black cards (`#0c0c0d`), visible borders (`#2e2e33`), white text and brighter secondary text (`#b4b4bb`); chosen segments become white pills with black text. **Status colours (green / amber / blue / rust) keep their meaning.** The dark rule uses a three-part selector so it outranks `tokens.css`'s rule for a system set to dark.
- **`playfair.css`: Playfair (SIL OFL 1.1) for display, heading and title text**, body text staying Instrument Sans. Lining figures (Playfair's default old-style figures made a 0 read like an o) and a tight setting (−0.025em, line height 1.1). It also covers `typography-heading-*`, a class that is defined nowhere in the design system, so the super admin console's titles had always fallen back to the body font. Fonts: `public/fonts/Playfair-Variable.ttf` and `Playfair-Italic-Variable.ttf`, also listed in `admin_web/vite.config.js` so the console's build ships them.
- **`corners.css`: hard corners by element size, 2px to 16px**: 2px switch thumbs and checkboxes, 4px pills, badges and chips, 6px buttons, inputs and tabs, 8px notices and inner tiles, 10px cards, 16px dialogs. Circles (avatars, dots, anything with a `size-*` class) stay round. It sets Tailwind's `--radius`, the design system's radius scale and `--radius-full`, and remaps the fixed 14/12/10/8px corners.

Colours and corners that were written as literals (where a stylesheet cannot reach them) now go through variables whose fallback is the old value, so **with the experiment off nothing looks different**: `--brand-dark`, `--brand-red`, `--segment-bg` / `--segment-fg` (dashboard hero and nav pill; kitchen summary card, station tabs and nav pill; the `.chip.active` class), `--kl-radius-card` / `-control` / `-check` / `-notice` (kitchen tickets, waiter table cards, menu rows, bottom tabs, login), and the QR scanner's two orange tints now follow `--color-primary`.

Also: the kitchen ticket's tick boxes are outlined in the secondary text colour instead of the border colour, so they meet 3:1 contrast on the darker floor (slightly clearer in the brand theme too); the selected station tab's count badge follows the pill's text colour instead of being fixed white.

Newsreader, Source Serif 4 and Lora were tried on the dashboard and set aside; their files are not kept.

## WHAT THE TESTS PROVE

No behaviour changed, so no new tests. **Frontend and super admin console: 1,397 of 1,398 pass; the one failure is the kitchen display's socket-timing test, which passed 3 of 3 runs on its own** (the parallel-load flake noted in earlier reports). The console's 13 production build tests (including "every font the stylesheet names is in the build" and the exact content-security policy) and the design-system CSS test pass.

## LOOKED AT IN A REAL BROWSER

On a throwaway hub with a copy of the demo data: reception (Menu, Sales, Staff, the item editor), the dashboard, the kitchen display with a live late ticket, the hot-line station, the waiter's login and floor at 375 px, and the super admin console's sign-in screen, in light and dark; computed corner radii and the loaded font checked in the page, not only by eye.

## HONEST LIMITS

- **An experiment, not a decision**: the brand guide (Brand Red, Cabinet Grotesk, 14px cards) is unchanged; this sits on top of it.
- Playfair ships as `.ttf` (about 1.7 MB each); `.woff2` would be about a third of that if it is kept.
- Not looked at: phone width beyond the waiter, the bill and print-preview dialogs, the waiter's Menu and Cart tabs, the QR scanner, and the super admin console past sign-in (that needs a real Supabase project).
- The super admin sign-in card comes out at about 8px (a standard size class) rather than the 10px of other cards.
- `--radius-full` at 4px squares off any pill that uses the design system's token; no screen was found using it for a real circle.

Status: ✅ built, tests pass, looked at in a real browser; 🧪 experimental, one import line per console to undo.
