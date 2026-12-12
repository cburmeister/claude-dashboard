import { useState } from "react"
import { Area, AreaChart, CartesianGrid, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts"
import { cn } from "@/lib/utils"
import { ChartCard, FillChart, Empty, MenuChoice, axisTick, seriesTable, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { ChartOptions, CompareKey, TimeChart, useChartOptions } from "@/components/charts/time-chart"
import { bucketLabel, fmt, tickLabel } from "@/lib/format"
import type { Dashboard } from "@/lib/types"
import { useChartLib } from "@/lib/chart-lib"
import { Plot } from "@/components/charts/plot"

const MODEL_SLOT: Record<string, number> = { "Opus 5.5": 1, "Fable 5.2": 2, "Haiku 5.5": 3, "Sonnet 5.5": 4, "Opus 5": 5, "Fable 5.1": 7 }
export const modelColor = (m: string) => (MODEL_SLOT[m] ? `var(--chart-${MODEL_SLOT[m]})` : "var(--chart-other)")
const modelKey = (m: string) => "m_" + m.replace(/\W/g, "_")

/** Known models in their fixed slots; the rest fold into "Other". */
function modelSeries(byModel: Record<string, number[]>, models: string[]): SeriesDef[] {
  const known = models.filter(m => MODEL_SLOT[m]).sort((a, b) => MODEL_SLOT[a] - MODEL_SLOT[b])
  const rest = models.filter(m => !MODEL_SLOT[m])
  const series = known.map(m => ({ key: modelKey(m), label: m, color: modelColor(m), values: byModel[m] }))
  if (rest.length) {
    const values = byModel[rest[0]].map((_, i) => rest.reduce((s, m) => s + (byModel[m][i] ?? 0), 0))
    series.push({ key: "m_other", label: "Other", color: "var(--chart-other)", values })
  }
  return series
}

type Metric = "cost" | "output"
const METRICS: Record<Metric, { label: string; fmt: Fmt; total: (v: number) => string }> = {
  cost: { label: "Cost", fmt: (v, full) => (full ? fmt.usd2(v) : fmt.usd(v)), total: fmt.usd },
  output: { label: "Output tokens", fmt: (v, full) => (full ? fmt.int(v) : fmt.compact(v)), total: fmt.compact },
}

type Group = "model" | "seat" | "project"
const GROUPS: { value: Group; label: string; plural: string }[] = [
  { value: "model", label: "Model", plural: "models" },
  { value: "seat", label: "Seat", plural: "seats" },
  { value: "project", label: "Project", plural: "projects" },
]
const seatLabel = (n: string) => (n === "1" ? "Seat 1 · home" : n === "?" ? "Unknown seat" : `Seat ${n}`)
const seatSlot = (n: string) => (Number(n) >= 1 ? `var(--chart-${Math.min(Number(n), 8)})` : "var(--chart-other)")

/** The series for one grouping. Models and seats keep fixed colors; projects take slots by size, Other is gray. */
function groupSeries(d: Dashboard, group: Group, metric: Metric): SeriesDef[] {
  const s = d.series
  if (group === "model") return modelSeries(metric === "cost" ? s.cost_by_model : s.output_by_model, s.models)
  const by = group === "seat" ? (metric === "cost" ? s.cost_by_seat : s.output_by_seat) : (metric === "cost" ? s.cost_by_project : s.output_by_project)
  const order = (group === "seat" ? s.seats : s.projects) ?? []
  return order.filter(k => by?.[k]).map((k, i) => ({
    key: `${group}_${k}`.replace(/\W/g, "_"),
    label: group === "seat" ? seatLabel(k) : k,
    color: k === "Other" ? "var(--chart-other)" : group === "seat" ? seatSlot(k) : `var(--chart-${Math.min(i + 1, 8)})`,
    values: by?.[k] ?? [],
  }))
}

/**
 * Spend over time, grouped by model, seat, or project. Each group's total is a chip above the chart;
 * selecting one puts it on the baseline in its color with the others folded into one gray stack.
 */
export function Spend({ d }: { d: Dashboard }) {
  const [metric, setMetric] = useState<Metric>("cost")
  const [group, setGroup] = useState<Group>("model")
  const [focus, setFocus] = useState<string | null>(null)
  const [opts, setOpts] = useChartOptions("spend", { view: "bars", compare: false })
  const all = groupSeries(d, group, metric)
  const focused = all.find(s => s.key === focus)
  const groupName = GROUPS.find(g => g.value === group)?.plural ?? ""
  const series: SeriesDef[] = focused
    ? [focused, { key: "rest", label: `Other ${groupName}`, color: "var(--chart-other)",
        values: d.x.map((_, i) => all.reduce((s, x) => s + (x.key === focused.key ? 0 : x.values[i] ?? 0), 0)) }]
    : all
  const m = METRICS[metric]
  const sum = (a: (number | null)[]) => a.reduce<number>((t, v) => t + (v ?? 0), 0)
  const grand = all.reduce((t, x) => t + sum(x.values), 0)
  const compare = metric === "cost" ? d.previous_series?.cost : d.previous_series?.output
  const comparing = opts.compare && opts.view !== "share" && !!compare
  const chips = [{ key: null, label: "All", color: null, total: grand }, ...all.map(s => ({ key: s.key, label: s.label, color: s.color, total: sum(s.values) }))]
  return (
    <ChartCard title={`${metric === "cost" ? "Spend" : "Output tokens"} by ${GROUPS.find(g => g.value === group)?.label.toLowerCase()}`}
      description={metric === "cost" ? "What these tokens would cost at API list prices" : "Output tokens, thinking included"}
      table={seriesTable(d, all, m.fmt)}
      menu={<>
        <MenuChoice label="Group by" value={group} options={GROUPS} onChange={g => { setGroup(g); setFocus(null) }} />
        <MenuChoice label="Measure" value={metric} options={[{ value: "cost", label: "Cost" }, { value: "output", label: "Output tokens" }]} onChange={setMetric} />
        <ChartOptions opts={opts} set={setOpts} compare={!!compare} />
      </>}>
      <div className="-mx-1.5 mb-1 flex flex-wrap gap-0.5" role="group" aria-label={`Set one of the ${groupName} against the rest`}>
        {chips.map(c => (
          <button key={c.key ?? "all"} type="button" aria-pressed={focus === c.key} onClick={() => setFocus(c.key)} title={c.label}
            className={cn("inline-flex h-6 max-w-48 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              focus === c.key && "bg-muted text-foreground")}>
            {c.color && <i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: c.color }} />}
            <span className="truncate">{c.label}</span>
            <b className="numeric font-semibold text-foreground">{m.total(c.total)}</b>
          </button>
        ))}
        {comparing && <CompareKey />}
      </div>
      <TimeChart d={d} series={series} fmt={m.fmt} view={opts.view} compare={comparing ? compare : null} />
    </ChartCard>
  )
}

type CacheRow = { t: number; hit: number | null; read: number; write: number; fresh: number }
const HIT_FLOOR_STEP = 0.05

/** Cache hit rate per period on a zoomed scale, against the whole range as a dashed line, so dips stand out. */
export function CacheTrend({ d }: { d: Dashboard }) {
  const lib = useChartLib()
  const tok = d.series.tokens
  const rows: CacheRow[] = d.x.map((t, i) => ({ t, hit: d.series.cache_hit[i], read: tok.cache_read[i], write: tok.cache_write[i], fresh: tok.input[i] }))
  const hits = rows.map(r => r.hit).filter((v): v is number => v != null)
  const lo = hits.length ? Math.max(0, Math.floor((Math.min(...hits) - 0.01) / HIT_FLOOR_STEP) * HIT_FLOOR_STEP) : 0
  const overall = d.kpis.cache_hit
  const pct = (v: number) => fmt.pct(v, v >= 0.995 || lo >= 0.9 ? 1 : 0)
  const table = {
    rowKey: (r: Record<string, unknown>) => String(r.t),
    rows: [...rows].reverse() as unknown as Record<string, unknown>[],
    columns: [
      { key: "t", label: "Time", render: (r: Record<string, unknown>) => bucketLabel(Number(r.t), d) },
      { key: "hit", label: "Hit rate", num: true, render: (r: Record<string, unknown>) => fmt.pct(r.hit as number | null, 1) },
      { key: "read", label: "Cache read", num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.read)) },
      { key: "write", label: "Cache write", num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.write)) },
      { key: "fresh", label: "Uncached input", num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.fresh)) },
    ],
  }
  return (
    <ChartCard title="Cache hit rate" table={table}
      figure={fmt.pct(overall, 1)} description="Share of prompt tokens read from cache; dashed, the whole range">
      {!hits.length ? <Empty>No prompt tokens in this range yet</Empty> : lib !== "recharts" ? (
        <Plot lib={lib} spec={{
          x: rows.map(r => r.t), band: true, xFmt: t => tickLabel(t, d), title: t => bucketLabel(t, d),
          series: [{ key: "hit", label: "Hit rate", color: "var(--chart-1)", values: rows.map(r => r.hit), kind: "area", fill: 0.2 }],
          y: { min: lo, max: 1, fmt: v => pct(v) }, fmt: v => fmt.pct(v, 1),
          refs: overall != null ? [{ y: overall, label: `Range ${fmt.pct(overall, 1)}`, dash: true }] : [],
        }} />
      ) : (
        <FillChart config={{ hit: { label: "Hit rate", color: "var(--chart-1)" } }}>
          <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="cache-wash" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.24} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} tick={axisTick} tickFormatter={x => tickLabel(Number(x), d)} />
            <YAxis width={48} tickLine={false} axisLine={false} tick={axisTick} domain={[lo, 1]} tickCount={5} tickFormatter={v => pct(Number(v))} />
            {overall != null && (
              <ReferenceLine y={overall} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4"
                label={{ value: `Range ${fmt.pct(overall, 1)}`, position: "insideBottomLeft", fill: "var(--muted-foreground)", fontSize: 11 }} />
            )}
            <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--border)" }} content={p => {
              const r = p.payload?.[0]?.payload as CacheRow | undefined
              if (!p.active || !r || r.hit == null) return null
              return (
                <div className="numeric min-w-44 rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
                  <div className="mb-1.5 font-medium text-muted-foreground">{bucketLabel(r.t, d)}</div>
                  <div className="mb-1"><b className="font-semibold">{fmt.pct(r.hit, 1)}</b> <span className="text-muted-foreground">hit rate</span></div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 text-muted-foreground">
                    <span>Cache read</span><span className="text-right text-foreground">{fmt.compact(r.read)}</span>
                    <span>Cache write</span><span className="text-right text-foreground">{fmt.compact(r.write)}</span>
                    <span>Uncached</span><span className="text-right text-foreground">{fmt.compact(r.fresh)}</span>
                  </div>
                </div>
              )
            }} />
            <Area dataKey="hit" type="monotone" stroke="var(--chart-1)" strokeWidth={2} fill="url(#cache-wash)" connectNulls isAnimationActive={false}
              dot={false} activeDot={{ r: 4, fill: "var(--chart-1)", strokeWidth: 2, stroke: "var(--card)" }} />
          </AreaChart>
        </FillChart>
      )}
    </ChartCard>
  )
}

