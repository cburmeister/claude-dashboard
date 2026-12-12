import { Bar, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts"
import { Badge } from "@/components/ui/badge"
import { ChartContainer } from "@/components/ui/chart"
import { ChartCard, ChartTip, DataTable, Legend, axisTick, stackShape } from "@/components/charts/kit"
import { Adoption, PrLink, TimeToMerge } from "@/components/panels/prs"
import { Artifacts } from "@/components/panels/artifacts"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const weekFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
const monthFmt = new Intl.DateTimeFormat(undefined, { month: "short", year: "2-digit" })
const SAYS = { key: "claude", label: "Says Claude Code", color: "var(--chart-1)" }
const OTHER = { key: "other", label: "Other", color: "var(--chart-other)" }
const REVIEWS = { key: "reviews", label: "Reviews given", color: "var(--chart-2)" }

/** Two years of my merged PRs, week by week, split by whether they say Claude Code, with the reviews I gave on the same scale. */
function TwoYears({ d }: { d: Dashboard }) {
  const w = d.deep?.pr_weeks
  if (!w) return null
  const rows = w.weeks.map((t, i) => ({ t, claude: w.claude[i], other: w.other[i], reviews: w.reviews[i] }))
  const keys = ["claude", "other"]
  const total = w.claude.reduce((a, b) => a + b, 0) + w.other.reduce((a, b) => a + b, 0)
  const share = total ? w.claude.reduce((a, b) => a + b, 0) / total : 0
  const reviews = w.reviews.reduce((a, b) => a + b, 0)
  return (
    <ChartCard className="xl:col-span-2" title="Two years of merged PRs" description={`${fmt.int(total)} merged, ${fmt.pct(share)} saying Claude Code, and ${fmt.int(reviews)} reviews given. One bar a week.`}>
      <Legend items={[SAYS, OTHER]} extra={<span className="inline-flex items-center gap-2"><i className="w-4 border-t-2 border-chart-2" />{REVIEWS.label}</span>} />
      <ChartContainer config={{ claude: SAYS, other: OTHER, reviews: REVIEWS }} className="aspect-auto h-56 w-full">
        <ComposedChart data={rows} margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="12%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} minTickGap={48} tick={axisTick} tickFormatter={t => monthFmt.format(Number(t))} />
          <YAxis width={36} tickLine={false} axisLine={false} tick={axisTick} allowDecimals={false} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "var(--accent)", radius: 3 }}
            content={p => p.active && <ChartTip active={p.active} payload={p.payload} title={`Week of ${weekFmt.format(Number(p.label))}`} fmt={v => fmt.int(v)}
              labels={{ claude: SAYS.label, other: OTHER.label, reviews: REVIEWS.label }} colors={{ claude: SAYS.color, other: OTHER.color, reviews: REVIEWS.color }} />} />
          {keys.map(k => <Bar key={k} dataKey={k} stackId="a" fill={k === "claude" ? SAYS.color : OTHER.color} isAnimationActive={false} shape={stackShape(keys, k)} />)}
          <Line dataKey="reviews" type="linear" stroke={REVIEWS.color} strokeWidth={2} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ChartContainer>
    </ChartCard>
  )
}

/** What shipped: the long view, merge times, the org trend, and the PRs themselves. */
export function Shipping({ d }: { d: Dashboard }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <TwoYears d={d} />
      <TimeToMerge d={d} />
      <Adoption d={d} />
      <ChartCard title="My open PRs" description={`${d.tables.open_prs.length} open, oldest first by default sort on age.`}>
        <DataTable rows={d.tables.open_prs} rowKey={r => r.url} sortKey="created"
          columns={[
            { key: "title", label: "PR", className: "max-w-80 truncate", sortValue: r => r.title, render: r => <PrLink r={r} /> },
            { key: "draft", label: "State", sortValue: r => r.draft, render: r => <Badge variant="secondary" className="text-xs font-medium">{r.draft ? "draft" : "ready"}</Badge> },
            { key: "created", label: "Age", num: true, sortValue: r => -r.created, render: r => fmt.dur(Date.now() - r.created) },
            { key: "reviews", label: "Reviews", num: true, sortValue: r => r.reviews, render: r => fmt.int(r.reviews) },
          ]} />
      </ChartCard>
      <ChartCard title="Merged in this range">
        <DataTable rows={d.tables.merged_prs} rowKey={r => r.url} sortKey="merged"
          columns={[
            { key: "title", label: "PR", className: "max-w-80 truncate", sortValue: r => r.title, render: r => <PrLink r={r} /> },
            { key: "merged", label: "Merged", sortValue: r => r.merged, render: r => fmt.when(r.merged) },
            { key: "ttm", label: "Open to merge", num: true, sortValue: r => r.merged - r.created, render: r => fmt.dur(r.merged - r.created) },
            { key: "claude", label: "Claude Code", sortValue: r => r.claude, render: r => (r.claude ? "yes" : "no") },
          ]} />
      </ChartCard>
      <div className="xl:col-span-2"><Artifacts d={d} /></div>
    </div>
  )
}

export function shippingSummary(d: Dashboard) {
  const k = d.kpis
  return `${fmt.int(k.prs_merged)} PRs merged and ${fmt.int(k.prs_opened)} opened; median ${fmt.hours(k.ttm_median_h)} from open to merge. ${fmt.int(k.reviews_given)} reviews given and ${fmt.int(k.artifacts)} artifact publishes.`
}
