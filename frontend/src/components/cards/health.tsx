import { ChartCard, Empty, RankList } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
const failed = (r: { n: number; errors: number }) => (r.errors ? `${fmt.pct(r.errors / r.n, 1)} failed` : undefined)

/** How close sessions came to the context limit, and how often they had to compact. */
export function ContextPressure({ d }: { d: Dashboard }) {
  const t = d.deep?.trouble
  if (!t) return null
  const total = t.context_bins.reduce((s, b) => s + b.n, 0)
  return (
    <ChartCard title="Context pressure" figure={`${fmt.int(t.compactions)} compactions`} description="Sessions by peak context">
      <RankList fmt={fmt.int} rows={t.context_bins.map(b => ({ label: b.label, n: b.n, note: total ? fmt.pct(b.n / total) : undefined }))} />
    </ChartCard>
  )
}

export function ApiErrors({ d }: { d: Dashboard }) {
  const errs = d.deep?.trouble.api_errors ?? []
  return (
    <ChartCard title="API errors" figure={fmt.int(errs.length)} description="Newest first">
      {!errs.length ? <Empty>No API errors in this range</Empty> : (
        <ul className="grid max-h-48 content-start gap-1.5 overflow-y-auto pr-1 text-xs">
          {errs.map(e => (
            <li key={e.ts} className="grid gap-px border-b pb-1.5 last:border-0">
              <span className="text-xs text-muted-foreground">{whenFmt.format(e.ts)}</span>
              <span className="line-clamp-2" title={e.message}>{e.message}</span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  )
}

export function TopTools({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="Top tools" figure={fmt.int(d.kpis.tool_calls)} description="Calls; the failed share in red at each bar's end">
      <RankList fmt={fmt.int} rows={d.breakdowns.tools.map(r => ({ label: r.label.replace(/^mcp__/, "mcp:"), n: r.n, failed: r.errors, note: failed(r) }))} />
    </ChartCard>
  )
}

export function McpServers({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="MCP servers" figure={fmt.int(d.breakdowns.mcp.length)}>
      <RankList fmt={fmt.int} rows={d.breakdowns.mcp.map(r => ({ label: r.label, n: r.n, failed: r.errors, note: failed(r) }))} />
    </ChartCard>
  )
}

export function ShellCommands({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="Shell commands" description="First command of each Bash call">
      <RankList fmt={fmt.int} rows={d.breakdowns.bash.map(r => ({ label: r.label, n: r.n }))} />
    </ChartCard>
  )
}

export function Skills({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="Skills" figure={fmt.int(d.breakdowns.skills.length)}>
      <RankList fmt={fmt.int} rows={d.breakdowns.skills.map(r => ({ label: r.label, n: r.n }))} />
    </ChartCard>
  )
}
