import { ChartCard, Empty } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const MIN_CALLS = 20

/** Tools and MCP servers by the share of their calls that failed, worst first. */
export function FailingTools({ d }: { d: Dashboard }) {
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


