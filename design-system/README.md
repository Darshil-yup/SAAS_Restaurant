# Kullina Design System

Single source of truth for all design tokens, typography scale, and component styles.

## Quick Start

```css
@import '../design-system/css/tokens.css';
@import '../design-system/css/typography.css';
@import '../design-system/css/components.css';
```

### TypeScript (monorepo / new apps)

```typescript
import { colors, spacing, radii, shadows, typography, breakpoints } from './design-system/ts/tokens';
```

## File Structure

```
design-system/
├── css/
│   ├── tokens.css        ← Color, spacing, radius, shadow, breakpoint tokens
│   ├── typography.css     ← 19 type scale classes from style guide
│   └── components.css     ← Full UI component library (40+ components)
├── ts/
│   └── tokens.ts          ← TypeScript token exports
└── README.md
```

## Token Reference

### Colors

| Token | Hex | Role |
|---|---|---|
| `--color-primary` | `#ff5722` | Brand Red — CTAs, accent |
| `--color-primary-active` | `#303841` | Brand Dark — press state |
| `--color-primary-disabled` | `#f5f5f5` | Disabled fill |
| `--color-primary-ink` | `#b02f00` (dark: `#ffb5a0`) | Orange text/icons on surfaces — contrast of about 5.5-6.5:1 on light surfaces; use instead of `--color-primary` for small text |
| `--color-luxe` | `#76abae` | Brand Teal |
| `--color-ink` | `#141c25` | Primary text (never pure black) |
| `--color-body` | `#4b4644` | Secondary text |
| `--color-muted` | `#635d5b` | Tertiary text |
| `--color-canvas` | `#f7f9ff` | Page background |

### Status Aliases (Restaurant Domain)

| Alias | Maps To | Usage |
|---|---|---|
| `--status-green-*` | `--color-success-*` | Available / Open tables |
| `--status-amber-*` | `--color-warning-*` | In Kitchen / Waiting |
| `--status-rust-*` | `--color-error-*` | Occupied / Urgent |
| `--status-blue-*` | `--color-info-*` | Bill Ready / Info |

### Spacing (4px base)

`--spacing-xxs` (2px) → `--spacing-xs` (4px) → `--spacing-sm` (8px) → `--spacing-md` (12px) → `--spacing-base` (16px) → `--spacing-lg` (24px) → `--spacing-xl` (32px) → `--spacing-xxl` (48px) → `--spacing-section` (64px)

### Border Radius

`--radius-xs` (4px) → `--radius-sm` (8px, buttons) → `--radius-md` (16px, cards) → `--radius-lg` (24px) → `--radius-full` (9999px, pills)

### Elevation

| Token | Usage |
|---|---|
| `--shadow-flat` | Default (no shadow) |
| `--shadow-card` | Resting shadow of `.glass` surfaces |
| `--shadow-card-float` | Floating panels, modals (`.glass-float`) |
| `--shadow-cta` | Glow under primary call-to-action buttons (opt-in: no component class applies it yet) |

### Typography Families

`--font-display` = Syne Variable · `--font-body` = Plus Jakarta Sans Variable · `--font-mono` = JetBrains Mono. All self-hosted, no CDN: Syne and Plus Jakarta Sans come from `@fontsource-variable/*`; JetBrains Mono is loaded by hand-written `@font-face` rules in `src/index.css` (files in `public/fonts/`).

### Glass & Glow

`.glass` / `.glass-soft` / `.ambient-glow` (tokens: `--glass-bg`, `--glass-bg-soft`, `--glass-blur`, `--glass-border`, `--glow-ambient`, `--shadow-card`, `--shadow-card-float`, `--shadow-cta`). Use on app chrome and hero cards only — never nested, never on long lists. `.glass-float` is a shadow-only modifier (stronger `--shadow-card-float`): combine it with `.glass` or `.glass-soft`, because on its own it gives no glass. `.type-label-caps` is the 11px tracked uppercase label.

## Component Library

### Buttons
`.btn` `.btn-primary` `.btn-ghost` `.btn-danger` `.btn-sm` `.btn-icon`

