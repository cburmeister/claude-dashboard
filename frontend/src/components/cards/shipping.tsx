import { Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts"
import { ChartCard, FillChart, ChartTip, DataTable, Legend, axisTick, stackShape } from "@/components/charts/kit"
import { PrLink } from "@/components/panels/prs"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"
import { useChartLib } from "@/lib/chart-lib"
import { Plot } from "@/components/charts/plot"

const weekFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
const monthFmt = new Intl.DateTimeFormat(undefined, { month: "short", year: "2-digit" })
const SAYS = { key: "claude", label: "Says Claude Code", color: "var(--chart-1)" }
const OTHER = { key: "other", label: "Other", color: "var(--chart-other)" }
const REVIEWS = { key: "reviews", label: "Reviews given", color: "var(--chart-2)" }

/** Two years of my merged PRs, week by week, split by whether they say Claude Code, with the reviews I gave on the same scale. */
export function TwoYears({ d }: { d: Dashboard }) {
  const lib = useChartLib()
  const w = d.deep?.pr_weeks
  if (!w) return null
  const rows = w.weeks.map((t, i) => ({ t, claude: w.claude[i], other: w.other[i], reviews: w.reviews[i] }))
  const keys = ["claude", "other"]
  const said = w.claude.reduce((a, b) => a + b, 0)
  const total = said + w.other.reduce((a, b) => a + b, 0)
  const table = {
    rowKey: (r: Record<string, unknown>) => String(r.t),
    rows: [...rows].reverse() as unknown as Record<string, unknown>[],
    columns: [
      { key: "t", label: "Week of", render: (r: Record<string, unknown>) => weekFmt.format(Number(r.t)) },
      { key: "claude", label: SAYS.label, num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.claude)) },
      { key: "other", label: OTHER.label, num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.other)) },
      { key: "reviews", label: REVIEWS.label, num: true, render: (r: Record<string, unknown>) => fmt.int(Number(r.reviews)) },
    ],
  }
  return (
    <ChartCard title="Merged PRs, two years" figure={`${fmt.int(total)} · ${fmt.pct(total ? said / total : 0)} Claude Code`} description="Per week, mine; the line is reviews I gave" table={table}>
      <Legend items={[SAYS, OTHER]} extra={<span className="inline-flex h-6 items-center gap-1.5 px-1.5 text-xs text-muted-foreground"><i className="w-3.5 border-t-2 border-chart-2" />{REVIEWS.label}</span>} />
      {lib !== "recharts" ? (
        <Plot lib={lib} spec={{
          x: w.weeks, band: true, xFmt: t => monthFmt.format(t), title: t => `Week of ${weekFmt.format(t)}`,
          series: [
            { key: "claude", label: SAYS.label, color: SAYS.color, values: w.claude, kind: "bar", stack: true },
            { key: "other", label: OTHER.label, color: OTHER.color, values: w.other, kind: "bar", stack: true },
            { key: "reviews", label: REVIEWS.label, color: REVIEWS.color, values: w.reviews, kind: "line", width: 1.5 },
          ],
          fmt: v => fmt.int(v), total: true,
        }} />
      ) : (
      <FillChart config={{ claude: SAYS, other: OTHER, reviews: REVIEWS }}>
        <ComposedChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="12%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={6} minTickGap={48} tick={axisTick} tickFormatter={t => monthFmt.format(Number(t))} />
          <YAxis width={32} tickLine={false} axisLine={false} tick={axisTick} allowDecimals={false} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "var(--accent)", radius: 3 }}
            content={p => p.active && <ChartTip active={p.active} payload={p.payload} title={`Week of ${weekFmt.format(Number(p.label))}`} fmt={v => fmt.int(v)}
              labels={{ claude: SAYS.label, other: OTHER.label, reviews: REVIEWS.label }} colors={{ claude: SAYS.color, other: OTHER.color, reviews: REVIEWS.color }} />} />
          {keys.map(k => <Bar key={k} dataKey={k} stackId="a" fill={k === "claude" ? SAYS.color : OTHER.color} isAnimationActive={false} shape={stackShape(keys, k)} />)}
          <Line dataKey="reviews" type="linear" stroke={REVIEWS.color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </FillChart>
      )}
    </ChartCard>
  )
}

export function OpenPrs({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="My open PRs" figure={fmt.int(d.tables.open_prs.length)}>
      <DataTable rows={d.tables.open_prs} rowKey={r => r.url} sortKey="created"
        columns={[
          { key: "title", label: "PR", className: "max-w-64 truncate", sortValue: r => r.title, render: r => <PrLink r={r} /> },
          { key: "draft", label: "State", sortValue: r => r.draft, render: r => (r.draft ? "draft" : "ready") },
          { key: "created", label: "Age", num: true, sortValue: r => -r.created, render: r => fmt.dur(Date.now() - r.created) },
          { key: "reviews", label: "Reviews", num: true, sortValue: r => r.reviews, render: r => fmt.int(r.reviews) },
        ]} />
    </ChartCard>
  )
}

export function MergedPrs({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="Merged in this range" figure={fmt.int(d.tables.merged_prs.length)}>
      <DataTable rows={d.tables.merged_prs} rowKey={r => r.url} sortKey="merged"
        columns={[
          { key: "title", label: "PR", className: "max-w-64 truncate", sortValue: r => r.title, render: r => <PrLink r={r} /> },
          { key: "merged", label: "Merged", sortValue: r => r.merged, render: r => fmt.ago(r.merged) },
          { key: "ttm", label: "Open", num: true, sortValue: r => r.merged - r.created, render: r => fmt.dur(r.merged - r.created) },
          { key: "claude", label: "Claude", sortValue: r => r.claude, render: r => (r.claude ? "yes" : "no") },
        ]} />
    </ChartCard>
  )
}
