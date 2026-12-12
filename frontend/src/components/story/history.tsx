import { ChartCard } from "@/components/charts/kit"
import { CalendarHeat } from "@/components/viz/calendar"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const sinceFmt = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric" })

/** The long view: a year of days. Not filtered by range, only by seat and project. */
export function History({ d }: { d: Dashboard }) {
  const c = d.deep?.calendar
  if (!c) return null
  return (
    <div className="grid gap-4">
      <ChartCard title="Spend by day" description={`API-equivalent cost per day.${c.cost_since ? ` Transcripts reach back to ${sinceFmt.format(c.cost_since)}; earlier days are outlined.` : ""}`}>
        <CalendarHeat days={c.days} values={c.cost} since={c.cost_since} format={v => fmt.usd(v)} unit="spent" />
      </ChartCard>
      <ChartCard title="Prompts by day" description={`Typed prompts and slash commands per day.${c.prompts_since ? ` Prompt history reaches back to ${sinceFmt.format(c.prompts_since)}.` : ""}`}>
        <CalendarHeat days={c.days} values={c.prompts} since={c.prompts_since} format={v => fmt.int(v)} unit="prompts" />
      </ChartCard>
    </div>
  )
}

export function historySummary(d: Dashboard) {
  const c = d.deep?.calendar
  if (!c) return ""
  const cost = c.cost.reduce((a, b) => a + b, 0)
  const active = c.prompts.filter(v => v > 0).length
  return `${fmt.usd(cost)} of API-equivalent spend across the year shown, and prompts on ${active} of its ${c.days.length} days.`
}
