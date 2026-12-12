import { useId } from "react"
import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts"
import { useChartLib } from "@/lib/chart-lib"
import { Plot } from "@/components/charts/plot"

/** A trend line for a stat tile: a smooth line over a fading wash, the latest point marked, no axes. */
export function Sparkline({ values, zero = true }: { values: (number | null)[]; zero?: boolean }) {
  const id = "spark" + useId().replace(/[^a-zA-Z0-9]/g, "")
  const rows = values.map((v, i) => ({ i, v }))
  const lastIdx = values.findLastIndex(v => v != null)
  const lib = useChartLib()
  const known = values.filter((v): v is number => v != null)
  if (known.length < 2) return <div className="h-9" aria-hidden />
  if (lib !== "recharts") {
    return (
      <div className="h-9 w-full" aria-hidden>
        <Plot lib={lib} height={36} spec={{
          x: values.map((_, i) => i), time: false, bare: true, fmt: v => String(v),
          series: [{ key: "v", label: "", color: "var(--chart-1)", values, kind: "area", width: 1.75, fill: 0.15 }],
          y: zero ? { min: 0 } : { min: Math.min(...known), max: Math.max(...known) },
          dots: [{ x: lastIdx, y: values[lastIdx] ?? 0, color: "var(--chart-1)" }],
        }} />
      </div>
    )
  }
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
