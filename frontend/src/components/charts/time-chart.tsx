import { useState, type ReactNode } from "react"
import { Area, Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts"
import { ChartArea, ChartColumnStacked, ChartSpline, History, Percent } from "lucide-react"
import { cn } from "@/lib/utils"
import { ChartContainer } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Toggle } from "@/components/ui/toggle"
import { segmented } from "@/components/controls"
import { ChartCard, Empty, Legend, axisTick, seriesTable, stackShape, useHidden, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { bucketLabel, fmt, tickLabel } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

export type View = "bars" | "lines" | "area" | "share"

export const VIEWS: { value: View; label: string; icon: typeof ChartArea }[] = [
  { value: "bars", label: "Stacked bars", icon: ChartColumnStacked },
  { value: "lines", label: "Lines", icon: ChartSpline },
  { value: "area", label: "Stacked area", icon: ChartArea },
  { value: "share", label: "Share of total", icon: Percent },
]

export type ChartOpts = { view: View; compare: boolean }

/** A chart's display options, kept per chart in the browser. */
export function useChartOptions(id: string, defaults: ChartOpts): [ChartOpts, (patch: Partial<ChartOpts>) => void] {
  const key = `chart:${id}`
  const [opts, setOpts] = useState<ChartOpts>(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null")
      if (raw && typeof raw === "object" && "view" in raw && VIEWS.some(v => v.value === (raw as ChartOpts).view)) {
        return { ...defaults, ...(raw as Partial<ChartOpts>) }
      }
    } catch (e) {
      console.warn("chart options not read", key, e)
    }
    return defaults
  })
  const set = (patch: Partial<ChartOpts>) => setOpts(o => {
    const next = { ...o, ...patch }
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch (e) {
      console.warn("chart options not saved", key, e)
    }
    return next
  })
  return [opts, set]
}

