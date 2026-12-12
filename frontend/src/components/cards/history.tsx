import { ChartCard } from "@/components/charts/kit"
import { CalendarHeat } from "@/components/viz/calendar"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const sinceFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })

/** A year of days for one measure. Not filtered by range, only by seat and project. */
export function YearCard({ d, measure }: { d: Dashboard; measure: "cost" | "prompts" }) {
  const c = d.deep?.calendar
  if (!c) return null
  const values = measure === "cost" ? c.cost : c.prompts
  const since = measure === "cost" ? c.cost_since : c.prompts_since
  const total = values.reduce((a, b) => a + b, 0)
  const f = measure === "cost" ? (v: number) => fmt.usd(v) : (v: number) => fmt.int(v)
  return (
    <ChartCard title={measure === "cost" ? "Spend by day, past year" : "Prompts by day, past year"} figure={f(total)}
      description={since ? `${measure === "cost" ? "Transcripts" : "Prompt history"} from ${sinceFmt.format(since)}; earlier days outlined` : undefined}>
      <CalendarHeat days={c.days} values={values} since={since} format={f} unit={measure === "cost" ? "spent" : "prompts"} />
    </ChartCard>
  )
}
