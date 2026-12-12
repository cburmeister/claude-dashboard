import { useState } from "react"
import { cn } from "@/lib/utils"

const STEPS = 7
const DAYS = ["Mon", "", "Wed", "", "Fri", "", ""]
const monthFmt = new Intl.DateTimeFormat(undefined, { month: "short" })
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })

/**
 * A year of days as a grid of weeks, one column a week, Monday on top. Color steps are quantiles of
 * the days with any value, so one huge day does not wash out the rest. Days before `since` are outlined, not zero.
 */
export function CalendarHeat({ days, values, since, format, unit }: {
  days: number[]
  values: number[]
  since: number | null
  format: (v: number) => string
  unit: string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const nonzero = values.filter(v => v > 0).sort((a, b) => a - b)
  const cut = (q: number) => nonzero[Math.min(nonzero.length - 1, Math.floor(q * nonzero.length))] ?? 0
  const thresholds = Array.from({ length: STEPS - 1 }, (_, i) => cut((i + 1) / STEPS))
  const step = (v: number) => (v > 0 ? 1 + thresholds.filter(t => v > t).length : 0)
  const weeks: number[][] = []
  days.forEach((_, i) => {
    if (i % 7 === 0) weeks.push([])
    weeks[weeks.length - 1].push(i)
  })
  const sinceDay = since ? new Date(since).setHours(0, 0, 0, 0) : null
  const total = values.reduce((t, v) => t + v, 0)
  const active = values.filter(v => v > 0).length
  const best = values.reduce((m, v, i) => (v > values[m] ? i : m), 0)
  const shown = hover ?? best
  return (
    <div className="grid gap-1.5">
      <div className="scroll-fade-x overflow-x-auto pb-1">
        <div className="grid min-w-[480px] grid-flow-col gap-[2px]" style={{ gridTemplateRows: "13px repeat(7, auto)", gridTemplateColumns: "24px", gridAutoColumns: "minmax(0, 1fr)" }}
          role="img" aria-label={`${format(total)} ${unit} over ${active} active days. Busiest: ${dayFmt.format(days[best])}, ${format(values[best])}.`}
          onPointerLeave={() => setHover(null)}>
          <span />
          {DAYS.map((d, i) => <span key={i} className="self-center pr-1 text-[11px] leading-none text-muted-foreground">{d}</span>)}
          {weeks.map((w, wi) => {
            const first = new Date(days[w[0]])
            const showMonth = first.getDate() <= 7
            return (
              <div key={wi} className="contents">
                <span className="overflow-visible text-[11px] leading-[13px] whitespace-nowrap text-muted-foreground">{showMonth ? monthFmt.format(first) : ""}</span>
                {w.map(i => {
                  const before = sinceDay != null && days[i] < sinceDay
                  const s = step(values[i])
                  return (
                    <span key={i} onPointerEnter={() => setHover(i)}
                      className={cn("aspect-square w-full max-w-6 rounded-[2px]", hover === i && "outline-2 -outline-offset-1 outline-foreground", before && "opacity-30")}
                      style={{ background: before ? "transparent" : s ? `var(--seq-${s})` : "var(--track)", boxShadow: before ? "inset 0 0 0 1px var(--border)" : undefined }} />
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="numeric"><b className="font-semibold text-foreground">{dayFmt.format(days[shown])}</b> · {format(values[shown])} {unit}{hover == null ? " (the busiest day)" : ""}</span>
        <span className="flex items-center gap-1" aria-hidden>
          Less{Array.from({ length: STEPS }, (_, i) => <i key={i} className="size-[9px] rounded-[2px]" style={{ background: `var(--seq-${i + 1})` }} />)}More
        </span>
      </div>
    </div>
  )
}