/** The view switch and the compare toggle for a chart card's header. */
export function ChartOptions({ opts, set, views = VIEWS.map(v => v.value), compare = true }: {
  opts: ChartOpts
  set: (patch: Partial<ChartOpts>) => void
  views?: View[]
  compare?: boolean
}) {
  const shown = VIEWS.filter(v => views.includes(v.value))
  const canCompare = compare && opts.view !== "share"
  return (
    <div className="flex items-center gap-1.5">
      {shown.length > 1 && (
        <ToggleGroup size="sm" spacing={0.5} aria-label="Chart type" value={[opts.view]} className={segmented.group}
          onValueChange={v => v[0] && set({ view: v[0] as View })}>
          {shown.map(v => (
            <ToggleGroupItem key={v.value} value={v.value} aria-label={v.label} title={v.label} className={cn(segmented.item, "px-2")}>
              <v.icon className="size-3.5" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {compare && (
        <Toggle size="sm" pressed={opts.compare && canCompare} disabled={!canCompare} onPressedChange={p => set({ compare: p })}
          aria-label="Compare with the previous period" title={canCompare ? "Compare with the previous period" : "Not available for share of total"}
          className={cn(segmented.item, "h-8 gap-1.5 border border-transparent px-2.5 aria-pressed:border-border")}>
          <History className="size-3.5" />
          <span className="hidden sm:inline">Compare</span>
        </Toggle>
      )}
    </div>
  )
}

type Row = Record<string, number | null>
const PREV = "__prev"

/**
 * One time series, drawn as stacked bars, lines, stacked area, or each series' share of the total,
 * with the previous period's total as a dashed line when `compare` is given.
 */
export function TimeChart({ d, series, fmt: f, view, compare, height = 220, hidden }: {
  d: Dashboard
  series: SeriesDef[]
  fmt: Fmt
  view: View
  compare?: (number | null)[] | null
  height?: number
  hidden?: Set<string>
}) {
  const visible = series.filter(s => !hidden?.has(s.key))
  const keys = visible.map(s => s.key)
  const share = view === "share"
  const rows: Row[] = d.x.map((t, i) => {
    const row: Row = { t }
    const total = visible.reduce((s, x) => s + (x.values[i] ?? 0), 0)
    for (const s of series) {
      const v = s.values[i] ?? null
      row[s.key] = share ? (total && v != null ? v / total : null) : v
    }
    if (compare && !share) row[PREV] = compare[i] ?? null
    return row
  })
  const labels: Record<string, string> = Object.fromEntries(series.map(s => [s.key, s.label]))
  const colors: Record<string, string> = Object.fromEntries(series.map(s => [s.key, s.color]))
  const config = Object.fromEntries(series.map(s => [s.key, { label: s.label, color: s.color }]))
  const yFmt: Fmt = share ? (v, full) => fmt.pct(v, full ? 1 : 0) : f
  if (!d.x.length) return <Empty>No data in this range yet</Empty>
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <ComposedChart data={rows} syncId="time" margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} minTickGap={32} tick={axisTick}
          tickFormatter={t => tickLabel(Number(t), d)} />
        <YAxis width={48} tickLine={false} axisLine={false} tick={axisTick} tickFormatter={v => yFmt(Number(v))}
          domain={share ? [0, 1] : [0, "auto"]} ticks={share ? [0, 0.25, 0.5, 0.75, 1] : undefined} allowDecimals={!share && view !== "bars"} />
        <Tooltip isAnimationActive={false} cursor={view === "bars" ? { fill: "var(--accent)", radius: 4 } : { stroke: "var(--border)" }}
          content={p => {
            if (!p.active || !p.payload?.length) return null
            const row = p.payload[0]?.payload as Row | undefined
            if (!row) return null
            const shown = [...visible].reverse().filter(s => row[s.key] != null)
            const total = visible.reduce((s, x) => s + (x.values[d.x.indexOf(Number(row.t))] ?? 0), 0)
            return (
              <div className="numeric min-w-48 rounded-xl border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
                <div className="mb-1.5 font-medium text-muted-foreground">{bucketLabel(Number(row.t), d)}</div>
                {shown.map(s => (
                  <div key={s.key} className="grid grid-cols-[12px_auto_1fr] items-center gap-2 leading-6">
                    <i className="h-[3px] w-3 rounded-full" style={{ background: colors[s.key] }} />
                    <b className="font-semibold">{yFmt(row[s.key] as number, true)}</b>
                    <span className="truncate text-muted-foreground">{labels[s.key]}</span>
                  </div>
                ))}
                {(shown.length > 1 || row[PREV] != null) && (
                  <div className="mt-1.5 grid grid-cols-[12px_auto_1fr] items-center gap-2 border-t pt-1.5 leading-6">
                    <i />
                    <b className="font-semibold">{f(total, true)}</b>
                    <span className="text-muted-foreground">total</span>
                    {row[PREV] != null && (
                      <>
                        <i className="h-0 w-3 border-t-2 border-dashed border-muted-foreground" />
                        <b className="font-semibold">{f(row[PREV] as number, true)}</b>
                        <span className="text-muted-foreground">previous period</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          }} />
        {visible.map(s => {
          if (view === "bars") {
            return <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} maxBarSize={28} isAnimationActive={false} shape={stackShape(keys, s.key)} />
          }
          if (view === "lines") {
            return <Line key={s.key} dataKey={s.key} type="monotone" stroke={s.color} strokeWidth={2} dot={false} connectNulls isAnimationActive={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />
          }
          return <Area key={s.key} dataKey={s.key} stackId="a" type="linear" stroke={s.color} strokeWidth={1.75} fill={s.color}
            fillOpacity={view === "share" ? 0.35 : 0.2} connectNulls isAnimationActive={false} activeDot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)" }} />
        })}
        {compare && !share && (
          <Line dataKey={PREV} type="monotone" stroke="var(--muted-foreground)" strokeWidth={1.75} strokeDasharray="5 4" dot={false}
            connectNulls isAnimationActive={false} activeDot={false} legendType="none" />
        )}
      </ComposedChart>
    </ChartContainer>
  )
}

/** The legend entry for the dashed previous-period line. */
export function CompareKey() {
  return (
    <span className="inline-flex h-7 items-center gap-2 px-2 text-[13px] text-muted-foreground">
      <i className="h-0 w-3.5 border-t-2 border-dashed border-muted-foreground" />
      Previous period
    </span>
  )
}

/** A chart card for one time series, with its display options, legend, and table view. */
export function TimeCard({ id, title, description, d, series, fmt: f, compare, defaults = { view: "bars", compare: false }, views, className, height }: {
  id: string
  title: ReactNode
  description?: ReactNode
  d: Dashboard
  series: SeriesDef[]
  fmt: Fmt
  compare?: (number | null)[] | null
  defaults?: ChartOpts
  views?: View[]
  className?: string
  height?: number
}) {
  const [opts, set] = useChartOptions(id, defaults)
  const { hidden, toggle } = useHidden()
  const comparing = opts.compare && !!compare && opts.view !== "share"
  return (
    <ChartCard className={className} title={title} description={description} table={seriesTable(d, series, f)}
      action={<ChartOptions opts={opts} set={set} views={views} compare={!!compare} />}>
      <Legend items={series} hidden={hidden} onToggle={toggle} extra={comparing ? <CompareKey /> : null} />
      <TimeChart d={d} series={series} fmt={f} view={opts.view} compare={comparing ? compare : null} hidden={hidden} height={height} />
    </ChartCard>
  )
}