### Cards
`.card` `.card-header` `.card-body` `.card-static` `.card-elevated`

### Table Cards (Floor Grid)
`.table-card` `.table-card.selected` `.floor-grid` `.floor-grid-lg`

### KDS Tickets
`.kds-ticket` `.ticket-inner` `.ticket-header` `.ticket-item` `.ticket-note` `.ticket-footer` `.ticket-rail`

### Badges & Status
`.badge` `.badge-success` `.badge-error` `.badge-warning` `.badge-info` `.status-tag` `.status-tag-available` `.status-tag-kitchen` `.status-tag-occupied` `.status-tag-ready` `.badge-count`

### Inputs & Forms
`.input` `.input-error` `.form-label` `.form-error-helper` `.search-box`

### Pill Groups & Chips
`.pill-group` `.pill-btn` `.chip` `.chip-group`

### KPI / Stat Tiles
`.kpi-grid` `.kpi-card` `.kpi-label` `.kpi-value` `.kpi-sublabel` `.stat-tile`

### Menu Items
`.menu-item` `.menu-item.in-cart` `.qty-stepper` `.qty-btn` `.qty-count` `.add-btn` `.veg-dot`

### Order Draft Panel
`.draft-panel` `.draft-header` `.draft-body` `.draft-item-row` `.draft-total`

### App Shell
`.app-header` `.top-bar` `.bottom-nav` `.bottom-nav-item` `.nav-badge` `.tab-bar` `.tab-btn`

### Avatar
`.avatar` `.avatar-sm` `.avatar-md` `.avatar-lg` `.avatar-primary` `.avatar-info`

### Banners
`.banner` `.banner-error` `.banner-warning` `.banner-success` `.banner-connect-btn`

### Empty States
`.empty-state` `.empty-state-icon` `.empty-state-title` `.empty-state-lg`

### Modals
`.modal-overlay` `.modal-content` `.modal-dark`

### Connection Status
`.conn-pill` `.conn-pill-ok` `.conn-pill-connecting` `.conn-pill-off` `.status-dot-inline`

### Misc
`.plan-gate` `.role-switcher` `.role-btn` `.live-clock` `.success-toast` `.divider` `.divider-dashed` `.divider-vertical` `.price` `.price-sm` `.price-md` `.price-lg` `.price-hero` `.truncate` `.scroll-x` `.scroll-y`

### Skeleton Loaders
`.skeleton` `.skeleton-card` `.skeleton-badge` `.skeleton-input` `.skeleton-ticket` `.skeleton-text` `.skeleton-avatar`

### Animations
`.spin` `.anim-print-in` `.anim-slide-up` `.anim-fade-in`

## Design Rules

1. **No hover color changes.** Use elevation, transform, or cursor changes for hover state.
2. **No pure black.** Text uses `--color-ink`, which is never pure black.
3. **No hard corners on interactive elements.** Everything gets a radius.
4. **Shadows follow the elevation tiers.** `--shadow-flat` by default; `--shadow-card` for resting glass surfaces; `--shadow-card-float` for floating panels and modals only; `--shadow-cta` for primary call-to-action buttons only.
5. **44px minimum touch targets.** All tappable elements meet WCAG compliance.
6. **Status via domain aliases.** Use `--status-green/amber/rust/blue` for operational states.

## Cascade layers

Tailwind v4 puts its utilities in `@layer utilities`, and **unlayered CSS beats every layer** whatever its specificity. So:

- Element-level resets (`button`, `input, select, textarea`, `:focus-visible`) live in `@layer base` in `components.css`. A bare `button { background: transparent }` outside a layer once blanked every shadcn `Button`, whose variants are utilities.
- App component classes (`.btn`, `.card`, `.glass`, ...) stay unlayered on purpose: they are the design system's own styles.
- New surface stylesheets (for example `src/dashboard/dashboard.css`) put everything in `@layer components`, so a utility on the same element still wins.
- `html`, `body` and `::selection` stay unlayered; no utility targets them.

`design-system/test/cascade.test.mjs` fails if a bare element selector, or a global `:focus`, `:hover`, `:active` or `:disabled` rule, appears outside a layer.
