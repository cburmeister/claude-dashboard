import { useState } from "react"
import { Area, AreaChart, CartesianGrid, LabelList, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts"
import { cn } from "@/lib/utils"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ChartCard, DataTable, Empty, Legend, TableToggle, axisTick, seriesTable, useHidden, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { ChartOptions, CompareKey, TimeChart, useChartOptions } from "@/components/charts/time-chart"
import { bucketLabel, dayLabel, fmt, tickLabel } from "@/lib/format"
import type { Dashboard } from "@/lib/types"
import { DeltaBadge } from "@/components/charts/stat"
import { segmented } from "@/components/controls"

const MODEL_SLOT: Record<string, number> = { "Opus 5.5": 1, "Fable 5.2": 2, "Fable 5.1": 3, "Haiku 5.5": 5, "Sonnet 5.5": 6, "Opus 5": 7 }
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
 * Spend over time, grouped by model, seat, or project. The header lists each group's total;
 * selecting one puts it on the baseline in its color with the others folded into one gray stack.
 */
function Spend({ d }: { d: Dashboard }) {
  const [metric, setMetric] = useState<Metric>("cost")
  const [group, setGroup] = useState<Group>("model")
  const [focus, setFocus] = useState<string | null>(null)
  const [asTable, setAsTable] = useState(false)
  const [opts, setOpts] = useChartOptions("spend", { view: "bars", compare: false })
  const { hidden, toggle } = useHidden()
  const all = groupSeries(d, group, metric)
  const focused = all.find(s => s.key === focus)
  const series: SeriesDef[] = focused
    ? [focused, { key: "rest", label: `Other ${GROUPS.find(g => g.value === group)?.plural}`, color: "var(--chart-other)",
        values: d.x.map((_, i) => all.reduce((s, x) => s + (x.key === focused.key ? 0 : x.values[i] ?? 0), 0)) }]
    : all
  const m = METRICS[metric]
  const sum = (a: (number | null)[]) => a.reduce<number>((t, v) => t + (v ?? 0), 0)
  const grand = all.reduce((t, x) => t + sum(x.values), 0)
  const compare = metric === "cost" ? d.previous_series?.cost : d.previous_series?.output
  const comparing = opts.compare && opts.view !== "share" && !!compare
  const groupName = GROUPS.find(g => g.value === group)?.plural ?? ""
  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 border-b py-4">
        <div className="grid gap-1">
          <CardTitle className="text-[13px] font-semibold">{metric === "cost" ? "Spend" : "Output tokens"} by {GROUPS.find(g => g.value === group)?.label.toLowerCase()}</CardTitle>
          <CardDescription className="text-xs">
            {metric === "cost" ? "What these tokens would cost at API list prices." : "Output tokens, thinking included."} Select a total to set it against the rest.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ToggleGroup size="sm" spacing={0.5} value={[group]} onValueChange={v => { if (v[0]) { setGroup(v[0] as Group); setFocus(null) } }}
            aria-label="Group by" className={segmented.group}>
            {GROUPS.map(g => <ToggleGroupItem key={g.value} value={g.value} className={segmented.item}>{g.label}</ToggleGroupItem>)}
          </ToggleGroup>
          <ToggleGroup size="sm" spacing={0.5} value={[metric]} onValueChange={v => v[0] && setMetric(v[0] as Metric)} aria-label="Measure" className={segmented.group}>
            <ToggleGroupItem value="cost" className={segmented.item}>Cost</ToggleGroupItem>
            <ToggleGroupItem value="output" className={segmented.item}>Output</ToggleGroupItem>
          </ToggleGroup>
          {!asTable && <ChartOptions opts={opts} set={setOpts} compare={!!compare} />}
          <TableToggle on={asTable} onChange={setAsTable} />
        </div>
      </CardHeader>
      <div className="scroll-fade-x flex overflow-x-auto border-b" role="group" aria-label={`Focus one of the ${groupName}`}>
        {[{ key: null, label: `All ${groupName}`, color: null, total: grand }, ...all.map(s => ({ key: s.key, label: s.label, color: s.color, total: sum(s.values) }))].map(t => {
          const active = focus === t.key
          return (
            <button key={t.key ?? "all"} type="button" aria-pressed={active} onClick={() => setFocus(t.key)} title={t.label}
              className={cn("relative flex max-w-56 min-w-32 shrink-0 cursor-pointer flex-col gap-0.5 border-r px-4 py-3 text-left transition-colors last:border-r-0 hover:bg-control-hover",
                active && "bg-muted/70")}>
              <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                {t.color && <i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: t.color }} />}
                <span className="truncate">{t.label}</span>
              </span>
              <span className="text-xl leading-tight font-semibold tracking-tight">{m.total(t.total)}</span>
              {active && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" aria-hidden />}
            </button>
          )
        })}
      </div>
      <CardContent className="py-4">
        {asTable ? (() => {
          const t = seriesTable(d, all, m.fmt)
          return <DataTable columns={t.columns} rows={t.rows} rowKey={t.rowKey} maxHeight={360} />
        })() : (
          <>
            <Legend items={series} hidden={focused ? undefined : hidden} onToggle={focused ? undefined : toggle} extra={comparing ? <CompareKey /> : null} />
            <TimeChart d={d} series={series} fmt={m.fmt} view={opts.view} height={260} hidden={focused ? undefined : hidden}
              compare={comparing ? compare : null} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

type PaceRow = { t: number; cur: number | null; prev: number | null }

/**
 * Spend so far this range against the same point in the range before, as running totals:
 * the gap between the lines is how much faster or slower this period is going.
 */
function SpendPace({ d }: { d: Dashboard }) {
  const [asTable, setAsTable] = useState(false)
  const perBucket = d.x.map((_, i) => Object.values(d.series.cost_by_model).reduce((s, v) => s + (v[i] ?? 0), 0))
  const prevBucket = d.previous_series?.cost ?? []
  const running = (a: number[]) => a.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + (v ?? 0)], [])
  const curRun = running(perBucket)
  const prevRun = running(d.x.map((_, i) => prevBucket[i] ?? 0))
  const nowIdx = d.x.findLastIndex(t => t <= d.now)
  const rows: PaceRow[] = d.x.map((t, i) => ({ t, cur: i <= nowIdx ? curRun[i] : null, prev: prevBucket.length ? prevRun[i] : null }))
  const curTotal = rows[nowIdx]?.cur ?? 0
  const prevAtSamePoint = rows[nowIdx]?.prev ?? null
  const prevTotal = prevBucket.length ? (prevRun.at(-1) ?? null) : null
  const ch = prevAtSamePoint ? (curTotal - prevAtSamePoint) / prevAtSamePoint : null
  const usd: Fmt = (v, full) => (full ? fmt.usd2(v) : fmt.usd(v))
  const table = {
    rowKey: (r: Record<string, unknown>) => String(r.t),
    rows: [...rows].reverse() as unknown as Record<string, unknown>[],
    columns: [
      { key: "t", label: "Period", render: (r: Record<string, unknown>) => bucketLabel(Number(r.t), d) },
      { key: "cur", label: "This range so far", num: true, render: (r: Record<string, unknown>) => (r.cur == null ? "–" : fmt.usd2(Number(r.cur))) },
      { key: "prev", label: "Range before", num: true, render: (r: Record<string, unknown>) => (r.prev == null ? "–" : fmt.usd2(Number(r.prev))) },
    ],
  }
  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0 lg:col-span-2">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 py-4">
        <div className="grid gap-1">
          <CardTitle className="text-[13px] font-semibold">Spend pace</CardTitle>
          <CardDescription className="text-xs">Running API-equivalent cost by day, against the same days one range earlier.</CardDescription>
        </div>
        <TableToggle on={asTable} onChange={setAsTable} />
      </CardHeader>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-2 px-4 pb-2">
        <div className="grid gap-0.5">
          <span className="flex items-center gap-2 text-xs text-muted-foreground"><i className="h-[3px] w-3.5 rounded-full bg-chart-1" />Since {d.x.length ? dayLabel(d.x[0]) : "the start"}</span>
          <span className="flex items-baseline gap-2">
            <span className="text-[1.75rem] leading-tight font-semibold tracking-tight">{fmt.usd(curTotal)}</span>
            {ch != null && <span className="text-xs"><DeltaBadge delta={{ dir: ch >= 0 ? "up" : "down", text: `${Math.abs(ch * 100).toFixed(0)}%`,
              title: `At the same point last range: ${fmt.usd(prevAtSamePoint)}` }} /></span>}
          </span>
        </div>
        {prevTotal != null && (
          <div className="grid gap-0.5">
            <span className="flex items-center gap-2 text-xs text-muted-foreground"><i className="h-0 w-3.5 border-t-2 border-dashed border-muted-foreground" />The same span before it, in full</span>
            <span className="text-xl leading-tight font-semibold tracking-tight text-muted-foreground">{fmt.usd(prevTotal)}</span>
          </div>
        )}
      </div>
      <CardContent className="pb-4">
        {asTable ? <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} maxHeight={320} /> : !d.x.length ? <Empty>No data in this range yet</Empty> : (
          <ChartContainer config={{ cur: { label: "This range", color: "var(--chart-1)" }, prev: { label: "Range before", color: "var(--muted-foreground)" } }}
            className="aspect-auto h-[230px] w-full">
            <AreaChart data={rows} syncId="time" margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="pace-wash" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} tick={axisTick} tickFormatter={x => tickLabel(Number(x), d)} />
              <YAxis width={52} tickLine={false} axisLine={false} tick={axisTick} tickFormatter={v => usd(Number(v))} />
              <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--border)" }} content={p => {
                const r = p.payload?.[0]?.payload as PaceRow | undefined
                if (!p.active || !r) return null
                return (
                  <div className="numeric min-w-48 rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
                    <div className="mb-1.5 font-medium text-muted-foreground">{bucketLabel(r.t, d)}</div>
                    <div className="grid grid-cols-[12px_auto_1fr] items-center gap-x-2 leading-6">
                      <i className="h-[3px] w-3 rounded-full bg-chart-1" /><b className="font-semibold">{r.cur == null ? "–" : fmt.usd2(r.cur)}</b><span className="text-muted-foreground">this range</span>
                      <i className="h-0 w-3 border-t-2 border-dashed border-muted-foreground" /><b className="font-semibold">{r.prev == null ? "–" : fmt.usd2(r.prev)}</b><span className="text-muted-foreground">range before</span>
                    </div>
                  </div>
                )
              }} />
              <Line dataKey="prev" type="monotone" stroke="var(--muted-foreground)" strokeWidth={1.75} strokeDasharray="5 4" dot={false} isAnimationActive={false}
                activeDot={{ r: 3.5, fill: "var(--muted-foreground)", strokeWidth: 2, stroke: "var(--card)" }} />
              <Area dataKey="cur" type="monotone" stroke="var(--chart-1)" strokeWidth={2.25} fill="url(#pace-wash)" connectNulls={false} isAnimationActive={false}
                dot={false} activeDot={{ r: 4, fill: "var(--chart-1)", strokeWidth: 2, stroke: "var(--card)" }}>
                <LabelList dataKey="cur" content={p => {
                  if (p.index !== nowIdx || p.value == null) return null
                  return <circle cx={Number(p.x)} cy={Number(p.y)} r={4.5} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />
                }} />
              </Area>
            </AreaChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  )
}

