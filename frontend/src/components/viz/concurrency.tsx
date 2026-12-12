import { useMemo } from "react"
import { Area, AreaChart, CartesianGrid, ReferenceDot, Tooltip, XAxis, YAxis } from "recharts"
import { FillChart } from "@/components/charts/kit"
import type { TimelineSession } from "@/lib/types"
import { useChartLib } from "@/lib/chart-lib"
import { Plot } from "@/components/charts/plot"

const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })

/** How many sessions were active in each slot, from the same stretches the timeline draws, with the peak and the average while any ran. */
export function useConcurrency(sessions: TimelineSession[], start: number, end: number, slot: number) {
  return useMemo(() => {
    const n = Math.max(1, Math.ceil((end - start) / slot))
    const counts = new Array<number>(n).fill(0)
    for (const s of sessions) {
      for (const [a, b] of s.spans) {
        for (let i = Math.max(0, Math.floor((a - start) / slot)); i < Math.min(n, Math.ceil((b - start) / slot)); i++) counts[i]++
      }
    }
    const rows = counts.map((c, i) => ({ t: start + i * slot, c }))
    const peak = rows.reduce((m, r) => (r.c > m.c ? r : m), rows[0])
    const busy = rows.filter(r => r.c > 0)
    const avg = busy.length ? busy.reduce((t, r) => t + r.c, 0) / busy.length : 0
    return { rows, peak, avg }
  }, [sessions, start, end, slot])
}

export const peakLabel = (t: number) => whenFmt.format(t)

/** Sessions running at once as a step area, the peak marked. */
export function Concurrency({ rows, peak, start, end }: { rows: { t: number; c: number }[]; peak: { t: number; c: number }; start: number; end: number }) {
  const lib = useChartLib()
  if (lib !== "recharts") {
    return <Plot lib={lib} spec={{
      x: rows.map(r => r.t), xDomain: [start, end], xFmt: t => whenFmt.format(t), title: t => whenFmt.format(t),
      series: [{ key: "c", label: "Sessions at once", color: "var(--chart-2)", values: rows.map(r => r.c), kind: "step", fill: 0.25, width: 1.5 }],
      fmt: v => String(v), dots: peak.c > 0 ? [{ x: peak.t, y: peak.c, color: "var(--chart-2)" }] : [],
    }} />
  }
  return (
      <FillChart config={{ c: { label: "Sessions at once", color: "var(--chart-2)" } }}>
        <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="conc-wash" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={[start, end]} hide />
          <YAxis width={28} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
          <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--border)" }} content={p => {
            const r = p.payload?.[0]?.payload as { t: number; c: number } | undefined
            if (!p.active || !r) return null
            return <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg"><b className="font-semibold">{r.c}</b> <span className="text-muted-foreground">at {whenFmt.format(r.t)}</span></div>
          }} />
          <Area dataKey="c" type="stepAfter" stroke="var(--chart-2)" strokeWidth={1.5} fill="url(#conc-wash)" isAnimationActive={false} />
          {peak.c > 0 && <ReferenceDot x={peak.t} y={peak.c} r={3.5} fill="var(--chart-2)" stroke="var(--card)" strokeWidth={2} />}
        </AreaChart>
      </FillChart>
  )
}
