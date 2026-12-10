# The consoles' new look: hub dashboard, reception, kitchen display, station screens, waiter handset

**Date:** 2026-11-28T00:30:00+05:30
**Branch:** `feat/m2-kitchen-ops`
**Scope:** presentation only. No hub route, data shape, test expectation of behaviour, or database changed.

---

## WHAT CHANGED

Three dashboard references (an online-course dashboard, a staking dashboard and a fintech dashboard) were used for inspiration only; everything is inside Kullina's style guide: Cabinet Grotesk headings and figures, Instrument Sans text, Brand Red `#ff5722` for the primary action, Brand Dark `#303841` for the one dark card and the chosen segment, Brand Teal as a secondary accent, 14px card corners, pills for controls, the single card shadow, and **no colour change on hover** (hover lifts with the shadow; a press shrinks a touch).

The shared idea on every console: white cards on the soft grey page floor (`--secondary`), a sticky top bar with the logo, and links between the consoles.

- **Hub dashboard** (`src/dashboard/HubDashboardView.jsx`, rewritten presentation; the data loading, cloud fallback and live socket are unchanged): a Brand Dark card with today's takings counting up, a ring for the share of tables seated, takings by hour as bars with the busiest hour in Brand Red, four stat cards (kitchen tickets with a cooking/ready split, average bill, devices, cloud sync), the live floor, the kitchen queue with ticket ages, and the bills cleared as a table.
- **Reception** (`src/admin/AdminApp.jsx`): a sidebar with the sections grouped (Service, Money, Menu, Team, Setup), each with an icon, a soft highlight that slides to the open one, and links to the dashboard and kitchen display; a page header with the date, the section's title and one line on what it is for. On a phone the sidebar becomes a strip that scrolls to the open section. **`TAB_IDS` is in the sidebar's order now** (`src/admin/lib/tabs.js`); `#sales`-style links still work.
- **Reception's sections**: one pass over 17 files turned their cards, headings, labels and figures into the new style (14px corners, Cabinet Grotesk headings and figures, sentence-case labels instead of tracked capitals); their own cards now sit on the grey floor instead of inside one big card. Empty states have a soft brand circle and a heading; notices are rounder. Staff rows have an initial avatar.
- **Kitchen display** (`src/kitchen_main.jsx`, `src/kitchen/*`): top bar with links and status pills, a Brand Dark summary card, a segmented station switcher, ticket cards with the table in a brand circle, a colour-coded age chip (green, amber at 8 min, red at 12), round ticks and pill buttons; ready tickets as small cards.
- **Station screens** (`src/station/StationScreen.jsx`): the same, with the large type kept for reading across a kitchen; the connect screen is a card.
- **Waiter handset** (`src/waiter_mobile/*`, `design-system/css/components.css`): login with the logo and a card per waiter; the main screen on the grey floor with white table cards, Brand Dark section chips and a softer bottom bar. Hard-coded white fills on the login are now theme colours, so it follows dark mode.

### Motion

- `src/components/dash.jsx`: a card (`Panel`), a staggered rise-in (`Reveal`), a number that counts to its value (`CountUp`) and a status dot that breathes (`LiveDot`), all via `framer-motion` and all still with reduced motion asked for.
- `src/admin/admin.css`: a section rises a few pixels when opened (a CSS animation that replays when a panel comes back from `hidden`, so the kept-mounted Menu and Tables keep half-filled forms).
- **Loops** (`src/index.css`), each one meaning something, all off with `prefers-reduced-motion: reduce`:

| Class | Where | Means |
|---|---|---|
| `kl-late` | kitchen and station tickets past 12 min | late |
| `kl-fresh` | station tickets that just arrived (8 s) | new |
| `kl-sheen` | Mark Ready once every line is ticked | ready to send |
| `kl-ping` | bill-ready tables, the waiter's unsent cart, ready tickets | waiting on someone |
| `kl-float` | empty-board icons | quiet, not broken |

## WHAT THE TESTS PROVE

No behaviour changed, so no new tests: every label, role and accessible name the tests read was kept (the kitchen ticket's inline `textDecoration`, the summary labels sitting right after their counts, `typography-title-md` on the waiter's table names). Two test-facing changes: `TAB_IDS` reordered to match the sidebar (the test that pins the order to the source still passes), and one Plan test that found a row by `div.rounded-xl` now finds it by `div.border`.

**Frontend suite: 1112 tests in 49 files pass; the super admin console's 286 pass.** (A kitchen socket test failed once in a full parallel run and passes alone: the timing flake already noted in earlier reports.)

## LOOKED AT IN A REAL BROWSER

On a throwaway hub with a copy of the demo data (not the pilot's): every reception section and the dashboard at 1440 px in light mode; reception and the dashboard at 375 px in dark mode with no sideways scroll; the kitchen display with a live late ticket (ticked, Mark Ready enabled), the hot-line station (the late loop confirmed running), and the waiter's login, floor and menu at 375 px. To get there a ticket was recalled and a "Preview Waiter" invited on that throwaway hub only.

## HONEST LIMITS

- The browser pane was hidden, which pauses animation frames: screenshots were taken with the entrance animations forced to their end, so **the motion has not been watched playing**. Anything that pauses page animation leaves the framer-motion entrances (dashboard cards, kitchen tickets) invisible until it resumes.
- **Dark mode was not checked** on the kitchen display, station screens or waiter handset; the style guide does not define one, so it uses the existing dark tokens.
- The shared `Notice` and `EmptyState` (`src/admin/ui.jsx`) also changed for the owner view, the operator console and the super admin console. The `.table-card`, `.chip`, `.menu-item` and bottom-bar classes changed for every screen that uses them, including the old demo floor view.
- Not redesigned: the bill and print-preview dialogs, the menu item editor and import dialog (beyond shared headings), the waiter's cart drawer and modifier sheet, the diner page, the owner view.
- Existing, not fixed: the waiter's table cards count minutes forever ("144221m" on a table opened long ago).

Status: ✅ built, all frontend tests pass, looked at in a real browser; 🟡 motion and dark mode on the three service consoles not seen live.
