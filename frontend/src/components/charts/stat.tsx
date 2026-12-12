import { ArrowDownRight, ArrowUpRight } from "lucide-react"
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

export type Delta = { dir: "up" | "down" | "new"; text: string; title: string } | null

/** Change against the previous period, in ink: whether it is good news depends on the reader. */
export function DeltaBadge({ delta }: { delta: Delta }) {
  if (!delta) return null
  const Icon = delta.dir === "up" ? ArrowUpRight : delta.dir === "down" ? ArrowDownRight : null
  return (
    <span title={delta.title} className="numeric inline-flex items-center gap-0.5 font-semibold text-foreground">
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {Icon && <span className="sr-only">{delta.dir === "up" ? "up" : "down"}</span>}
      {delta.text}
    </span>
  )
}

export function StatTile({ label, value, delta, sub, spark, zero }: {
  label: string
  value: string | null
  delta: Delta
  sub?: string
  spark: (number | null)[]
  zero?: boolean
}) {
  return (
    <div className="flex min-h-32 flex-col bg-card px-3.5 py-3">
      <span className="truncate text-[13px] text-muted-foreground">{label}</span>
      {value == null
        ? <span className="mt-1.5 mb-1 h-6 w-2/3 animate-pulse rounded-md bg-muted" />
        : <span className="mt-0.5 text-[1.75rem] leading-tight font-bold tracking-tight">{value}</span>}
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
        <DeltaBadge delta={delta} />
        {sub && <span className="numeric">{sub}</span>}
      </span>
      <div className="mt-auto pt-2">
        <Sparkline values={spark} zero={zero} />
      </div>
    </div>
  )
}
