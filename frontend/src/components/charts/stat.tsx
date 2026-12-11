import { ArrowDownRight, ArrowUpRight } from "lucide-react"
import { useId } from "react"

const SPARK_H = 32

/** A trend line for a stat tile: the series hue with a fading wash, no axes. */
export function Sparkline({ values, zero = true }: { values: (number | null)[]; zero?: boolean }) {
  const id = useId()
  const nums = values.filter((v): v is number => v != null)
  if (nums.length < 2) return <svg className="h-8 w-full" aria-hidden />
  const max = Math.max(...nums)
  const min = zero ? Math.min(0, ...nums) : Math.min(...nums)
  const pts = values.map((v, i) => (v == null ? null : [(i / (values.length - 1)) * 100, SPARK_H - 2 - ((v - min) / (max - min || 1)) * (SPARK_H - 4)] as const))
  const drawn = pts.filter((p): p is readonly [number, number] => p != null)
  const line = drawn.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(" ")
  const area = `${line} L${drawn[drawn.length - 1][0]} ${SPARK_H} L${drawn[0][0]} ${SPARK_H} Z`
  return (
    <svg viewBox={`0 0 100 ${SPARK_H}`} preserveAspectRatio="none" className="h-8 w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22} />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}

export type Delta = { dir: "up" | "down" | "new"; text: string; title: string } | null

/** Change against the previous period. Neutral ink: more spend is not good or bad by itself. */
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
    <div className="flex min-h-36 flex-col bg-card px-4 py-3">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      {value == null
        ? <span className="mt-1.5 mb-1 h-7 w-2/3 animate-pulse rounded-md bg-muted" />
        : <span className="mt-1 text-[1.75rem] leading-tight font-semibold tracking-tight">{value}</span>}
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <DeltaBadge delta={delta} />
        {sub && <span className="numeric">{sub}</span>}
      </span>
      <div className="mt-auto pt-2">
        <Sparkline values={spark} zero={zero} />
      </div>
    </div>
  )
}
