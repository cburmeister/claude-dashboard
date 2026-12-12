import { useMemo } from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts"
import { cn } from "@/lib/utils"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer } from "@/components/ui/chart"
import { ChartCard, ChartTip, Empty, Legend, axisTick, type Fmt } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import { useNow } from "@/lib/use-dashboard"
import type { Dashboard, Limit, Seat } from "@/lib/types"

const HOUR = 3600e3
const WINDOW_MS: Record<string, number> = { "5h": 5 * HOUR }
const WEEK_MS = 7 * 24 * HOUR
const PACE_MIN_ELAPSED = 0.05
const NEAR_LIMIT = 90
const HIGH = 70

export const seatName = (n: number) => (n === 1 ? "Seat 1 · home" : `Seat ${n}`)
export const seatColor = (n: number) => `var(--chart-${Math.min(n, 8)})`
export const limitName = (kind: string) => (kind === "5h" ? "5-hour window" : kind === "7d" ? "Weekly, all models" : `Weekly, ${kind}`)

function status(p: number) {
  if (p >= NEAR_LIMIT) return { tone: "critical", word: "near limit" } as const
  if (p >= HIGH) return { tone: "warning", word: "high" } as const
  return { tone: "good", word: "ok" } as const
}

/**
 * Where the limit is heading if the rest of the window goes like the part so far:
 * the share of the window gone, the projected use at reset, and when the limit runs out if that comes first.
 */
export function pace(l: Limit, now: number) {
  if (!l.resets_at) return null
  const len = WINDOW_MS[l.kind] ?? WEEK_MS
  const elapsed = now - (l.resets_at - len)
  if (elapsed <= 0 || elapsed > len) return null
  const frac = elapsed / len
  if (frac < PACE_MIN_ELAPSED || l.percent <= 0) return { frac, projected: null, runsOutIn: null }
  const perMs = l.percent / elapsed
  const projected = l.percent + perMs * (l.resets_at - now)
  const runsOutIn = l.percent < 100 && projected > 100 ? (100 - l.percent) / perMs : null
  return { frac, projected, runsOutIn }
}

function StatusMark({ tone }: { tone: "good" | "warning" | "critical" }) {
  return (
    <i aria-hidden className={cn("inline-block size-2 shrink-0",
      tone === "good" && "rounded-full bg-good",
      tone === "warning" && "bg-warning [clip-path:polygon(50%_0,100%_100%,0_100%)]",
      tone === "critical" && "rounded-[1.5px] bg-critical")} />
  )
}

function PaceMeter({ l, now }: { l: Limit; now: number }) {
  const s = status(l.percent)
  const p = pace(l, now)
  const name = limitName(l.kind)
  const resets = l.resets_at ? (l.resets_at <= now ? "Reset" : `Resets in ${fmt.dur(l.resets_at - now)}`) : ""
  let forecast: React.ReactNode = null
  if (l.percent >= 100) forecast = <span className="text-foreground">Limit reached</span>
  else if (p?.runsOutIn != null) forecast = <span className="font-medium text-foreground">At this pace the limit runs out in {fmt.dur(p.runsOutIn)}</span>
  else if (p?.projected != null) forecast = <>At this pace, {fmt.pct100(p.projected)} at reset</>
  const fill = Math.min(100, Math.max(0, l.percent))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5">
      <span className="text-[13px] font-medium">{name}</span>
      <span className="numeric inline-flex items-baseline gap-2 text-xs whitespace-nowrap text-muted-foreground">
        <b className="text-sm font-semibold text-foreground">{fmt.pct100(l.percent)}</b>
        <span className="inline-flex items-center gap-1.5"><StatusMark tone={s.tone} />{s.word}</span>
      </span>
      <div className="relative col-span-2 py-1" role="meter" aria-valuenow={Math.round(fill)} aria-valuemin={0} aria-valuemax={100}
        aria-label={`${name}: ${fmt.pct100(l.percent)} used${p ? `, ${fmt.pct(p.frac)} of the window gone` : ""}`}>
        <div className="relative h-2 overflow-hidden rounded-full bg-track">
          <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none"
            style={{ width: `${fill}%`, background: `var(--${s.tone})` }} />
          <div className="absolute inset-y-0 w-[2px] bg-card" style={{ left: `calc(${HIGH}% - 1px)` }} />
          <div className="absolute inset-y-0 w-[2px] bg-card" style={{ left: `calc(${NEAR_LIMIT}% - 1px)` }} />
        </div>
        {p && (
          <div className="absolute inset-y-0 w-0 border-l-[1.5px] border-dashed border-muted-foreground" style={{ left: `${p.frac * 100}%` }}
            title={`${fmt.pct(p.frac)} of the window has gone`} />
        )}
      </div>
      <span className="col-span-2 -mt-0.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
        <span>{forecast}</span>
        <span className="numeric">{resets}</span>
      </span>
    </div>
  )
}

