import { ChartCard, Legend, RankList, TimeBars, seriesTable, useHidden, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0)
const failedNote = (r: { n: number; errors: number }, d = 1) => (r.errors ? `${fmt.pct(r.errors / r.n, d)} failed` : undefined)

export function Tools({ d }: { d: Dashboard }) {
  const { hidden, toggle } = useHidden()
  const series: SeriesDef[] = [
    { key: "main", label: "Main thread", color: "var(--chart-1)", values: d.series.tool_calls },
    { key: "sub", label: "Subagents", color: "var(--chart-2)", values: d.series.subagent_tool_calls },
  ]
  const b = d.breakdowns
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
      <ChartCard className="md:col-span-2" title="Tool calls" table={seriesTable(d, series, intFmt)}
        description={`${fmt.int(sum(d.series.tool_errors))} failed (${fmt.pct(d.kpis.tool_error_rate, 1)}).`}>
        <Legend items={series} hidden={hidden} onToggle={toggle} />
        <TimeBars d={d} series={series} fmt={intFmt} hidden={hidden} />
      </ChartCard>
      <ChartCard className="md:col-span-2" title="Top tools" description="Calls, with the failed share in red at the end of each bar.">
        <RankList fmt={fmt.int} rows={b.tools.map(r => ({ label: r.label.replace(/^mcp__/, "mcp:"), n: r.n, failed: r.errors, note: failedNote(r) }))} />
      </ChartCard>
      <ChartCard title="Shell commands" description="First command of each Bash call.">
        <RankList fmt={fmt.int} rows={b.bash.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
      <ChartCard title="Skills">
        <RankList fmt={fmt.int} rows={b.skills.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
      <ChartCard title="MCP servers">
        <RankList fmt={fmt.int} rows={b.mcp.map(r => ({ label: r.label, n: r.n, failed: r.errors, note: failedNote(r, 0) }))} />
      </ChartCard>
      <ChartCard title="Subagents" description="Agent calls by type.">
        <RankList fmt={fmt.int} rows={b.agents.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
    </div>
  )
}
