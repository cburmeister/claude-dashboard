# Design

The dashboard is a working tool: it is read at a glance and scanned in
detail. The page reads top to bottom as eight questions, in the order they
come up: what is running and which limits will run out, what this period
cost and bought, where the sessions ran, when and how I work, where the
spend goes, what shipped, what failed, and the year so far. Each section
opens with one sentence worked out from the data, so the page can be read
without looking at a chart.

The visual language is Control room: dark first, dense panels on a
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
- **Status** `good`, `warning`, `critical` always come with a word: a limit
  that runs out before it resets says so in `critical`. A figure's change
  against the previous period stays in ink: more spend or fewer reviews is
  not good or bad by itself.
- **Link** is a darker blue than `chart-1`, for text contrast.

## Type

One family, Hanken Grotesk. Its figures are tabular, so numbers line up in
tiles and tables.

| Role | Size | Weight |
|---|---|---|
| Figure value | 1.75rem | 700 |
| Section heading | 1.25rem | 600 |
| Limit value | 1.25rem | 600 |
| Section lead | 0.9375rem | 400 |
| Panel title | 0.875rem | 600 |
| Body, table, panel description | 0.8125rem | 400–500 |
| Meta, axis | 0.6875–0.75rem | 400–500 |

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

| Section | Concept | What it answers |
|---|---|---|
| Now | Running now | Sessions with a response in the last ten minutes: title, project, seat, start, cost, last reply |
| Now | Limit burn-up | One per limit and seat: use so far across the window, a dotted lead-in where readings had not begun, the current pace dashed to the reset, the limit line, and a verdict ("Runs out Fri 9:49 PM" in the status red, or the use at reset) |
| This period | Figures | Six numbers that say what the period bought: spend, PRs merged, lines changed, spend per merged PR, agent minutes per prompt, cache hit rate; each with its change against the period before and a sparkline |
| This period | Spend | By model, seat, or project, as cost or output tokens. Each group's total in the header; select one to put it on the baseline in its color, with the others folded into one gray stack |
| Sessions | Session timeline | Every session on the clock: one band per project (top eight, then the rest), one bar per stretch of activity, packed into lanes so overlaps show as parallel work; colored by model or seat; a ring marks the ones running now; select a bar to copy `claude --resume <id>` |
| Sessions | Concurrency | Sessions running at once per slot, with the peak and the average while any ran |
| Rhythm | When you prompt | A weekday-by-hour heatmap on the sequential ramp, with row and column totals and a readout of the cell under the pointer |
| Rhythm | Hand-off | Agent minutes per prompt and tool calls per prompt over time: how much work each request buys |
| Rhythm | What you delegate | Interactive against headless sessions by cost, and subagent calls by type |
| Where it goes | Projects | A sortable table with an inline cost bar per project |
| Where it goes | Split bar | Model and seat shares of cost as one thin bar each, shares and dollars in the key |
| Shipping | Two years | Merged PRs per week for 104 weeks, split by whether they say Claude Code, with reviews given as a line on the same count scale |
| Shipping | Time to merge | One dot per merged PR on a log scale of hours, with the median as a reference line |
| Shipping | Claude Code share | The share of the org's merged PRs that say Claude Code, per week |
| Health | Failing tools | Tools and MCP servers with 20 or more calls, by the share that failed, worst first |
| Health | Context pressure | Sessions by peak context (under 200K up to 800K and over), with compactions |
| Health | Cache hit rate | The hit rate per period on a zoomed scale, against the whole range as a dashed line, so a dip stands out |
| History | Calendar | A year of days, Monday-aligned, on the sequential ramp in quantile steps: spend and prompts. Days before the data begins are outlined, not empty |

## Layout

- Desktop: a sticky two-row bar. The top row holds the brand, the section
  tabs (the one in view is underlined in amber) and the theme switch; the
  second holds the range, bucket size, seat, project, freshness and refresh
  setting. Below it, eight sections 48px apart, each a heading, a lead
  sentence, and 8px-radius panels with 16px gaps, up to 1680px wide.
- Time buckets are hours for 24h, days for 7d, 30d and 90d, and weeks for 1y,
  so a bar chart holds at most about 90 bars and a 7-day view reads as 7.
  The session timeline uses 10-minute slots up to 8 days, hours beyond.
- Below 640px panel controls move under the panel's description, and the
  session timeline puts each project's name above its lanes so the clock
  keeps the full width. Below 768px the tabs become a scrolling strip under
  the brand, and the bar scrolls away with the page.
- Panels have a hairline border and no shadow, and nothing nests a panel in
  a panel. Only overlays (menus, toasts, the timeline readout) have a shadow.

## Motion

Motion shows a change of state and nothing else: color on hover and press,
the meter fill, and one authored moment, the theme switch, where the new
theme grows as a circle from the control (View Transitions). With reduced
motion set, the reveal, smooth scrolling, and the meter transition are off.
A refresh holds the last render: there is no skeleton flash, and the
layout does not move.