type CacheRow = { t: number; hit: number | null; read: number; write: number; fresh: number }
const HIT_FLOOR_STEP = 0.05

/** Cache hit rate per period on a zoomed scale, against the whole range as a dashed line, so dips stand out. */
function CacheTrend({ d }: { d: Dashboard }) {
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
      description={<>The share of prompt tokens read from cache, per period. The dashed line is the whole range, <b className="font-semibold text-foreground">{fmt.pct(overall, 1)}</b>.</>}>
      {!hits.length ? <Empty>No prompt tokens in this range yet</Empty> : (
        <ChartContainer config={{ hit: { label: "Hit rate", color: "var(--chart-1)" } }} className="aspect-auto h-[220px] w-full">
          <AreaChart data={rows} syncId="time" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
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
        </ChartContainer>
      )}
    </ChartCard>
  )
}

export function Tokens({ d }: { d: Dashboard }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <SpendPace d={d} />
      <ChartCard title="Models" description="Select a column to sort.">
        <DataTable rows={d.breakdowns.models} rowKey={r => r.model} sortKey="cost" maxHeight={null}
          columns={[
            { key: "model", label: "Model", sortValue: r => r.model, render: r => (
              <span className="inline-flex items-center gap-2"><i className="size-2 rounded-[2px]" style={{ background: modelColor(r.model) }} />{r.model}</span>) },
            { key: "cost", label: "Cost", num: true, sortValue: r => r.cost, render: r => fmt.usd(r.cost) },
            { key: "output", label: "Output", num: true, sortValue: r => r.output, render: r => fmt.compact(r.output) },
            { key: "cache_read", label: "Cache read", num: true, sortValue: r => r.cache_read, render: r => fmt.compact(r.cache_read) },
            { key: "messages", label: "Calls", num: true, sortValue: r => r.messages, render: r => fmt.int(r.messages) },
          ]} />
      </ChartCard>
      <div className="min-w-0 lg:col-span-3"><Spend d={d} /></div>
      <div className="min-w-0 lg:col-span-3"><CacheTrend d={d} /></div>
    </div>
  )
}
