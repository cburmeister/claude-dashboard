# Design

The dashboard is a working tool: it is read at a glance and scanned in
detail. The direction is Control room: dark first, dense panels on a
near-black page, hairline borders, a tab bar across the top, and one amber
accent. Precision and density come before ornament, and data colors never
change meaning.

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

All tokens are in `src/index.css`: `:root` for light, `.dark` for dark. The
theme switch in the top bar sets the `dark` class. A script in `index.html`
sets it before first paint, so the page never flashes the wrong theme.

- **Neutrals** map onto shadcn's roles: `background`, `card`, `popover`,
  `muted`, `accent`, `border`, `input`. Dark: a near-black page (#0b0d11),
  panels a step up (#12151b), hairlines (#222833). Light: a grey page, white
  panels. `header` is the top bar; `track` is the empty part of a meter.
- **Accent** `ring` and `tab-on` are amber: the current tab's underline and
  focus rings. Never used for text on light backgrounds.
- **Chart slots** `chart-1` to `chart-8` run amber, sky, mint, orange,
  violet, rose, cyan, lime, a step darker in light mode; `chart-other` is
  grey and `seq-1` to `seq-7` an amber ramp. That order passes the dataviz
  validator in both themes (`validate_palette.js`: lightness band, chroma,
  colour-blind separation of neighbours, contrast). A model, seat, or
  category keeps its slot; models skip slot 4 so amber and orange never sit
  together. Every chart has a legend and a table view.
- **Status** `good`, `warning`, `critical` always come with a shape (circle,
  triangle, square) and a word. A tile's change against the previous period
  stays in ink: more spend or fewer reviews is not good or bad by itself. Its
  hover text says which way is better where one is.
- **Link** is a darker blue than `chart-1`, for text contrast.

## Type

One family, Hanken Grotesk. Its figures are tabular, so numbers line up in
tiles and tables.

| Role | Size | Weight |
|---|---|---|
| Stat value | 1.5rem | 700 |
| Quota value | 1.125rem | 700 |
| Section heading | 1rem | 600 |
| Total in a chart header | 1.25rem | 600 |
| Panel title | 0.8125rem | 600 |
| Body, table | 0.8125rem | 400–500 |
| Meta, panel description, axis | 0.6875–0.75rem | 400–500 |

Nothing that carries meaning is under 12px; the detector's floor.

## Charts

Every chart follows the dataviz mark specs: bars at most 24px wide with a 4px
rounded top on the topmost segment and a 2px gap between stacked segments;
2px lines; solid hairline grid; reference lines dashed 6/4 at 1.5px in the
muted text color, ending in their name and number. Every chart has a legend
when it has two or more series, and a table view. Charts that share the time
buckets share a crosshair.

Time charts share one component (`src/components/charts/time-chart.tsx`):
the card header switches the drawing (stacked bars, lines, stacked area,
share of total) and overlays the previous period's total as a dashed line
(not offered for share of total, which has no comparable total). Stacked
areas use straight segments, so layers never cross between points.

| Concept | What it answers |
|---|---|
| Quota strip | Every plan limit in one row at the top: use, a mark for how much of the window has gone, and a forecast (runs out in, or use at reset), plus extra usage |
| KPI strip | Twelve figures in one panel, six to a row, divided by hairlines |
| Insights | The few findings worth acting on, in words, most urgent first: at most two quota warnings, then spend pace, a dominant project, a failing tool, a cache dip |
| Failing tools | Tools and MCP servers with 20 or more calls, by the share that failed, worst first |
| Stat tile | A value, its change against the previous period, and a smooth sparkline with the latest point marked |
| Spend pace | Running cost by day, this range against the same days one range earlier: the gap is how much faster or slower spend is going |
| Spend | By model, seat, or project, as cost or output tokens. Each group's total in the header; select one to put it on the baseline in its color, with the others folded into one gray stack. Projects past the top seven fold into Other |
| Pace meter | A quota bar with notches at 70% and 90%, a dashed mark for how much of the window has gone, and a forecast: use at reset, or when the limit runs out first |
| Cache hit rate | The hit rate per period on a zoomed scale, against the whole range as a dashed line, so a dip stands out |
| Activity | Sessions, prompts, and agent time in one chart; the header shows each total and picks the one drawn |
| When you prompt | A weekday-by-hour heatmap on the sequential ramp, with row totals to the right, column totals above, and a readout of the cell under the pointer |
| Top tools | Ranked bars, with the failed share at the end of each bar in the status red |
| Time to merge | One dot per merged PR on a log scale of hours, with the median as a reference line |
| Claude Code share | The share of the org's merged PRs that say Claude Code, per week, with the latest full week labelled |

## Layout

- Desktop: a sticky two-row bar. The top row holds the brand, the section
  tabs (the one in view is underlined in amber) and the theme switch; the
  second holds the range, bucket size, seat, project, freshness and refresh
  setting. Below it, sections of 8px-radius panels with 12–16px gaps, 32px
  apart, up to 1920px wide.
- Time buckets are hours for 24h, days for 7d, 30d and 90d, and weeks for 1y,
  so a bar chart holds at most about 90 bars and a 7-day view reads as 7.
- Below 768px the tabs become a scrolling strip under the brand, and the bar
  scrolls away with the page so it does not cover a third of the screen.
- Panels have a hairline border and no shadow. Only overlays (menus, toasts)
  have a shadow.

## Motion

Motion shows a change of state and nothing else: color on hover and press,
the meter fill, and one authored moment, the theme switch, where the new
theme grows as a circle from the control (View Transitions). With reduced
motion set, the reveal, smooth scrolling, and the meter transition are off.
A refresh holds the last render: there is no skeleton flash.
