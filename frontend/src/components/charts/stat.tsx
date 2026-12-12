import { useId } from "react"
import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts"

/** A trend line for a stat tile: a smooth line over a fading wash, the latest point marked, no axes. */
export function Sparkline({ values, zero = true }: { values: (number | null)[]; zero?: boolean }) {
  const id = "spark" + useId().replace(/[^a-zA-Z0-9]/g, "")
  const rows = values.map((v, i) => ({ i, v }))
  const lastIdx = values.findLastIndex(v => v != null)
  if (values.filter(v => v != null).length < 2) return <div className="h-9" aria-hidden />
  return (
    <div className="h-9 w-full" aria-hidden>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 160, height: 36 }}>
        <AreaChart data={rows} margin={{ top: 5, right: 5, bottom: 1, left: 1 }}>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.26} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={zero ? [0, "dataMax"] : ["dataMin", "dataMax"]} />
          <Area dataKey="v" type="monotone" stroke="var(--chart-1)" strokeWidth={1.75} fill={`url(#${id})`} connectNulls isAnimationActive={false}
            dot={p => (p.index === lastIdx
              ? <circle key="end" cx={p.cx} cy={p.cy} r={3} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={1.5} />
              : <g key={p.index} />)} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