function ExtraMeter({ seat }: { seat: Seat }) {
  const e = seat.extra
  if (!e) return null
  const pct = e.limit ? Math.min(100, (100 * e.used) / e.limit) : 0
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5">
      <span className="text-[13px] font-medium">Extra usage this month</span>
      <span className="numeric text-xs whitespace-nowrap text-muted-foreground">
        <b className="text-sm font-semibold text-foreground">{fmt.usd2(e.used)}</b>{e.limit ? ` of ${fmt.usd2(e.limit)}` : " spent"}
      </span>
      <div className="col-span-2 py-1">
        <div className="h-2 overflow-hidden rounded-full bg-track" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}
          aria-label={`Extra usage: ${fmt.usd2(e.used)}${e.limit ? ` of ${fmt.usd2(e.limit)}` : ""}`}>
          {e.limit ? <div className="h-full rounded-full" style={{ width: `${pct}%`, background: seatColor(seat.n) }} /> : null}
        </div>
      </div>
      {!e.limit && <span className="col-span-2 -mt-0.5 text-xs text-muted-foreground">No cap set</span>}
    </div>
  )
}

function SeatCard({ seat, now }: { seat: Seat; now: number }) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="text-sm font-semibold">{seatName(seat.n)}</CardTitle>
        <CardDescription className="text-[13px] break-all">{[seat.email, seat.role].filter(Boolean).join(" · ")}</CardDescription>
        <CardAction className="text-xs text-muted-foreground">{seat.updated ? `Read ${fmt.ago(seat.updated)}` : "No reading yet"}</CardAction>
      </CardHeader>
      <CardContent className="grid gap-5">
        {seat.limits.map(l => <PaceMeter key={l.kind} l={l} now={now} />)}
        <ExtraMeter seat={seat} />
      </CardContent>
    </Card>
  )
}

type Line = { key: string; label: string; color: string; pts: [number, number][] }

/** Quota readings per seat as step lines: a reading holds until the next one. */
function QuotaHistory({ lines, fmt: f, yMax, xMin, now, refY }: { lines: Line[]; fmt: Fmt; yMax?: number; xMin: number; now: number; refY?: number }) {
  const rows = useMemo(() => {
    const xs = [...new Set(lines.flatMap(l => l.pts.map(p => p[0])))].sort((a, b) => a - b)
    const maps = lines.map(l => new Map(l.pts))
    return xs.map(t => Object.fromEntries([["t", t], ...lines.map((l, i) => [l.key, maps[i].get(t) ?? null])]))
  }, [lines])
  if (!rows.length) return <Empty className="min-h-40">Collecting. The history fills in while the dashboard runs.</Empty>
  const config = Object.fromEntries(lines.map(l => [l.key, { label: l.label, color: l.color }]))
  const first = Number(rows[0].t)
  return (
    <>
      <Legend line items={lines.map(l => ({ key: l.key, label: l.label, color: l.color }))} />
      <ChartContainer config={config} className="aspect-auto h-40 w-full">
        <LineChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={[Math.max(xMin, first - 60e3), now]} tickLine={false} axisLine={false}
            tickMargin={8} minTickGap={40} tick={axisTick}
            tickFormatter={t => new Date(Number(t)).toLocaleString(undefined, now - first > 2 * 86400e3 ? { month: "short", day: "numeric" } : { hour: "numeric", minute: "2-digit" })} />
          <YAxis width={44} tickLine={false} axisLine={false} tick={axisTick} domain={[0, yMax ?? "auto"]} tickFormatter={v => f(Number(v))} />
          {refY != null && (
            <ReferenceLine y={refY} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4"
              label={{ value: `Near limit ${refY}%`, position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 11 }} />
          )}
          <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--border)" }}
            content={p => p.active && <ChartTip active={p.active} payload={p.payload} title={fmt.when(Number(p.label))} fmt={f} order="natural"
              labels={Object.fromEntries(lines.map(l => [l.key, l.label]))} colors={Object.fromEntries(lines.map(l => [l.key, l.color]))} />} />
          {lines.map(l => (
            <Line key={l.key} dataKey={l.key} type="stepAfter" stroke={l.color} strokeWidth={2} dot={false} connectNulls isAnimationActive={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} />
          ))}
        </LineChart>
      </ChartContainer>
    </>
  )
}

