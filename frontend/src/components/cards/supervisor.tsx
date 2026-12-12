import { Bar, BarChart, Cell, Tooltip, XAxis, YAxis } from "recharts"
import { ChartCard, Empty, FillChart, axisTick, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { TimeCard } from "@/components/charts/time-chart"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const OVERLOAD = 0.7
const secs: Fmt = v => fmt.secs(v)

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="grid min-w-0 content-start gap-0.5">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className="numeric text-xl leading-tight font-bold tracking-tight">{value}</span>
      <span className="text-xs text-muted-foreground">{note}</span>
    </div>
  )
}

/**
 * How well your replies keep agents busy (Olsen and Wood, fan-out). Fan-out = (run + reply) ÷ reply:
 * it rises only when agents run longer per prompt or each reply costs you less.
 */
export function SupervisorCard({ d }: { d: Dashboard }) {
  const s = d.supervisor
  if (!s || s.nt == null || s.it == null) {
    return <ChartCard title="Supervisor"><Empty>Not enough prompts and replies in this range</Empty></ChartCard>
  }
  const waiting = s.waiting_share ?? 0
  return (
    <ChartCard title="Supervisor" figure={s.fanout != null ? `fan-out ${s.fanout.toFixed(1)}` : undefined}
      description={`How many agents your replies keep busy: (run + reply) ÷ reply. ${fmt.int(s.pairs)} prompts in interactive sessions`}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Stat label="Agent run per prompt" value={fmt.secs(s.nt)} note="median, prompt to its last response" />
        <Stat label="Your reply when present" value={fmt.secs(s.it)} note="median of replies under 3 min" />
        <Stat label="Replies after 3+ min" value={fmt.pct(s.away_share)} note="you were away" />
        <Stat label="Long runs" value={fmt.pct(s.long_runs)} note={`of runs (5 min+) do ${fmt.pct(s.long_work)} of the work`} />
      </div>
      <div className="mt-auto grid gap-1.5 pt-4">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground">Agent time, waits capped at 1 h</span>
          <span className="numeric"><b className="font-semibold">{fmt.pct(waiting)}</b> <span className="text-muted-foreground">waiting on you</span></span>
        </div>
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`Agents spent ${fmt.pct(1 - waiting)} of their time working and ${fmt.pct(waiting)} waiting on you`}>
          <div className="bg-chart-2" style={{ width: `${(1 - waiting) * 100}%` }} title={`Working ${fmt.pct(1 - waiting)}`} />
          <div className="bg-chart-1" style={{ width: `${waiting * 100}%` }} title={`Waiting on you ${fmt.pct(waiting)}`} />
        </div>
        <div className="flex gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-[2px] bg-chart-2" />Working</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-[2px] bg-chart-1" />Waiting on you</span>
        </div>
      </div>
    </ChartCard>
  )
}

/** Weekday working hours by the share of the hour you spent answering agents, against the 70% overload line. */
export function BusyCard({ d }: { d: Dashboard }) {
  const b = d.supervisor?.busy
  if (!b?.hours) return <ChartCard title="How busy you were"><Empty>No replies in weekday working hours in this range</Empty></ChartCard>
  const over = b.bins.slice(OVERLOAD * 10).reduce((t, n) => t + n, 0)
  const rows = b.bins.map((n, i) => ({ bin: `${i * 10}%`, n, over: i / 10 >= OVERLOAD }))
  return (
    <ChartCard title="How busy you were" figure={`median ${fmt.pct(b.median)} · p90 ${fmt.pct(b.p90)}`}
      description={`${fmt.int(b.hours)} work hours by time spent answering · ${over ? `${over} over 70%` : "none over 70%"}`}>
      <FillChart config={{ n: { label: "Hours", color: "var(--chart-1)" } }}>
        <BarChart data={rows} margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="14%">
          <XAxis dataKey="bin" tickLine={false} axisLine={false} tickMargin={6} tick={axisTick} interval={1} />
          <YAxis width={32} tickLine={false} axisLine={false} tick={axisTick} allowDecimals={false} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "var(--accent)", radius: 3 }} content={p => {
            const r = p.payload?.[0]?.payload as (typeof rows)[number] | undefined
            if (!p.active || !r) return null
            const i = rows.indexOf(r)
            return (
              <div className="numeric rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
                <b className="font-semibold">{fmt.int(r.n)} {r.n === 1 ? "hour" : "hours"}</b>
                <span className="text-muted-foreground"> {i * 10}–{i * 10 + 10}% busy{r.over ? ", past the 70% line" : ""}</span>
              </div>
            )
          }} />
          <Bar dataKey="n" radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {rows.map(r => <Cell key={r.bin} fill={r.over ? "var(--critical)" : "var(--chart-1)"} />)}
          </Bar>
        </BarChart>
      </FillChart>
    </ChartCard>
  )
}

/** The two medians fan-out is made of, per time bucket. */
export function RunReplyCard({ d }: { d: Dashboard }) {
  const s = d.supervisor
  if (!s?.series) return null
  const series: SeriesDef[] = [
    { key: "nt", label: "Agent run per prompt", color: "var(--chart-2)", values: s.series.nt },
    { key: "it", label: "Your reply when present", color: "var(--chart-1)", values: s.series.it },
  ]
  return (
    <TimeCard id="run-reply" title="Agent run and your reply" figure={s.nt != null && s.it != null ? `${fmt.secs(s.nt)} · ${fmt.secs(s.it)}` : undefined}
      description="Medians per period. Fan-out rises when runs get longer or replies cost less"
      d={d} series={series} fmt={secs} views={["lines", "bars"]} defaults={{ view: "lines", compare: false }} />
  )
}
