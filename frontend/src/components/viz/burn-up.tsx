import { Area, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts"
import { ChartContainer } from "@/components/ui/chart"
import { pace } from "@/components/panels/seats"
import { fmt } from "@/lib/format"
import type { Limit } from "@/lib/types"
import { useChartLib } from "@/lib/chart-lib"
import { Plot } from "@/components/charts/plot"

const HOUR = 3600e3
const WINDOW_MS: Record<string, number> = { "5h": 5 * HOUR }
const WEEK_MS = 7 * 24 * HOUR
const NEAR_LIMIT = 90

const when = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
const tick = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric" })
const tickHour = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

const limitLabel = (kind: string) => (kind === "5h" ? "5-hour window" : kind === "7d" ? "Weekly, all models" : `Weekly, ${kind}`)

type Row = { t: number; used?: number | null; projected?: number | null; estimated?: number | null }

/**
 * A limit's window as a burn-up: readings so far, the straight line from here to the reset at the
 * same rate (dashed), and the limit at the top. Where the dashed line meets the top is when it runs out.
 */
export function BurnUp({ l, samples, now }: { l: Limit; samples: [number, number][]; now: number }) {
  const lib = useChartLib()
  const len = WINDOW_MS[l.kind] ?? WEEK_MS
  const reset = l.resets_at ?? now + len
  const start = reset - len
  const p = pace(l, now)
  const inWindow = samples.filter(([t]) => t >= start && t <= now)
  const firstReading = inWindow[0] ?? [now, l.percent]
  const rows: Row[] = []
  if (firstReading[0] - start > len * 0.02) rows.push({ t: start, estimated: 0 }, { t: firstReading[0], estimated: firstReading[1] })
  rows.push(...inWindow.map(([t, v]) => ({ t, used: v })))
  rows.push({ t: now, used: l.percent, projected: l.percent })
  const runsOutAt = p?.runsOutIn != null && now + p.runsOutIn < reset ? now + p.runsOutIn : null
  const atReset = p?.projected ?? null
  if (runsOutAt) rows.push({ t: runsOutAt, projected: 100 })
  else if (atReset != null) rows.push({ t: reset, projected: Math.min(atReset, 100) })
  const tone = l.percent >= 100 || runsOutAt ? "critical" : l.percent >= 70 ? "warning" : "good"
  const color = `var(--${tone === "good" ? "chart-2" : tone})`
  const verdict = l.percent >= 100 ? "Used up" : runsOutAt ? `Runs out ${when.format(runsOutAt)}` : atReset != null ? `${fmt.pct100(atReset)} at reset` : "Too early to tell"
  const span = len <= 6 * HOUR ? tickHour : tick
  return (
    <figure className="grid min-w-0 gap-1">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="truncate text-xs text-muted-foreground">{limitLabel(l.kind)}</span>
        <b className="numeric text-base font-bold tracking-tight">{fmt.pct100(l.percent)}</b>
      </figcaption>
      {lib !== "recharts" ? (
        <div role="img" aria-label={`${limitLabel(l.kind)}: ${fmt.pct100(l.percent)} used. ${verdict}. Resets ${when.format(reset)}.`}>
          <Plot lib={lib} height={48} spec={{
            x: rows.map(r => r.t), xDomain: [start, reset], bare: true, y: { min: 0, max: 100 }, fmt: v => fmt.pct100(v),
            series: [
              { key: "estimated", label: "Before readings", color: "var(--muted-foreground)", values: rows.map(r => r.estimated ?? null), kind: "line", width: 1.25, dash: [1, 4] },
              { key: "used", label: "Used", color, values: rows.map(r => r.used ?? null), kind: "area", fill: 0.25 },
              { key: "projected", label: "At this pace", color, values: rows.map(r => r.projected ?? null), kind: "line", width: 1.75, dash: [5, 4] },
            ],
            refs: [{ y: 100, dash: true }, { y: NEAR_LIMIT, color: "var(--border)" }, { x: now }],
            dots: [{ x: now, y: l.percent, color }, ...(runsOutAt ? [{ x: runsOutAt, y: 100, color: "var(--critical)" }] : [])],
          }} />
        </div>
      ) : (
      <ChartContainer config={{ used: { label: "Used", color }, projected: { label: "At this pace", color } }} className="aspect-auto h-12 w-full"
        role="img" aria-label={`${limitLabel(l.kind)}: ${fmt.pct100(l.percent)} used. ${verdict}. Resets ${when.format(reset)}. A dotted line marks use before readings began, assumed to start from zero.`}>
        <ComposedChart data={rows} margin={{ top: 4, right: 4, bottom: 2, left: 4 }}>
          <defs>
            <linearGradient id={`bu-${l.kind}-${Math.round(start)}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.3} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" type="number" domain={[start, reset]} scale="time" hide />
          <YAxis domain={[0, 100]} hide />
          <ReferenceLine y={100} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeWidth={1} />
          <ReferenceLine y={NEAR_LIMIT} stroke="var(--border)" strokeWidth={1} />
          <ReferenceLine x={now} stroke="var(--muted-foreground)" strokeWidth={1} />
          <Line dataKey="estimated" type="linear" stroke="var(--muted-foreground)" strokeWidth={1.25} strokeDasharray="1 4" strokeLinecap="round"
            isAnimationActive={false} connectNulls dot={false} activeDot={false} />
          <Area dataKey="used" type="linear" stroke={color} strokeWidth={2} fill={`url(#bu-${l.kind}-${Math.round(start)})`} isAnimationActive={false}
            connectNulls dot={false} activeDot={false} />
          <Line dataKey="projected" type="linear" stroke={color} strokeWidth={1.75} strokeDasharray="5 4" isAnimationActive={false}
            connectNulls dot={false} activeDot={false} />
          <ReferenceDot x={now} y={l.percent} r={3} fill={color} stroke="var(--card)" strokeWidth={1.5} />
          {runsOutAt && <ReferenceDot x={runsOutAt} y={100} r={3} fill="var(--critical)" stroke="var(--card)" strokeWidth={2} />}
        </ComposedChart>
      </ChartContainer>
      )}
      <p className="grid text-xs leading-snug" title={`Window ${span.format(start)} to ${span.format(reset)}`}>
        <span className={tone === "critical" ? "truncate font-semibold text-critical" : "truncate text-foreground"}>{verdict}</span>
        <span className="truncate text-muted-foreground">Resets {when.format(reset)}</span>
      </p>
    </figure>
  )
}
