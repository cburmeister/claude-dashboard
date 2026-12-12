# Design

The dashboard is a board of cards, like a monitoring tool: no sections and
no headings between them, a 12-column grid that fills the window, every
card a fixed size class with its chart filling the card. It is read at a
glance and scanned in detail. Each card has a one-line title, the figure
that matters beside it, a one-line note, and a menu (the ⋯ button) for its
display options.

The colors are Catppuccin: Latte in light, Mocha in dark. Mauve is the one
accent. There is no orange or yellow, except yellow for the warning status.

## Stack

The page lives in `frontend/` and builds into `web/`, which the Python server
serves as static files.

| Part | Choice |
|---|---|
| Components | shadcn/ui, style `base-mira` (compact, made for dense interfaces), on Base UI. The generated components are in `src/components/ui`. One carries a local edit to re-apply after a regenerate: the toaster reads the app theme instead of `next-themes` (remove `next-themes` from package.json again). To change style, set `style` in `components.json` and run `npx shadcn add <every component in src/components/ui> --overwrite`. |
| Charts | Recharts, through shadcn's `ChartContainer`, so series colors are CSS variables and follow the theme with no redraw |
| Styling | Tailwind CSS 4; the tokens are CSS variables in `src/index.css` |
| Build | Vite 8 and TypeScript 7; `oxlint` for lint |
| Font | Hanken Grotesk, variable, from `@fontsource-variable` |
| Icons | lucide |

`make dev` serves the page with hot reload on port 5173 and sends `/api` to
the dashboard on 7878. `make lint` type-checks and lints.

## Tokens

All tokens are in `src/index.css`: `:root` for Latte, `.dark` for Mocha,
with the hex values from catppuccin.com/palette. The theme switch in the top
bar sets the `dark` class; a script in `index.html` sets it before first
paint. The top bar is always Mocha.

| Role | Latte | Mocha |
|---|---|---|
| Page (`background`) | crust #dce0e8 | crust #11111b |
| Top bar (`header`) | Mocha mantle | mantle #181825 |
| Card | base #eff1f5 | base #1e1e2e |
| Border, track | surface0 #ccd0da | surface0 #313244 |
| Text | text #4c4f69 | text #cdd6f4 |
| Muted text | subtext1 #5c5f77 | subtext0 #a6adc8 |
| Accent, ring, `chart-1` | mauve #8839ef | mauve #cba6f7 |
| Link | blue #1e66f5 | blue #89b4fa |

- **Chart slots** `chart-1` to `chart-7` are mauve, teal, blue, maroon,
  lavender, green, sapphire; `chart-8` is pink and `chart-other` overlay.
  That order has the widest separation of any order of these accents
  (dataviz `validate_palette.js`, searched over every order of slots 2-7).
  Both themes pass colour-blind separation. Latte passes the normal-vision
  floor; its teal is under the chroma floor, and lavender, green and
  sapphire are under 3:1 against the card. Mocha fails the normal-vision
  floor (maroon and lavender, slots 4 and 5, are ΔE 13.4 apart, under 15),
  the lightness band and the chroma floor, because Mocha accents are
  pastel. The brief pins Catppuccin, so the hex values stay, and every
  chart has a legend and a table view. Peach and yellow are left out of
  the slots.
- **Models** keep a slot: Opus 5.5 mauve, Fable 5.2 teal, Haiku 5.5 blue,
  Sonnet 5.5 maroon, Opus 5 lavender, Fable 5.1 sapphire.
- **Sequential** `seq-1` to `seq-7` mix mauve into the card color, for the
  heatmaps and calendars.
- **Status** `good` green, `warning` yellow, `critical` red, always with a
  word. A figure's change against the previous period stays in ink.

## Type

One family, Hanken Grotesk, with tabular figures.

| Role | Size | Weight |
|---|---|---|
| Figure value | 1.5rem | 700 |
| Limit value | 1rem | 700 |
| Card title, figure beside it | 0.8125rem | 600, 400 |
| Body, table, list, note | 0.75rem | 400–500 |
| Axis, calendar and heatmap labels | 0.6875rem | 400 |

Nothing that carries meaning is under 11px; the design checker reports 0
findings.

## Cards

| Card | What it answers |
|---|---|
| Figures | Six numbers against the period before, each with a sparkline: spend, PRs merged, lines changed, spend per merged PR, fan-out, cache hit rate |
| Running now | Sessions with a response in the last ten minutes |
| Seat limits | One card per seat: a burn-up per limit (use so far, a dotted lead-in before the first reading, the current pace dashed to the reset, and when it runs out), and extra usage |
| Spend | By model, seat or project, as cost or output (in the menu). Each group's total is a chip; select one to set it against the rest |
| Costliest sessions | The 25 costliest sessions in range, ranked: title and project, a cost bar and amount, agent working time, and when it last ran (a green dot and "running" for live ones). Hover for the details; select a row to copy `claude --resume <id>` |
| Sessions at once | Sessions active in each slot, with the peak and the average while any ran |
| When you prompt | Weekday by hour on the sequential ramp, with row and column totals |
| Supervisor | How many agents your replies keep busy. Fan-out (Olsen and Wood, CHI 2004) = (run + reply) ÷ reply, from the median agent run per prompt and the median reply under 3 min; replies after 3 min or more; long runs (5 min+) and their share of the work; and agent time split between working and waiting on you (waits capped at 1 h). Interactive sessions only |
| How busy you were | Weekday hours 9–18 by the share spent answering agents (replies under 3 min, merged across sessions), as a histogram. Bins past 70%, where Cummings and Guerlain (2007) saw operator performance drop, are red |
| Agent run and your reply | The two medians behind fan-out, per period |
| Prompts, tool calls per prompt | Time charts; the menu switches bars, lines, stacked area and share of total, and overlays the previous period |
| Spend split, Projects | Model and seat shares as thin bars; projects ranked by cost |
| Merged PRs, two years | My merged PRs per week for 104 weeks, split by the Claude Code line, with reviews given as a line on the same scale |
| Time to merge, Claude Code share | One dot per merged PR on a log scale; the org's weekly share |
| Failing tools, Context pressure, How sessions start, API errors | What failed or strained |
| Open PRs, merged PRs, artifacts, sessions | Sortable tables that scroll inside their card |
| Spend and prompts by day | A year as calendars; cells grow with the card |
| Top tools, MCP servers, shell commands, skills | Ranked lists that scroll inside their card |

## Layout

- The top bar is one row: brand, date range, range and bucket size, seat,
  project, freshness, refresh setting, theme. It sticks on wide screens.
- The board is 12 columns from 1280px, 6 from 768px, 1 below. Cards span
  2, 3, 4 or 6 columns (3, 3, 3 or 6 at 6 columns), with 12px gaps; the
  grid packs densely so a narrow screen leaves no holes.
- A row is as tall as its tallest card. Charts sit in an absolute layer that
  fills the rest of the card, at least 150px, so every card in a row ends
  at the same line with no dead space, and a chart never makes its row
  taller. Lists and tables scroll inside their card.
- Cards have a hairline ring and no shadow. Only overlays (menus, toasts,
  tooltips) have one. A card that fails to draw shows its own error and
  leaves the rest of the board alone.

## Motion

Motion shows a change of state and nothing else: color on hover and press,
the meter fill, and one authored moment, the theme switch, where the new
theme grows as a circle from the control (View Transitions). With reduced
motion set, the reveal, smooth scrolling, and the meter transition are off.
A refresh holds the last render: there is no skeleton flash, and the
layout does not move.
