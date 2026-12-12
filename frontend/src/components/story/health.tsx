import { ChartCard, RankList } from "@/components/charts/kit"
import { FailingTools } from "@/components/panels/tools"
import { CacheTrend } from "@/components/panels/tokens"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

/** How close sessions came to the context limit, and how often they had to compact. */
function ContextPressure({ d }: { d: Dashboard }) {
  const t = d.deep?.trouble
  if (!t) return null
  const total = t.context_bins.reduce((s, b) => s + b.n, 0)
  const high = t.context_bins.at(-1)?.n ?? 0
  return (
    <ChartCard title="Context pressure" description={`Each session's peak context. ${fmt.int(high)} of ${fmt.int(total)} passed 800K; ${fmt.int(t.compactions)} compactions in ${fmt.int(t.compacted_sessions)} sessions.`}>
      <RankList fmt={fmt.int} rows={t.context_bins.map(b => ({ label: b.label, n: b.n, note: total ? fmt.pct(b.n / total) : undefined }))} />
    </ChartCard>
  )
}

function ApiErrors({ d }: { d: Dashboard }) {
  const errs = d.deep?.trouble.api_errors ?? []
  return (
    <ChartCard title="API errors" description={errs.length ? `${errs.length} in this range, newest first.` : "None in this range."}>
      {errs.length > 0 && (
        <ul className="grid gap-2 text-[13px]">
          {errs.slice(0, 8).map(e => (
            <li key={e.ts} className="grid gap-0.5 border-b pb-2 last:border-0">
              <span className="text-xs text-muted-foreground">{whenFmt.format(e.ts)}</span>
              <span>{e.message}</span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  )
}

/** What failed or strained: tools, the API, context, and the cache. Then what the tools were. */
export function Health({ d }: { d: Dashboard }) {
  const b = d.breakdowns
  const note = (r: { n: number; errors: number }) => (r.errors ? `${fmt.pct(r.errors / r.n, 1)} failed` : undefined)
  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
      <FailingTools d={d} />
      <div className="md:col-span-2"><CacheTrend d={d} /></div>
      <ContextPressure d={d} />
      <ApiErrors d={d} />
      <ChartCard className="md:col-span-2" title="MCP servers"><RankList fmt={fmt.int} rows={b.mcp.map(r => ({ label: r.label, n: r.n, failed: r.errors, note: note(r) }))} /></ChartCard>
      <ChartCard className="md:col-span-2" title="Top tools" description="Calls, with the failed share in red at the end of each bar.">
        <RankList fmt={fmt.int} rows={b.tools.map(r => ({ label: r.label.replace(/^mcp__/, "mcp:"), n: r.n, failed: r.errors, note: note(r) }))} />
      </ChartCard>
      <ChartCard title="Shell commands" description="First command of each Bash call."><RankList fmt={fmt.int} rows={b.bash.map(r => ({ label: r.label, n: r.n }))} /></ChartCard>
      <ChartCard title="Skills"><RankList fmt={fmt.int} rows={b.skills.map(r => ({ label: r.label, n: r.n }))} /></ChartCard>
    </div>
  )
}

export function healthSummary(d: Dashboard) {
  const rows = [...d.breakdowns.tools.filter(t => !t.label.startsWith("mcp__")), ...d.breakdowns.mcp.map(m => ({ ...m, label: `MCP ${m.label}` }))]
    .filter(r => r.n >= 20 && r.errors > 0).sort((a, b) => b.errors / b.n - a.errors / a.n)
  const worst = rows[0]
  const t = d.deep?.trouble
  return `${fmt.pct(d.kpis.tool_error_rate, 1)} of tool calls failed${worst ? `; ${worst.label} worst at ${fmt.pct(worst.errors / worst.n)}` : ""}.${t ? ` ${fmt.int(t.api_errors.length)} API errors, ${fmt.int(t.compactions)} compactions.` : ""}`
}
