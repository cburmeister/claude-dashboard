import { ChartCard, Empty, RankList, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { TimeCard } from "@/components/charts/time-chart"
import { PromptClock } from "@/components/panels/activity"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const ratio = (a: number[], b: number[], k = 1) => a.map((v, i) => (b[i] ? (v * k) / b[i] : null))
const one: Fmt = (v, full) => (full ? v.toFixed(2) : v.toFixed(1))
const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))

/** When you work, how much each prompt hands off, and how much runs without you. */
export function Rhythm({ d }: { d: Dashboard }) {
  const s = d.series
  const tools = s.tool_calls.map((v, i) => v + s.subagent_tool_calls[i])
  const minutes: SeriesDef[] = [{ key: "mpp", label: "Agent minutes per prompt", color: "var(--chart-1)", values: ratio(s.busy_hours, s.prompts, 60) }]
  const calls: SeriesDef[] = [{ key: "cpp", label: "Tool calls per prompt", color: "var(--chart-2)", values: ratio(tools, s.prompts) }]
  const prompts: SeriesDef[] = [
    { key: "prompts", label: "Typed prompts", color: "var(--chart-1)", values: s.prompts },
    { key: "commands", label: "Slash commands", color: "var(--chart-2)", values: s.commands },
  ]
  const entries = d.deep?.trouble.entrypoints ?? []
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="xl:col-span-2"><PromptClock m={d.breakdowns.heatmap} /></div>
      <TimeCard id="prompts" title="Prompts" description="Typed prompts and slash commands, from prompt history." d={d} series={prompts} fmt={intFmt}
        compare={d.previous_series?.prompts} />
      <TimeCard id="hand-off" title="How much each prompt hands off" description="Minutes the agent worked for each prompt. Higher means longer stretches of work per request."
        d={d} series={minutes} fmt={one} views={["bars", "lines", "area"]} defaults={{ view: "area", compare: false }} />
      <TimeCard id="calls-per-prompt" title="Tool calls per prompt" description="Main-thread and subagent tool calls for each prompt."
        d={d} series={calls} fmt={one} views={["bars", "lines", "area"]} defaults={{ view: "area", compare: false }} />
      <ChartCard title="What you delegate" description="How sessions start, by cost: interactive, or headless (sdk-cli: claude -p, scripts, other harnesses). Then the subagents sessions called.">
        <div className="grid gap-5">
          {!entries.length ? <Empty>No sessions in this range</Empty>
            : <RankList fmt={fmt.usd} rows={entries.map(e => ({ label: e.entrypoint === "cli" ? "Interactive (cli)" : e.entrypoint === "sdk-cli" ? "Headless (sdk-cli)" : e.entrypoint, n: e.cost, note: `${fmt.int(e.sessions)} sessions` }))} />}
          <RankList fmt={fmt.int} empty="No subagent calls in this range" rows={d.breakdowns.agents.map(r => ({ label: `Subagent: ${r.label}`, n: r.n }))} />
        </div>
      </ChartCard>
    </div>
  )
}

export function rhythmSummary(d: Dashboard) {
  const m = d.breakdowns.heatmap
  let peak = { v: 0, di: 0, hr: 0 }
  m.forEach((r, di) => r.forEach((v, hr) => { if (v > peak.v) peak = { v, di, hr } }))
  const days = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"]
  const k = d.kpis
  const mpp = k.prompts ? (k.busy_hours * 60) / k.prompts : null
  return `${fmt.int(k.prompts)} prompts${peak.v ? `, busiest on ${days[peak.di]} around ${String(peak.hr).padStart(2, "0")}:00` : ""}. Each prompt bought ${mpp != null ? mpp.toFixed(1) : "–"} minutes of agent work.`
}
