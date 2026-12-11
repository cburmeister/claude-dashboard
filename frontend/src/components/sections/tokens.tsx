import { useState } from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts"
import { cn } from "@/lib/utils"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ChartCard, DataTable, Empty, Legend, TableToggle, TimeBars, axisTick, seriesTable, useHidden, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { bucketLabel, fmt, tickLabel } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const MODEL_SLOT: Record<string, number> = { "Opus 5.5": 1, "Fable 5.2": 2, "Fable 5.1": 3, "Haiku 5.5": 4, "Sonnet 5.5": 5, "Opus 5": 6 }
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

/**
 * Spend by model. The header lists each model's total; selecting one puts that model on the
 * baseline in its color and folds the others into one gray stack above it.
 */
function SpendByModel({ d }: { d: Dashboard }) {
  const [metric, setMetric] = useState<Metric>("cost")
  const [focus, setFocus] = useState<string | null>(null)
  const [asTable, setAsTable] = useState(false)
  const { hidden, toggle } = useHidden()
  const all = modelSeries(metric === "cost" ? d.series.cost_by_model : d.series.output_by_model, d.series.models)
  const focused = all.find(s => s.key === focus)
  const series: SeriesDef[] = focused
    ? [focused, { key: "rest", label: "Other models", color: "var(--chart-other)", values: d.x.map((_, i) => all.reduce((s, x) => s + (x.key === focused.key ? 0 : x.values[i] ?? 0), 0)) }]
    : all
  const m = METRICS[metric]
  const totalOf = (label: string) => d.breakdowns.models
    .filter(r => (label === "Other" ? !MODEL_SLOT[r.model] : r.model === label))
    .reduce((s, r) => s + (metric === "cost" ? r.cost : r.output), 0)
  const grand = d.breakdowns.models.reduce((s, r) => s + (metric === "cost" ? r.cost : r.output), 0)
  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0 lg:col-span-2">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 border-b py-4">
        <div className="grid gap-1">
          <CardTitle className="text-[15px]">Spend by model</CardTitle>
          <CardDescription className="text-[13px]">
            {metric === "cost" ? "What these tokens would cost at API list prices." : "Output tokens, thinking included."} Select a model to set it against the rest.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <ToggleGroup variant="outline" size="sm" spacing={0} value={[metric]} onValueChange={v => v[0] && setMetric(v[0] as Metric)} aria-label="Measure">
            <ToggleGroupItem value="cost" className="px-3 text-xs">Cost</ToggleGroupItem>
            <ToggleGroupItem value="output" className="px-3 text-xs">Output</ToggleGroupItem>
          </ToggleGroup>
          <TableToggle on={asTable} onChange={setAsTable} />
        </div>
      </CardHeader>
      <div className="scroll-fade-x flex overflow-x-auto border-b" role="group" aria-label="Focus a model">
        {[{ key: null, label: "All models", color: null, total: grand }, ...all.map(s => ({ key: s.key, label: s.label, color: s.color, total: totalOf(s.label) }))].map(t => {
          const active = focus === t.key
          return (
            <button key={t.key ?? "all"} type="button" aria-pressed={active} onClick={() => setFocus(t.key)}
              className={cn("relative flex min-w-32 flex-col gap-0.5 border-r px-4 py-3 text-left transition-colors last:border-r-0 hover:bg-accent/60",
                active && "bg-muted/70")}>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {t.color && <i className="size-2.5 rounded-[3px]" style={{ background: t.color }} />}
                {t.label}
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
            <Legend items={series} hidden={focused ? undefined : hidden} onToggle={focused ? undefined : toggle} />
            <TimeBars d={d} series={series} fmt={m.fmt} height={240} hidden={focused ? undefined : hidden} />
          </>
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
          <LineChart data={rows} syncId="time" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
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
            <Line dataKey="hit" type="linear" stroke="var(--chart-1)" strokeWidth={2} connectNulls isAnimationActive={false}
              dot={{ r: 2.5, fill: "var(--chart-1)", strokeWidth: 0 }} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />
          </LineChart>
        </ChartContainer>
      )}
    </ChartCard>
  )
}

export function Tokens({ d }: { d: Dashboard }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <SpendByModel d={d} />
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
      <div className="lg:col-span-3">
        <CacheTrend d={d} />
      </div>
    </div>
  )
}