export function Seats({ d }: { d: Dashboard }) {
  const now = useNow(30_000)
  const seats = d.seats.current
  const pct: Fmt = (v, full) => fmt.pct100(v, full ? 1 : 0)
  const kinds = [...new Set(Object.values(d.seats.samples).flatMap(k => Object.keys(k)))]
  const modelKinds = kinds.filter(k => k !== "5h" && k !== "7d")
  const linesFor = (pick: (k: string) => boolean, withKind: boolean): Line[] =>
    Object.entries(d.seats.samples).flatMap(([n, byKind]) => Object.entries(byKind).filter(([k]) => pick(k)).map(([k, pts]) => ({
      key: `s${n}_${k}`.replace(/\W/g, "_"),
      label: withKind ? `${seatName(+n)} · ${k}` : seatName(+n),
      color: seatColor(+n),
      pts,
    })))
  const extraLines: Line[] = Object.entries(d.seats.extra).map(([n, pts]) => ({
    key: `x${n}`, label: seatName(+n), color: seatColor(+n), pts: pts.map(p => [p[0], p[1]] as [number, number]),
  }))
  return (
    <div className="grid gap-4">
      {seats.length
        ? <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr))]">
            {seats.map(s => <SeatCard key={s.n} seat={s} now={now} />)}
          </div>
        : <Empty>No quota readings yet. They appear once Claude Code's status line or claude-usage writes its cache.</Empty>}
      {seats.length > 0 && (
        <p className="-mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          <i className="h-3 border-l-[1.5px] border-dashed border-muted-foreground" aria-hidden />
          The dashed mark is how much of the window has gone. A bar past it is using the limit faster than time passes.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="5-hour window used" description="Per seat. Resets every five hours.">
          <QuotaHistory lines={linesFor(k => k === "5h", false)} fmt={pct} yMax={100} xMin={d.start} now={d.now} refY={NEAR_LIMIT} />
        </ChartCard>
        <ChartCard title="Weekly limit used" description="Per seat, all models.">
          <QuotaHistory lines={linesFor(k => k === "7d", false)} fmt={pct} yMax={100} xMin={d.start} now={d.now} refY={NEAR_LIMIT} />
        </ChartCard>
        {modelKinds.length > 0 && (
          <ChartCard title="Model weekly limits" description="Per seat, for models with their own limit.">
            <QuotaHistory lines={linesFor(k => modelKinds.includes(k), true)} fmt={pct} yMax={100} xMin={d.start} now={d.now} refY={NEAR_LIMIT} />
          </ChartCard>
        )}
        <ChartCard title="Extra usage spent this month" description="Billed beyond the plan, per seat.">
          <QuotaHistory lines={extraLines} fmt={(v, full) => (full ? fmt.usd2(v) : fmt.usd(v))} xMin={d.start} now={d.now} />
        </ChartCard>
      </div>
    </div>
  )
}

/** Every limit on one strip: use, the share of the window gone, and the forecast. The top of the page, because a limit is the one thing that stops work. */
export function QuotaTicker({ d }: { d: Dashboard }) {
  const now = useNow(30_000)
  const cells = d.seats.current.flatMap(s => s.limits.map(l => ({ s, l })))
  const extra = d.seats.current.filter(s => s.extra)
  if (!cells.length) return null
  const extraUsed = extra.reduce((t, s) => t + (s.extra?.used ?? 0), 0)
  const cap = extra.find(s => s.extra?.limit)
  return (
    <div className="@container overflow-hidden rounded-lg border bg-card">
      <ul className="grid grid-cols-2 @[720px]:grid-cols-4 @[1200px]:grid-flow-col @[1200px]:auto-cols-fr @[1200px]:grid-cols-none *:shadow-[1px_0_0_var(--border),0_1px_0_var(--border)]" aria-label="Plan limits">
        {cells.map(({ s, l }) => {
          const st = status(l.percent)
          const p = pace(l, now)
          const limit = l.kind === "5h" ? "5-hour" : l.kind === "7d" ? "weekly" : `${l.kind} weekly`
          const runsOut = p?.runsOutIn != null && l.resets_at != null && p.runsOutIn < l.resets_at - now
          const note = l.percent >= 100 ? "used up" : runsOut ? `runs out in ${fmt.dur(p.runsOutIn)}` : p?.projected != null ? `${fmt.pct100(p.projected)} at reset` : l.resets_at ? `resets in ${fmt.dur(l.resets_at - now)}` : ""
          return (
            <li key={`${s.n}-${l.kind}`} className="bg-card px-3.5 py-2.5">
              <div className="truncate text-[13px] text-muted-foreground">Seat {s.n} · {limit}</div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <b className="text-xl font-bold">{fmt.pct100(l.percent)}</b>
                <span className={cn("truncate text-xs font-semibold", runsOut || l.percent >= 100 ? "text-critical" : "text-muted-foreground")}>{note}</span>
              </div>
              <div className="relative mt-1.5 h-1.5 rounded-full bg-track" role="meter" aria-valuenow={Math.round(Math.min(100, l.percent))} aria-valuemin={0} aria-valuemax={100}
                aria-label={`Seat ${s.n} ${limit}: ${fmt.pct100(l.percent)} used, ${note}`}>
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, l.percent)}%`, background: `var(--${st.tone})` }} />
                {p && <div className="absolute -inset-y-1 w-0 border-l-[1.5px] border-foreground/70" style={{ left: `${p.frac * 100}%` }} title={`${fmt.pct(p.frac)} of the window has gone`} />}
              </div>
            </li>
          )
        })}
        {extra.length > 0 && (
          <li className="bg-card px-3.5 py-2.5">
            <div className="truncate text-[13px] text-muted-foreground">Extra usage this month</div>
            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <b className="text-xl font-bold">{fmt.usd2(extraUsed)}</b>
              <span className="truncate text-xs text-muted-foreground">{cap?.extra?.limit ? `seat ${cap.n} cap ${fmt.usd(cap.extra.limit)}` : "no cap"}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-track">
              {cap?.extra?.limit ? <div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.min(100, (100 * (cap.extra.used)) / cap.extra.limit)}%` }} /> : null}
            </div>
          </li>
        )}
      </ul>
    </div>
  )
}
