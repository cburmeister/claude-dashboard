import { useState, type ReactNode } from "react"
import { Area, Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts"
import { DropdownMenuCheckboxItem, DropdownMenuGroup, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { ChartCard, Empty, FillChart, Legend, MenuChoice, axisTick, seriesTable, stackShape, useHidden, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { bucketLabel, fmt, tickLabel } from "@/lib/format"
import type { Dashboard } from "@/lib/types"
import { useChartLib } from "@/lib/chart-lib"
import { Plot } from "@/components/charts/plot"
import type { ChartSpec } from "@/components/charts/spec"

export type View = "bars" | "lines" | "area" | "share"

const VIEWS: { value: View; label: string }[] = [
  { value: "bars", label: "Stacked bars" },
  { value: "lines", label: "Lines" },
  { value: "area", label: "Stacked area" },
  { value: "share", label: "Share of total" },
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

/** A chart's display options as card menu entries: how to draw it, and whether to overlay the previous period. */
export function ChartOptions({ opts, set, views = VIEWS.map(v => v.value), compare = true }: {
  opts: ChartOpts
  set: (patch: Partial<ChartOpts>) => void
  views?: View[]
  compare?: boolean
}) {
  const shown = VIEWS.filter(v => views.includes(v.value))
  return (
    <>
      {shown.length > 1 && <MenuChoice label="Draw as" value={opts.view} options={shown} onChange={v => set({ view: v })} />}
      {compare && (
        <DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={opts.compare} disabled={opts.view === "share"} onCheckedChange={c => set({ compare: c })}>
            Compare with the previous period
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
      )}
    </>
  )
}

type Row = Record<string, number | null>
const PREV = "__prev"

/**
 * One time series, drawn as stacked bars, lines, stacked area, or each series' share of the total,
 * with the previous period's total as a dashed line when `compare` is given.
 */
export function TimeChart({ d, series, fmt: f, view, compare, hidden }: {
  d: Dashboard
  series: SeriesDef[]
  fmt: Fmt
  view: View
  compare?: (number | null)[] | null
  hidden?: Set<string>
}) {
  const lib = useChartLib()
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
  if (lib !== "recharts") {
    const spec: ChartSpec = {
      x: d.x, band: true, xFmt: t => tickLabel(t, d), title: t => bucketLabel(t, d),
      series: [
        ...visible.map(s => ({ key: s.key, label: s.label, color: s.color, values: rows.map(r => r[s.key]),
          kind: view === "bars" ? "bar" as const : view === "lines" ? "line" as const : "area" as const, stack: view !== "lines", fill: share ? 0.35 : 0.2 })),
        ...(compare && !share ? [{ key: PREV, label: "Previous period", color: "var(--muted-foreground)", values: rows.map(r => r[PREV]), kind: "line" as const, dash: [5, 4], width: 1.75 }] : []),
      ],
      y: share ? { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], fmt: v => yFmt(v) } : { fmt: v => yFmt(v) },
      fmt: v => yFmt(v, true), total: view !== "lines" && !share,
    }
    return <Plot lib={lib} spec={spec} />
  }
  return (
    <FillChart config={config}>
      <ComposedChart data={rows} margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={6} minTickGap={32} tick={axisTick}
          tickFormatter={t => tickLabel(Number(t), d)} />
        <YAxis width={40} tickLine={false} axisLine={false} tick={axisTick} tickFormatter={v => yFmt(Number(v))}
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
    </FillChart>
  )
}

/** The legend entry for the dashed previous-period line. */
export function CompareKey() {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 px-1.5 text-xs text-muted-foreground">
      <i className="h-0 w-3.5 border-t-2 border-dashed border-muted-foreground" />
      Previous period
    </span>
  )
}

/** A chart card for one time series, with its display options, legend, and table view. */
export function TimeCard({ id, title, figure, description, d, series, fmt: f, compare, defaults = { view: "bars", compare: false }, views, className }: {
  id: string
  title: ReactNode
  figure?: ReactNode
  description?: ReactNode
  d: Dashboard
  series: SeriesDef[]
  fmt: Fmt
  compare?: (number | null)[] | null
  defaults?: ChartOpts
  views?: View[]
  className?: string
}) {
  const [opts, set] = useChartOptions(id, defaults)
  const { hidden, toggle } = useHidden()
  const comparing = opts.compare && !!compare && opts.view !== "share"
  return (
    <ChartCard className={className} title={title} figure={figure} description={description} table={seriesTable(d, series, f)}
      menu={<ChartOptions opts={opts} set={set} views={views} compare={!!compare} />}>
      <Legend items={series} hidden={hidden} onToggle={toggle} extra={comparing ? <CompareKey /> : null} />
      <TimeChart d={d} series={series} fmt={f} view={opts.view} compare={comparing ? compare : null} hidden={hidden} />
    </ChartCard>
  )
}
