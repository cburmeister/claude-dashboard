import { useState } from "react"
import { cn } from "@/lib/utils"
import { ChartCard } from "@/components/charts/kit"
import { fmt } from "@/lib/format"

const sum = (a: (number | null)[]) => a.reduce<number>((s, v) => s + (v ?? 0), 0)


const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const STEPS = 7
const two = (n: number) => String(n).padStart(2, "0")

/** Weekday by hour, with each row's and column's total in the margins, and a readout for the cell under the pointer. */
export function PromptClock({ m }: { m: number[][] }) {
  const [hover, setHover] = useState<{ di: number; hr: number } | null>(null)
  const max = Math.max(1, ...m.flat())
  const rowTotals = m.map(r => sum(r))
  const colTotals = Array.from({ length: 24 }, (_, hr) => sum(m.map(r => r[hr])))
  const rowMax = Math.max(1, ...rowTotals)
  const colMax = Math.max(1, ...colTotals)
  const step = (v: number) => (v ? Math.min(STEPS, 1 + Math.floor((v / max) * (STEPS - 0.001))) : 0)
  let peak = { v: 0, di: 0, hr: 0 }
  m.forEach((r, di) => r.forEach((v, hr) => { if (v > peak.v) peak = { v, di, hr } }))
  const readout = hover
    ? `${DAYS[hover.di]} ${two(hover.hr)}:00–${two(hover.hr + 1)}:00 · ${fmt.int(m[hover.di][hover.hr])} prompts`
    : peak.v ? `Busiest hour: ${DAYS[peak.di]} ${two(peak.hr)}:00, ${fmt.int(peak.v)} prompts` : "No prompts in this range"
  return (
    <ChartCard title="When you prompt" description="Prompts by weekday and hour, local time. Margins are totals.">
      <div className="grid grid-cols-[32px_repeat(24,minmax(0,1fr))_minmax(48px,10%)] gap-[3px] text-[11px] text-muted-foreground numeric"
        role="img" aria-label={readout} onPointerLeave={() => setHover(null)}>
        <span />
        {colTotals.map((v, hr) => (
          <span key={hr} className="flex h-8 items-end justify-center" title={`${two(hr)}:00, ${fmt.int(v)} prompts`}>
            <b className="w-full max-w-3 rounded-t-[3px] bg-chart-1" style={{ height: `${(100 * v) / colMax}%` }} />
          </span>
        ))}
        <span />
        {m.map((row, di) => (
          <div key={DAYS[di]} className="contents">
            <span className="self-center">{DAYS[di]}</span>
            {row.map((v, hr) => (
              <span key={hr} onPointerEnter={() => setHover({ di, hr })}
                className={cn("aspect-[1.6] min-h-2 rounded-[3px] transition-[outline-color]", hover?.di === di && hover.hr === hr && "outline-2 -outline-offset-1 outline-foreground")}
                style={{ background: step(v) ? `var(--seq-${step(v)})` : "var(--track)" }} />
            ))}
            <span className="ml-1 flex items-center gap-1.5 self-center">
              <b className="h-2 rounded-r-[3px] bg-chart-1" style={{ width: `${(70 * rowTotals[di]) / rowMax}%` }} />
              <span className="text-[11px]">{fmt.compact(rowTotals[di])}</span>
            </span>
          </div>
        ))}
        <span />
        {Array.from({ length: 24 }, (_, hr) => <span key={hr} className="text-center">{hr % 6 === 0 ? two(hr) : ""}</span>)}
        <span />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="numeric font-medium text-foreground" aria-live="polite">{readout}</span>
        <span className="flex items-center gap-1" aria-hidden>
          Fewer
          {Array.from({ length: STEPS }, (_, i) => <i key={i} className="h-2 w-3.5 rounded-[2px]" style={{ background: `var(--seq-${i + 1})` }} />)}
          More
        </span>
      </div>
    </ChartCard>
  )
}

