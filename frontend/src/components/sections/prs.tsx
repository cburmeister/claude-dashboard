import { Area, AreaChart, CartesianGrid, LabelList, ReferenceLine, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts"
import { ChartContainer } from "@/components/ui/chart"
import { Badge } from "@/components/ui/badge"
import { ChartCard, DataTable, Empty, Legend, RankList, axisTick, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { TimeCard } from "@/components/charts/time-chart"
import { dayLabel, fmt } from "@/lib/format"
import type { Dashboard, MergedPr, OpenPr } from "@/lib/types"

const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))
const HOUR_TICKS: [number, string][] = [[1 / 60, "1m"], [0.25, "15m"], [1, "1h"], [4, "4h"], [24, "1d"], [168, "7d"], [720, "30d"], [8760, "1y"]]
const SAYS = { key: "claude", label: "Says Claude Code", color: "var(--chart-1)" }
const OTHER = { key: "other", label: "Other", color: "var(--chart-other)" }
const prName = (r: { repo: string; number: number; title: string }) => `${r.repo.split("/").pop()}#${r.number} ${r.title}`
const safeUrl = (u: string) => (/^https:\/\/[^\s"'<>]+$/.test(u) ? u : undefined)

function PrLink({ r }: { r: OpenPr | MergedPr }) {
  const href = safeUrl(r.url)
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-link hover:underline" title={r.title}>{prName(r)}</a>
    : <span title={r.title}>{prName(r)}</span>
}

type Dot = { t: number; h: number; name: string }

/** One dot per merged PR on a log scale of hours, with the median as a dashed reference line. */
function TimeToMerge({ d }: { d: Dashboard }) {
  const pts = d.series.ttm_points
  const said: Dot[] = pts.filter(p => p[2]).map(p => ({ t: p[0], h: p[1], name: p[3] }))
  const other: Dot[] = pts.filter(p => !p[2]).map(p => ({ t: p[0], h: p[1], name: p[3] }))
  const hs = pts.map(p => p[1]).filter(h => h > 0)
  const lo = HOUR_TICKS.filter(([v]) => v <= Math.min(...hs)).at(-1)?.[0] ?? 1 / 60
  const hi = HOUR_TICKS.find(([v]) => v >= Math.max(...hs))?.[0] ?? 8760
  const ticks = HOUR_TICKS.filter(([v]) => v >= lo && v <= hi).map(([v]) => v)
  const median = d.kpis.ttm_median_h
  const table = {
    rowKey: (r: Record<string, unknown>) => String(r.name) + r.t,
    rows: [...said.map(p => ({ ...p, says: "yes" })), ...other.map(p => ({ ...p, says: "no" }))].sort((a, b) => b.t - a.t) as Record<string, unknown>[],
    columns: [
      { key: "name", label: "PR", render: (r: Record<string, unknown>) => String(r.name) },
      { key: "t", label: "Merged", render: (r: Record<string, unknown>) => fmt.when(Number(r.t)) },
      { key: "h", label: "Open to merge", num: true, render: (r: Record<string, unknown>) => fmt.hours(Number(r.h)) },
      { key: "says", label: "Claude Code", render: (r: Record<string, unknown>) => String(r.says) },
    ],
  }
  return (
    <ChartCard title="Time to merge" table={table}
      description={<>One dot per merged PR, hours from opened to merged on a log scale. Median <b className="font-semibold text-foreground">{fmt.hours(median)}</b>.</>}>
      {!pts.length ? <Empty>No merged PRs in this range</Empty> : (
        <>
          <Legend items={[SAYS, OTHER]} />
          <ChartContainer config={{ claude: SAYS, other: OTHER }} className="aspect-auto h-[240px] w-full">
            <ScatterChart margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={[d.start, d.now]} tickLine={false} axisLine={false} tickMargin={8} minTickGap={36}
                tick={axisTick} tickFormatter={t => dayLabel(Number(t))} />
              <YAxis dataKey="h" type="number" scale="log" domain={[lo, hi]} ticks={ticks} allowDataOverflow width={40} tickLine={false} axisLine={false}
                tick={axisTick} tickFormatter={v => HOUR_TICKS.find(([x]) => x === Number(v))?.[1] ?? fmt.hours(Number(v))} />
              <ZAxis range={[64, 64]} />
              {median != null && median > 0 && (
                <ReferenceLine y={median} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4"
                  label={{ value: `Median ${fmt.hours(median)}`, position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 11 }} />
              )}
              <Tooltip isAnimationActive={false} cursor={false} content={p => {
                const dot = p.payload?.[0]?.payload as Dot | undefined
                if (!p.active || !dot) return null
                return (
                  <div className="max-w-80 rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
                    <div className="mb-1 font-medium">{dot.name}</div>
                    <div className="numeric text-muted-foreground">Merged {fmt.when(dot.t)} · open {fmt.hours(dot.h)}</div>
                  </div>
                )
              }} />
              <Scatter name={OTHER.label} data={other} fill={OTHER.color} stroke="var(--card)" strokeWidth={2} isAnimationActive={false} />
              <Scatter name={SAYS.label} data={said} fill={SAYS.color} stroke="var(--card)" strokeWidth={2} isAnimationActive={false} />
            </ScatterChart>
          </ChartContainer>
        </>
      )}
    </ChartCard>
  )
}

/** The share of the org's merged PRs that say Claude Code, week by week, with the latest full week labelled. */
function Adoption({ d }: { d: Dashboard }) {
  const weeks = d.org.weeks
  if (!d.org.org) {
    return <ChartCard title="Claude Code share of org PRs"><Empty>Set github_org in the config to chart this.</Empty></ChartCard>
  }
  const rows = weeks.map(w => ({ t: w.week, share: w.merged ? w.merged_claude / w.merged : null, merged: w.merged, claude: w.merged_claude }))
  const lastFull = rows.length > 1 ? rows.length - 2 : rows.length - 1
  const table = {
    rowKey: (r: Record<string, unknown>) => String(r.t),
    rows: [...rows].reverse() as Record<string, unknown>[],
    columns: [
      { key: "t", label: "Week of", render: (r: Record<string, unknown>) => dayLabel(Number(r.t)) },
      { key: "claude", label: "Says Claude Code", num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.claude)) },
      { key: "merged", label: "Merged", num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.merged)) },
      { key: "share", label: "Share", num: true, render: (r: Record<string, unknown>) => fmt.pct(r.share as number | null) },
    ],
  }
  return (
    <ChartCard title="Claude Code share of org PRs" table={table}
      description={`${d.org.org}: merged PRs whose description says Generated with Claude Code, per week.`}>
      {!rows.length ? <Empty>No org data yet</Empty> : (
        <ChartContainer config={{ share: { label: "Share", color: "var(--chart-1)" } }} className="aspect-auto h-[220px] w-full">
          <AreaChart data={rows} margin={{ top: 22, right: 28, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="adoption-wash" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.2} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} minTickGap={36} tick={axisTick}
              tickFormatter={t => new Date(Number(t)).toLocaleDateString(undefined, { month: "short" })} />
            <YAxis width={40} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickLine={false} axisLine={false} tick={axisTick} tickFormatter={v => fmt.pct(Number(v))} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--border)" }} content={p => {
              const r = p.payload?.[0]?.payload as (typeof rows)[number] | undefined
              if (!p.active || !r) return null
              return (
                <div className="numeric rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg">
                  <div className="mb-1 font-medium text-muted-foreground">Week of {dayLabel(r.t)}</div>
                  <div><b className="font-semibold">{fmt.pct(r.share)}</b> · {fmt.int(r.claude)} of {fmt.int(r.merged)} PRs</div>
                </div>
              )
            }} />
            <Area dataKey="share" type="monotone" stroke="var(--chart-1)" strokeWidth={2} fill="url(#adoption-wash)" isAnimationActive={false}
              dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}>
              <LabelList dataKey="share" content={p => {
                if (p.index !== lastFull || p.value == null) return null
                const x = Number(p.x), y = Number(p.y)
                return (
                  <g>
                    <circle cx={x} cy={y} r={4} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />
                    <text x={x} y={y - 10} textAnchor="middle" className="fill-foreground text-xs font-semibold">{fmt.pct(Number(p.value))}</text>
                  </g>
                )
              }} />
            </Area>
          </AreaChart>
        </ChartContainer>
      )}
    </ChartCard>
  )
}

