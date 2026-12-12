import { useState } from "react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartCard, DataTable, Legend, TableToggle, seriesTable, useHidden, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { ChartOptions, CompareKey, TimeChart, useChartOptions } from "@/components/charts/time-chart"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const sum = (a: (number | null)[]) => a.reduce<number>((s, v) => s + (v ?? 0), 0)
const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))

type Measure = "sessions" | "prompts" | "busy"

/** One chart for the three activity measures; the header shows each total and picks the one drawn. */
function ActivityChart({ d }: { d: Dashboard }) {
  const [measure, setMeasure] = useState<Measure>("prompts")
  const [asTable, setAsTable] = useState(false)
  const [opts, setOpts] = useChartOptions("activity", { view: "bars", compare: false })
  const { hidden, toggle } = useHidden()
  const s = d.series
  const prev = d.previous_series
  const tabs: { key: Measure; label: string; total: string; series: SeriesDef[]; fmt: Fmt; note: string; compare?: number[] }[] = [
    { key: "sessions", label: "Active sessions", total: fmt.int(d.kpis.sessions), fmt: intFmt, note: "Sessions with a main-thread response.", compare: prev?.sessions,
      series: [{ key: "sessions", label: "Sessions", color: "var(--chart-1)", values: s.sessions }] },
    { key: "prompts", label: "Prompts", total: fmt.int(d.kpis.prompts), fmt: intFmt, note: "Typed prompts and slash commands, from prompt history.", compare: prev?.prompts,
      series: [{ key: "prompts", label: "Prompts", color: "var(--chart-1)", values: s.prompts }, { key: "commands", label: "Slash commands", color: "var(--chart-2)", values: s.commands }] },
    { key: "busy", label: "Agent working time", total: fmt.hours(d.kpis.busy_hours), fmt: v => fmt.hours(v), note: "Hours the agent spent on turns.", compare: prev?.busy_hours,
      series: [{ key: "busy", label: "Hours", color: "var(--chart-1)", values: s.busy_hours }] },
  ]
  const tab = tabs.find(t => t.key === measure) ?? tabs[0]
  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0">
      <div className="grid grid-cols-3 border-b" role="group" aria-label="Measure">
        {tabs.map(t => (
          <button key={t.key} type="button" aria-pressed={t.key === measure} onClick={() => setMeasure(t.key)}
            className={cn("relative flex flex-col gap-0.5 border-r px-4 py-3 text-left transition-colors last:border-r-0 hover:bg-accent/60", t.key === measure && "bg-muted/70")}>
            <span className="text-xs text-muted-foreground">{t.label}</span>
            <span className="text-xl leading-tight font-semibold tracking-tight">{t.total}</span>
            {t.key === measure && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" aria-hidden />}
          </button>
        ))}
      </div>
      <CardContent className="grid gap-1 py-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">{tab.note}</p>
          <div className="flex items-center gap-1.5">
            {!asTable && <ChartOptions opts={opts} set={setOpts} />}
            <TableToggle on={asTable} onChange={setAsTable} />
          </div>
        </div>
        {asTable ? (() => {
          const t = seriesTable(d, tab.series, tab.fmt)
          return <DataTable columns={t.columns} rows={t.rows} rowKey={t.rowKey} maxHeight={360} />
        })() : (
          <>
            <Legend items={tab.series} hidden={hidden} onToggle={toggle}
              extra={opts.compare && opts.view !== "share" && tab.compare ? <CompareKey /> : null} />
            <TimeChart d={d} series={tab.series} fmt={tab.fmt} view={opts.view} hidden={hidden} height={220}
              compare={opts.compare && opts.view !== "share" ? tab.compare : null} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const STEPS = 7
const two = (n: number) => String(n).padStart(2, "0")

/** Weekday by hour, with each row's and column's total in the margins, and a readout for the cell under the pointer. */
function PromptClock({ m }: { m: number[][] }) {
  const [hover, setHover] = useState<{ di: number; hr: number } | null>(null)
  const max = Math.max(1, ...m.flat())
  const rowTotals = m.map(r => sum(r))
  const colTotals = Array.from({ length: 24 }, (_, hr) => sum(m.map(r => r[hr])))
  const rowMax = Math.max(1, ...rowTotals)
  const colMax = Math.max(1, ...colTotals)
  const step = (v: number) => (v ? Math.min(STEPS, 1 + Math.floor((v / max) * (STEPS - 0.001))) : 0)
  let peak = { v: 0, di: 0, hr: 0 }
  m.forEach((r, di) => r.forEach((v, hr) => { if (v > peak.v) peak = { v, di, hr } }))
  const readout = hover
    ? `${DAYS[hover.di]} ${two(hover.hr)}:00–${two(hover.hr + 1)}:00 · ${fmt.int(m[hover.di][hover.hr])} prompts`
    : peak.v ? `Busiest hour: ${DAYS[peak.di]} ${two(peak.hr)}:00, ${fmt.int(peak.v)} prompts` : "No prompts in this range"
  return (
    <ChartCard title="When you prompt" description="Prompts by weekday and hour, local time. Margins are totals.">
      <div className="grid grid-cols-[32px_repeat(24,minmax(0,1fr))_minmax(48px,10%)] gap-[3px] text-[11px] text-muted-foreground numeric"
        role="img" aria-label={readout} onPointerLeave={() => setHover(null)}>
        <span />
        {colTotals.map((v, hr) => (
          <span key={hr} className="flex h-8 items-end justify-center" title={`${two(hr)}:00, ${fmt.int(v)} prompts`}>
            <b className="w-full max-w-3 rounded-t-[3px] bg-chart-1" style={{ height: `${(100 * v) / colMax}%` }} />
          </span>
        ))}
        <span />
        {m.map((row, di) => (
          <div key={DAYS[di]} className="contents">
            <span className="self-center">{DAYS[di]}</span>
            {row.map((v, hr) => (
              <span key={hr} onPointerEnter={() => setHover({ di, hr })}
                className={cn("aspect-[1.6] min-h-2 rounded-[3px] transition-[outline-color]", hover?.di === di && hover.hr === hr && "outline-2 -outline-offset-1 outline-foreground")}
                style={{ background: step(v) ? `var(--seq-${step(v)})` : "var(--track)" }} />
            ))}
            <span className="ml-1 flex items-center gap-1.5 self-center">
              <b className="h-2 rounded-r-[3px] bg-chart-1" style={{ width: `${(70 * rowTotals[di]) / rowMax}%` }} />
              <span className="text-[11px]">{fmt.compact(rowTotals[di])}</span>
            </span>
          </div>
        ))}
        <span />
        {Array.from({ length: 24 }, (_, hr) => <span key={hr} className="text-center">{hr % 6 === 0 ? two(hr) : ""}</span>)}
        <span />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="numeric font-medium text-foreground" aria-live="polite">{readout}</span>
        <span className="flex items-center gap-1" aria-hidden>
          Fewer
          {Array.from({ length: STEPS }, (_, i) => <i key={i} className="h-2 w-3.5 rounded-[2px]" style={{ background: `var(--seq-${i + 1})` }} />)}
          More
        </span>
      </div>
    </ChartCard>
  )
}

export function Activity({ d }: { d: Dashboard }) {
  const copy = (id: string) => {
    const cmd = `claude --resume ${id}`
    if (!navigator.clipboard) return toast(cmd)
    navigator.clipboard.writeText(cmd).then(() => toast.success("Copied", { description: cmd }), () => toast.error("Could not copy", { description: `Run: ${cmd}` }))
  }
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2"><ActivityChart d={d} /></div>
      <ChartCard title="Projects" description="Top 8 by working folder. Select a column to sort.">
        <DataTable rows={d.breakdowns.projects.slice(0, 8)} rowKey={r => r.project} sortKey="cost" maxHeight={null}
          columns={[
            { key: "project", label: "Project", className: "max-w-44 truncate", sortValue: r => r.project, render: r => <span title={r.project}>{r.project}</span> },
            { key: "cost", label: "Cost", num: true, sortValue: r => r.cost, render: r => fmt.usd(r.cost) },
            { key: "sessions", label: "Sessions", num: true, sortValue: r => r.sessions, render: r => fmt.int(r.sessions) },
            { key: "busy", label: "Agent time", num: true, sortValue: r => r.busy_hours, render: r => fmt.hours(r.busy_hours) },
            { key: "output", label: "Output", num: true, sortValue: r => r.output, render: r => fmt.compact(r.output) },
          ]} />
      </ChartCard>
      <div className="min-w-0 lg:col-span-3"><PromptClock m={d.breakdowns.heatmap} /></div>
      <Card className="min-w-0 gap-3 lg:col-span-3">
        <CardHeader>
          <CardTitle className="text-[13px] font-semibold">Sessions</CardTitle>
          <CardDescription className="text-xs">Most recent first. Select a session to copy its resume command.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable rows={d.tables.sessions} rowKey={r => r.session_id} sortKey="last" onRow={r => copy(r.session_id)}
            columns={[
              { key: "title", label: "Session", className: "max-w-90 truncate", sortValue: r => r.title ?? "", render: r => (
                <button type="button" className="max-w-full truncate text-left font-medium" title={`Copy claude --resume ${r.session_id}`}>
                  {r.title || r.session_id.slice(0, 8)}
                </button>) },
              { key: "project", label: "Project", sortValue: r => r.project, render: r => r.project },
              { key: "account", label: "Seat", sortValue: r => r.account, render: r => (r.account ? String(r.account) : "?") },
              { key: "started", label: "Started", sortValue: r => r.started, render: r => fmt.when(r.started) },
              { key: "last", label: "Last active", sortValue: r => r.last, render: r => fmt.ago(r.last) },
              { key: "busy", label: "Agent time", num: true, sortValue: r => r.busy, render: r => fmt.dur(r.busy) },
              { key: "cost", label: "Cost", num: true, sortValue: r => r.cost, render: r => fmt.usd(r.cost) },
              { key: "output", label: "Output", num: true, sortValue: r => r.output, render: r => fmt.compact(r.output) },
              { key: "tools", label: "Tools", num: true, sortValue: r => r.tools, render: r => fmt.int(r.tools) },
              { key: "context", label: "Peak context", num: true, sortValue: r => r.context, render: r => fmt.compact(r.context) },
              { key: "compactions", label: "Compactions", num: true, sortValue: r => r.compactions, render: r => fmt.int(r.compactions) },
              { key: "models", label: "Models", render: r => r.models.join(" + ") },
            ]} />
        </CardContent>
      </Card>
    </div>
  )
}

