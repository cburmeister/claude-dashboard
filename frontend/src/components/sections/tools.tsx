import { ChartCard, Empty, RankList, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { TimeCard } from "@/components/charts/time-chart"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0)
const MIN_CALLS = 20

/** Tools and MCP servers by the share of their calls that failed, worst first. */
function FailingTools({ d }: { d: Dashboard }) {
  const rows = [...d.breakdowns.tools.filter(t => !t.label.startsWith("mcp__")), ...d.breakdowns.mcp.map(m => ({ ...m, label: `MCP ${m.label}` }))]
    .filter(r => r.n >= MIN_CALLS && r.errors > 0)
    .map(r => ({ ...r, rate: r.errors / r.n }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 8)
  const max = Math.max(...rows.map(r => r.rate), 0.01)
  return (
    <ChartCard className="md:col-span-2" title="Failing tools"
      description={`Share of calls that failed, for tools and MCP servers with ${MIN_CALLS} or more calls. ${fmt.pct(d.kpis.tool_error_rate, 1)} of all calls failed.`}>
      {!rows.length ? <Empty>No failures in this range</Empty> : (
        <ul className="grid grid-cols-[minmax(0,1fr)_minmax(60px,32%)_auto] items-center gap-x-3 text-xs">
          {rows.map(r => (
            <li key={r.label} className="contents">
              <span className="truncate py-1.5" title={r.label}>{r.label} <span className="text-muted-foreground">{fmt.int(r.n)}</span></span>
              <span className="py-1.5"><span className="block h-1.5 overflow-hidden rounded-full bg-track"><b className="block h-full rounded-full bg-critical" style={{ width: `${(100 * r.rate) / max}%` }} /></span></span>
              <span className="py-1.5 text-right font-semibold whitespace-nowrap text-critical" title={`${fmt.int(r.errors)} of ${fmt.int(r.n)} calls failed`}>{fmt.pct(r.rate, 1)}</span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  )
}

const failedNote = (r: { n: number; errors: number }, d = 1) => (r.errors ? `${fmt.pct(r.errors / r.n, d)} failed` : undefined)

export function Tools({ d }: { d: Dashboard }) {
  const series: SeriesDef[] = [
    { key: "main", label: "Main thread", color: "var(--chart-1)", values: d.series.tool_calls },
    { key: "sub", label: "Subagents", color: "var(--chart-2)", values: d.series.subagent_tool_calls },
  ]
  const b = d.breakdowns
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
      <TimeCard id="tool-calls" className="md:col-span-2" title="Tool calls" d={d} series={series} fmt={intFmt} compare={d.previous_series?.tool_calls}
        description={`${fmt.int(sum(d.series.tool_errors))} failed (${fmt.pct(d.kpis.tool_error_rate, 1)}).`} />
      <FailingTools d={d} />
      <ChartCard className="md:col-span-2" title="Top tools" description="Calls, with the failed share in red at the end of each bar.">
        <RankList fmt={fmt.int} rows={b.tools.map(r => ({ label: r.label.replace(/^mcp__/, "mcp:"), n: r.n, failed: r.errors, note: failedNote(r) }))} />
      </ChartCard>
      <ChartCard title="Shell commands" description="First command of each Bash call.">
        <RankList fmt={fmt.int} rows={b.bash.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
      <ChartCard title="Skills">
        <RankList fmt={fmt.int} rows={b.skills.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
      <ChartCard className="2xl:col-span-2" title="MCP servers">
        <RankList fmt={fmt.int} rows={b.mcp.map(r => ({ label: r.label, n: r.n, failed: r.errors, note: failedNote(r, 0) }))} />
      </ChartCard>
      <ChartCard className="2xl:col-span-2" title="Subagents" description="Agent calls by type.">
        <RankList fmt={fmt.int} rows={b.agents.map(r => ({ label: r.label, n: r.n }))} />
      </ChartCard>
    </div>
  )
}