export function PullRequests({ d }: { d: Dashboard }) {
  const merged: SeriesDef[] = [
    { ...SAYS, values: d.series.prs_merged_claude },
    { ...OTHER, values: d.series.prs_merged_other },
  ]
  const reviews: SeriesDef[] = [{ key: "reviews", label: "Reviews", color: "var(--chart-1)", values: d.series.reviews_given }]
  return (
    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-6">
      <TimeCard id="prs-merged" className="xl:col-span-3" title="PRs merged" d={d} series={merged} fmt={intFmt} compare={d.previous_series?.prs_merged}
        description={`${fmt.int(d.kpis.prs_merged)} merged and ${fmt.int(d.kpis.prs_opened)} opened in this range.`} />
      <div className="xl:col-span-3"><TimeToMerge d={d} /></div>
      <div className="lg:col-span-2 xl:col-span-2"><Adoption d={d} /></div>
      <ChartCard className="xl:col-span-2" title="Time to merge, spread" description="Opened to merged, my PRs merged in this range.">
        <RankList fmt={fmt.int} rows={d.series.ttm_histogram.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
      <TimeCard id="reviews" className="xl:col-span-2" title="Reviews given" description="Other people's PRs I first reviewed."
        d={d} series={reviews} fmt={intFmt} compare={d.previous_series?.reviews_given} views={["bars", "lines", "area"]} />
      <ChartCard className="xl:col-span-3" title="My open PRs" description={`${d.tables.open_prs.length} open`}>
        <DataTable rows={d.tables.open_prs} rowKey={r => r.url} sortKey="created"
          columns={[
            { key: "title", label: "PR", className: "max-w-80 truncate", sortValue: r => prName(r), render: r => <PrLink r={r} /> },
            { key: "draft", label: "State", sortValue: r => r.draft, render: r => <Badge variant="secondary" className="text-xs font-medium">{r.draft ? "draft" : "ready"}</Badge> },
            { key: "created", label: "Age", num: true, sortValue: r => -r.created, render: r => fmt.dur(Date.now() - r.created) },
            { key: "reviews", label: "Reviews", num: true, sortValue: r => r.reviews, render: r => fmt.int(r.reviews) },
            { key: "size", label: "+/−", num: true, sortValue: r => r.additions + r.deletions, render: r => `+${fmt.compact(r.additions)} −${fmt.compact(r.deletions)}` },
          ]} />
      </ChartCard>
      <ChartCard className="xl:col-span-3" title="Merged in this range">
        <DataTable rows={d.tables.merged_prs} rowKey={r => r.url} sortKey="merged"
          columns={[
            { key: "title", label: "PR", className: "max-w-80 truncate", sortValue: r => prName(r), render: r => <PrLink r={r} /> },
            { key: "merged", label: "Merged", sortValue: r => r.merged, render: r => fmt.when(r.merged) },
            { key: "ttm", label: "Open to merge", num: true, sortValue: r => r.merged - r.created, render: r => fmt.dur(r.merged - r.created) },
            { key: "claude", label: "Claude Code", sortValue: r => r.claude, render: r => (r.claude ? "yes" : "no") },
          ]} />
      </ChartCard>
    </div>
  )
}
