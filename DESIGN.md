# Design

The dashboard is a working tool: it is read at a glance and scanned in
detail. Precision and density come before ornament. The shell gives it its
identity: a dark ink rail, one typeface, and data colors that never change
meaning.

## Build

There is no build step. `web/` is served as is, and the page uses platform
features in place of tooling:

| Need | Feature |
|---|---|
| Themes | `color-scheme` plus `light-dark()` on every color token |
| Colors | OKLCH for neutrals; the data palette stays in sRGB hex |
| Structure | cascade layers (`vendor`, `reset`, `tokens`, `base`, `shell`, `components`, `charts`) and native nesting |
| Responsive cards | container queries (`.card`, `.kpi-group`) |
| Section tracking | `scroll-target-group` and `:target-current`, with an `IntersectionObserver` where they are missing |
| Scroll edges | scroll-driven animations fade the edge of a table or nav strip that scrolls |
| Selects | `appearance: base-select`, with the native select where it is missing |
| Theme switch | the View Transitions API: the new theme grows as a circle from the control |
| Entrances | `@starting-style` and `transition-behavior: allow-discrete` |

Charts draw on canvas, which needs concrete colors. `app.js` resolves each
token through a hidden element and a 1×1 canvas (`rgbOf`), and clears that
cache when the theme changes.

## Tokens

All tokens live in `style.css`, `@layer tokens`.

- **Neutrals** are cool graphite (OKLCH hue 275): `--page`, `--surface`,
  `--surface-2`, `--raised`, `--ink`, `--ink-2`, `--grid`, `--axis`,
  `--border`, `--border-strong`, `--wash`, `--wash-2`, `--empty`.
- **Rail** is ink with a violet cast (`--rail`, hue 288). It is dark in both
  themes and sets `color-scheme: dark` for its own contents.
- **Accent** `--accent` is clay, from the brand mark. It is used for focus
  rings, the current section icon, and select checkmarks. It is not used for
  data.
- **Data series** `--s1` to `--s8`, `--other`, and the `--seq-*` ramp keep
  their slot order in both themes. A model, seat, or category keeps its slot;
  color never follows rank.
- **Status** `--good`, `--warning`, `--critical` always come with a shape
  (circle, triangle, square) and a word.

Contrast, measured in Chrome: `--ink-2` on every surface is 6.0:1 or more in
light and 7.1:1 or more in dark. `--accent` on the page is 4.2:1 (focus rings
need 3:1).

## Type

One family: Hanken Grotesk, variable, self-hosted in `web/vendor/fonts`. Its
figures are tabular, so numbers line up in tiles and tables.

| Role | Size | Weight |
|---|---|---|
| KPI value | 1.75rem | 600 |
| Section heading | 1.25rem | 600 |
| Card title, brand | 0.9375rem | 600 |
| Body, controls | 0.875rem | 400–500 |
| Card subtitle, table, legend | 0.8125rem | 400 |
| Meta, axis, footer | 0.75rem | 400–500 |

## Layout

- Desktop: a 236px rail, a sticky top bar with the filters, and a 12-column
  grid of cards with 16px gaps. Sections are 40px apart.
- Below 1024px the rail becomes a sticky header with a scrolling section
  strip. Below 640px the filters take the full width.
- Spacing uses a 4px base (`--sp-*`). Cards have a 12px radius and a
  hairline border, with no shadow. Only overlays (tooltip, toast, select
  picker) have a shadow.

## Motion

Motion shows a change of state and nothing else: 150ms on hover and press,
600ms on a meter fill, and one authored moment, the theme reveal. With
reduced motion set, the reveal, smooth scrolling, the skeleton shimmer, and
the meter transitions are off.
