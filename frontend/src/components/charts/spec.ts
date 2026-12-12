/**
 * A chart described once, independent of the library that draws it. ECharts and uPlot draw from this;
 * the Recharts components keep their own JSX.
 */
export type SeriesSpec = {
  key: string
  label: string
  color: string
  values: (number | null)[]
  kind: "bar" | "line" | "area" | "step"
  stack?: boolean
  dash?: number[]
  width?: number
  fill?: number
  connect?: boolean
}

export type ScatterSpec = { key: string; label: string; color: string; points: { x: number; y: number; name: string }[] }
export type RefSpec = { y?: number; x?: number; label?: string; color?: string; dash?: boolean }
export type DotSpec = { x: number; y: number; color: string; label?: string }

export type ChartSpec = {
  /** x values: bucket starts, sample times, or indexes when `time` is false */
  x: number[]
  /** x values are bucket starts: bars fill their bucket and the axis is categorical */
  band?: boolean
  time?: boolean
  xDomain?: [number, number]
  xFmt?: (t: number) => string
  series: SeriesSpec[]
  scatter?: ScatterSpec[]
  y?: { min?: number; max?: number; log?: boolean; ticks?: number[]; fmt?: (v: number) => string }
  refs?: RefSpec[]
  dots?: DotSpec[]
  title?: (t: number) => string
  fmt: (v: number) => string
  total?: boolean
  /** no axes, grid or tooltip: sparklines and burn-ups */
  bare?: boolean
}

export const FONT = '11px "Hanken Grotesk Variable", ui-sans-serif, system-ui, sans-serif'

/** A CSS color for a canvas: custom properties resolved against the element that holds the chart. */
export function resolveColor(el: Element, c: string) {
  const m = /^var\((--[\w-]+)\)$/.exec(c.trim())
  return m ? getComputedStyle(el).getPropertyValue(m[1]).trim() || c : c
}

/** The color at the given opacity. Hex colors get an alpha byte; anything else is returned as is. */
export function alpha(c: string, a: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(c)
  return hex ? `#${hex[1]}${Math.round(a * 255).toString(16).padStart(2, "0")}` : c
}

const NICE = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/** A round upper bound for an axis, at most a fifth above the value. */
export function niceMax(v: number) {
  if (!(v > 0)) return 1
  const mag = 10 ** Math.floor(Math.log10(v))
  const step = NICE.find(s => s * mag >= v) ?? 10
  return step * mag
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
export const esc = (s: string) => s.replace(/[&<>"']/g, ch => ESC[ch])

export type TipRow = { color: string; label: string; value: string; dash?: boolean }

/** Tooltip markup shared by the canvas renderers, matching the Recharts tooltip. Every text is escaped. */
export function tipHtml(title: string, rows: TipRow[], total?: string) {
  const row = (r: TipRow) =>
    `<div class="grid grid-cols-[12px_auto_1fr] items-center gap-2 leading-6"><i class="${r.dash ? "h-0 w-3 border-t-2 border-dashed" : "h-[3px] w-3 rounded-full"}" style="${r.dash ? `border-color:${esc(r.color)}` : `background:${esc(r.color)}`}"></i><b class="font-semibold">${esc(r.value)}</b><span class="truncate text-muted-foreground">${esc(r.label)}</span></div>`
  return `<div class="numeric min-w-48 max-w-80 rounded-xl border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">`
    + `<div class="mb-1.5 font-medium text-muted-foreground">${esc(title)}</div>${rows.map(row).join("")}`
    + (total != null ? `<div class="mt-1.5 grid grid-cols-[12px_auto_1fr] items-center gap-2 border-t pt-1.5 leading-6"><i></i><b class="font-semibold">${esc(total)}</b><span class="text-muted-foreground">total</span></div>` : "")
    + `</div>`
}
