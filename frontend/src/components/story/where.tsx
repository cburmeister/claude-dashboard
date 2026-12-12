import { ChartCard, DataTable, Empty } from "@/components/charts/kit"
import { modelColor } from "@/components/panels/tokens"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

/** A whole split into parts, as one bar: each part a block with its share printed where it fits. */
function SplitBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((t, p) => t + p.value, 0)
  if (!total) return <Empty>Nothing in this range</Empty>
  return (
    <div className="grid gap-3">
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map(p => `${p.label} ${fmt.pct(p.value / total)}`).join(", ")}>
        {parts.filter(p => p.value > 0).map(p => (
          <div key={p.label} title={`${p.label}: ${fmt.pct(p.value / total, 1)}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
        {parts.map(p => <span key={p.label} className="inline-flex items-center gap-2"><i className="size-2.5 rounded-[3px]" style={{ background: p.color }} />{p.label} <b className="font-semibold text-foreground">{fmt.pct(p.value / total)}</b> {fmt.usd(p.value)}</span>)}
      </div>
    </div>
  )
}

/** Where the spend went: by project in full, by model and by seat as one bar each. */
export function Where({ d }: { d: Dashboard }) {
  const projects = d.breakdowns.projects
  const max = Math.max(...projects.map(p => p.cost), 1)
  const models = d.breakdowns.models.map(m => ({ label: m.model, value: m.cost, color: modelColor(m.model) }))
  const seats = (d.breakdowns.accounts ?? []).map(a => ({ label: a.account ? `Seat ${a.account}` : "Unknown seat", value: a.cost, color: a.account ? `var(--chart-${Math.min(a.account, 8)})` : "var(--chart-other)" }))
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <ChartCard className="xl:col-span-2" title="Projects" description="By working folder, costliest first. Select a column to sort.">
        <DataTable rows={projects.slice(0, 20)} rowKey={r => r.project} sortKey="cost" maxHeight={520}
          columns={[
            { key: "project", label: "Project", className: "max-w-64 truncate", sortValue: r => r.project, render: r => <span title={r.project}>{r.project}</span> },
            { key: "share", label: "Cost", className: "w-[34%]", sortValue: r => r.cost, render: r => (
              <span className="flex items-center gap-2">
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-track"><b className="block h-full rounded-full bg-chart-1" style={{ width: `${(100 * r.cost) / max}%` }} /></span>
                <span className="w-14 text-right font-semibold">{fmt.usd(r.cost)}</span>
              </span>) },
            { key: "sessions", label: "Sessions", num: true, sortValue: r => r.sessions, render: r => fmt.int(r.sessions) },
            { key: "busy", label: "Agent time", num: true, sortValue: r => r.busy_hours, render: r => fmt.hours(r.busy_hours) },
            { key: "output", label: "Output", num: true, sortValue: r => r.output, render: r => fmt.compact(r.output) },
          ]} />
      </ChartCard>
      <div className="grid content-start gap-4">
        <ChartCard title="By model" description="Share of API-equivalent cost."><SplitBar parts={models} /></ChartCard>
        <ChartCard title="By seat" description="Share of API-equivalent cost."><SplitBar parts={seats} /></ChartCard>
      </div>
    </div>
  )
}

export function whereSummary(d: Dashboard) {
  const p = d.breakdowns.projects
  const total = p.reduce((t, x) => t + x.cost, 0)
  if (!p.length || !total) return "No spend in this range."
  const top3 = p.slice(0, 3).reduce((t, x) => t + x.cost, 0)
  return `${p[0].project} took ${fmt.pct(p[0].cost / total)} of spend; the top three projects, ${fmt.pct(top3 / total)}.`
}
