import { ChartCard, Empty, RankList, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { TimeCard } from "@/components/charts/time-chart"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const ratio = (a: number[], b: number[], k = 1) => a.map((v, i) => (b[i] ? (v * k) / b[i] : null))
const one: Fmt = (v, full) => (full ? v.toFixed(2) : v.toFixed(1))
const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))

export function PromptsCard({ d }: { d: Dashboard }) {
  const s = d.series
  const series: SeriesDef[] = [
    { key: "prompts", label: "Typed", color: "var(--chart-1)", values: s.prompts },
    { key: "commands", label: "Slash commands", color: "var(--chart-2)", values: s.commands },
  ]
  return <TimeCard id="prompts" title="Prompts" figure={fmt.int(d.kpis.prompts)} description="Typed prompts and slash commands" d={d} series={series} fmt={intFmt} compare={d.previous_series?.prompts} />
}

export function HandOffCard({ d }: { d: Dashboard }) {
  const s = d.series, k = d.kpis
  const series: SeriesDef[] = [{ key: "mpp", label: "Agent minutes per prompt", color: "var(--chart-1)", values: ratio(s.busy_hours, s.prompts, 60) }]
  return (
    <TimeCard id="hand-off" title="Agent minutes per prompt" figure={k.prompts ? ((k.busy_hours * 60) / k.prompts).toFixed(1) : undefined}
      description="How long the agent works for each request" d={d} series={series} fmt={one} views={["bars", "lines", "area"]} defaults={{ view: "area", compare: false }} />
  )
}

export function CallsPerPromptCard({ d }: { d: Dashboard }) {
  const s = d.series
  const tools = s.tool_calls.map((v, i) => v + s.subagent_tool_calls[i])
  const total = tools.reduce((a, b) => a + b, 0)
  const series: SeriesDef[] = [{ key: "cpp", label: "Tool calls per prompt", color: "var(--chart-2)", values: ratio(tools, s.prompts) }]
  return (
    <TimeCard id="calls-per-prompt" title="Tool calls per prompt" figure={d.kpis.prompts ? (total / d.kpis.prompts).toFixed(1) : undefined}
      description="Main-thread and subagent calls for each prompt" d={d} series={series} fmt={one} views={["bars", "lines", "area"]} defaults={{ view: "area", compare: false }} />
  )
}

export function DelegateCard({ d }: { d: Dashboard }) {
  const entries = d.deep?.trouble.entrypoints ?? []
  const name = (e: string) => (e === "cli" ? "Interactive" : e === "sdk-cli" ? "Headless (claude -p)" : e)
  return (
    <ChartCard title="How sessions start" description="Interactive or headless, by cost; then subagent calls by type">
      {!entries.length ? <Empty>No sessions in this range</Empty> : (
        <RankList fmt={fmt.usd} rows={entries.map(e => ({ label: name(e.entrypoint), n: e.cost, note: `${fmt.int(e.sessions)} sessions` }))} />
      )}
      {d.breakdowns.agents.length > 0 && (
        <div className="mt-2 border-t pt-2">
          <RankList fmt={fmt.int} rows={d.breakdowns.agents.map(r => ({ label: r.label, n: r.n }))} />
        </div>
      )}
    </ChartCard>
  )
}
