import { useMemo, useState } from "react"
import { toast } from "sonner"
import { Area, AreaChart, CartesianGrid, ReferenceDot, Tooltip, XAxis, YAxis } from "recharts"
import { cn } from "@/lib/utils"
import { ChartContainer } from "@/components/ui/chart"
import { segmented } from "@/components/controls"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { modelColor } from "@/components/panels/tokens"
import { fmt } from "@/lib/format"
import type { TimelineSession } from "@/lib/types"

const TOP_PROJECTS = 8
const LANE_H = 10
const LANE_GAP = 3
const DAY = 86_400_000

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" })
const dayNumFmt = new Intl.DateTimeFormat(undefined, { day: "numeric" })
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" })
const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
const seatColor = (n: number | null) => (n ? `var(--chart-${Math.min(n, 8)})` : "var(--chart-other)")

type ColorBy = "model" | "seat"
type Placed = TimelineSession & { lane: number }

/** Pack sessions into lanes so no two overlapping sessions share one. */
function packLanes(sessions: TimelineSession[]): { placed: Placed[]; lanes: number } {
  const ends: number[] = []
  const placed = [...sessions].sort((a, b) => a.first - b.first).map(s => {
    const start = s.spans[0]?.[0] ?? s.first
    const end = s.spans.at(-1)?.[1] ?? s.last
    let lane = ends.findIndex(e => e <= start)
    if (lane < 0) {
      lane = ends.length
      ends.push(end)
    } else ends[lane] = end
    return { ...s, lane }
  })
  return { placed, lanes: Math.max(1, ends.length) }
}

function ticks(start: number, end: number) {
  const span = end - start
  const out: { t: number; label: string; short: string }[] = []
  if (span <= 1.5 * DAY) {
    const step = 3 * 3600e3
    for (let t = Math.ceil(start / step) * step; t < end; t += step) out.push({ t, label: hourFmt.format(t), short: hourFmt.format(t) })
  } else {
    const d = new Date(start)
    d.setHours(0, 0, 0, 0)
    const every = span > 45 * DAY ? 14 : span > 10 * DAY ? 3 : 1
    for (let t = d.getTime() + DAY; t < end; t += every * DAY) out.push({ t, label: dayFmt.format(t), short: dayNumFmt.format(t) })
  }
  return out
}

/**
 * Every session in the range as bars on a clock: one band per project, a bar for each stretch the
 * session was active. Overlapping bars are sessions running at the same time.
 */
export function SessionTimeline({ sessions, start, end, now }: { sessions: TimelineSession[]; start: number; end: number; now: number }) {
  const [colorBy, setColorBy] = useState<ColorBy>("model")
  const [hover, setHover] = useState<{ s: TimelineSession; x: number; y: number } | null>(null)
  const groups = useMemo(() => {
    const byProject = new Map<string, TimelineSession[]>()
    for (const s of sessions) {
      const k = s.project || "Unknown"
      byProject.set(k, [...(byProject.get(k) ?? []), s])
    }
    const ranked = [...byProject.entries()].sort((a, b) => b[1].reduce((t, s) => t + s.cost, 0) - a[1].reduce((t, s) => t + s.cost, 0))
    const top = ranked.slice(0, TOP_PROJECTS)
    const rest = ranked.slice(TOP_PROJECTS).flatMap(([, v]) => v)
    if (rest.length) top.push([`${ranked.length - TOP_PROJECTS} more projects`, rest])
    return top.map(([name, list]) => ({ name, cost: list.reduce((t, s) => t + s.cost, 0), n: list.length, ...packLanes(list) }))
  }, [sessions])
  const x = (t: number) => `${(100 * (Math.min(Math.max(t, start), end) - start)) / (end - start)}%`
  const w = (a: number, b: number) => `max(3px, ${(100 * (Math.min(b, end) - Math.max(a, start))) / (end - start)}%)`
  const color = (s: TimelineSession) => (colorBy === "seat" ? seatColor(s.seat) : s.models[0] ? modelColor(s.models[0]) : "var(--chart-other)")
  const copy = (s: TimelineSession) => {
    const cmd = `claude --resume ${s.session_id}`
    navigator.clipboard?.writeText(cmd).then(() => toast.success("Copied", { description: cmd }), () => toast(cmd))
  }
  const legend = colorBy === "seat"
    ? [...new Set(sessions.map(s => s.seat))].sort().map(n => ({ k: String(n), label: n ? `Seat ${n}` : "Unknown", c: seatColor(n) }))
    : [...new Set(sessions.map(s => s.models[0]).filter(Boolean))].map(m => ({ k: m, label: m, c: modelColor(m) }))
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
          {legend.map(l => <span key={l.k} className="inline-flex items-center gap-2"><i className="size-2.5 rounded-[3px]" style={{ background: l.c }} />{l.label}</span>)}
          <span className="inline-flex items-center gap-2"><i className="size-2.5 rounded-[3px] ring-1 ring-foreground ring-offset-1 ring-offset-card" />Running now</span>
        </div>
        <ToggleGroup size="sm" spacing={0.5} aria-label="Color by" value={[colorBy]} onValueChange={v => v[0] && setColorBy(v[0] as ColorBy)} className={cn(segmented.group, "ml-auto")}>
          <ToggleGroupItem value="model" className={segmented.item}>Model</ToggleGroupItem>
          <ToggleGroupItem value="seat" className={segmented.item}>Seat</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="relative" onPointerLeave={() => setHover(null)}>
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(120px,180px)_1fr] sm:gap-x-4">
          <div className="max-sm:hidden" />
          <div className="relative h-5 text-[11px] text-muted-foreground">
            {ticks(start, end).map(t => (
              <span key={t.t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: x(t.t) }}>
                <span className="max-sm:hidden">{t.label}</span><span className="sm:hidden">{t.short}</span>
              </span>
            ))}
          </div>
          {groups.map(g => (
            <div key={g.name} className="contents">
              <div className="flex min-w-0 items-baseline justify-between gap-3 border-t pt-2 sm:block sm:py-2 sm:pr-2">
                <div className="truncate text-[13px] font-medium" title={g.name}>{g.name}</div>
                <div className="shrink-0 text-xs text-muted-foreground">{fmt.usd(g.cost)} · {g.n} {g.n === 1 ? "session" : "sessions"}</div>
              </div>
              <div className="relative py-2 sm:border-t" style={{ height: 16 + g.lanes * (LANE_H + LANE_GAP) }}>
                {ticks(start, end).map(t => <i key={t.t} className="absolute inset-y-0 w-px bg-border/60" style={{ left: x(t.t) }} />)}
                <i className="absolute inset-y-0 w-px bg-foreground/40" style={{ left: x(now) }} />
                {g.placed.map(s => s.spans.map(([a, b]) => (
                  <button key={`${s.session_id}-${a}`} type="button" aria-label={`${s.title || s.session_id.slice(0, 8)}, ${fmt.usd(s.cost)}. Copy the resume command.`}
                    onClick={() => copy(s)}
                    onPointerMove={e => setHover({ s, x: e.clientX, y: e.clientY })}
                    onFocus={e => { const r = e.currentTarget.getBoundingClientRect(); setHover({ s, x: r.left, y: r.bottom }) }}
                    onBlur={() => setHover(null)}
                    className={cn("absolute cursor-pointer rounded-[3px] transition-[filter] hover:brightness-125 focus-visible:outline-2 focus-visible:outline-ring",
                      s.live && "ring-1 ring-foreground ring-offset-1 ring-offset-card",
                      hover && hover.s.session_id !== s.session_id && "opacity-35")}
                    style={{ left: x(a), width: w(a, b), top: 8 + s.lane * (LANE_H + LANE_GAP), height: LANE_H, background: color(s) }} />
                )))}
              </div>
            </div>
          ))}
        </div>
        {hover && (
          <div className="pointer-events-none fixed z-50 max-w-80 rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-lg"
            style={{ left: Math.min(hover.x + 14, innerWidth - 330), top: hover.y + 14 }}>
            <div className="mb-1 text-[13px] font-semibold">{hover.s.title || hover.s.session_id.slice(0, 8)}</div>
            <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
              <span>Project</span><span className="text-foreground">{hover.s.project}{hover.s.branch && hover.s.branch !== "HEAD" ? ` · ${hover.s.branch}` : ""}</span>
              <span>Active</span><span className="text-foreground">{whenFmt.format(hover.s.first)} – {hover.s.live ? "now" : whenFmt.format(hover.s.last)}</span>
              <span>Cost</span><span className="text-foreground">{fmt.usd2(hover.s.cost)} · {fmt.compact(hover.s.output)} output</span>
              <span>Model</span><span className="text-foreground">{hover.s.models.join(" + ") || "–"}</span>
              {hover.s.seat != null && <><span>Seat</span><span className="text-foreground">Seat {hover.s.seat}</span></>}
              {!!hover.s.lines_added && <><span>Lines</span><span className="text-foreground">+{fmt.int(hover.s.lines_added)} −{fmt.int(hover.s.lines_removed)}</span></>}
              {hover.s.context != null && <><span>Peak context</span><span className="text-foreground">{fmt.compact(hover.s.context)}</span></>}
            </div>
            <div className="mt-1.5 text-muted-foreground">Select to copy its resume command.</div>
          </div>
        )}
      </div>
    </div>
  )
}

/** How many sessions were active at once, over the range, from the same stretches the timeline draws. */
export function Concurrency({ sessions, start, end, slot }: { sessions: TimelineSession[]; start: number; end: number; slot: number }) {
  const rows = useMemo(() => {
    const n = Math.max(1, Math.ceil((end - start) / slot))
    const counts = new Array<number>(n).fill(0)
    for (const s of sessions) {
      for (const [a, b] of s.spans) {
        for (let i = Math.max(0, Math.floor((a - start) / slot)); i < Math.min(n, Math.ceil((b - start) / slot)); i++) counts[i]++
      }
    }
    return counts.map((c, i) => ({ t: start + i * slot, c }))
  }, [sessions, start, end, slot])
  const peak = rows.reduce((m, r) => (r.c > m.c ? r : m), rows[0] ?? { t: start, c: 0 })
  const busy = rows.filter(r => r.c > 0)
  const avg = busy.length ? busy.reduce((t, r) => t + r.c, 0) / busy.length : 0
  return (
    <div className="grid gap-2">
      <p className="text-[13px] text-muted-foreground">
        Sessions running at once. Peak <b className="font-semibold text-foreground">{peak.c}</b> on {whenFmt.format(peak.t)}; {avg.toFixed(1)} on average while any was running.
      </p>
      <ChartContainer config={{ c: { label: "Sessions at once", color: "var(--chart-2)" } }} className="aspect-auto h-28 w-full">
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
          {peak.c > 0 && <ReferenceDot x={peak.t} y={peak.c} r={4} fill="var(--chart-2)" stroke="var(--card)" strokeWidth={2} />}
        </AreaChart>
      </ChartContainer>
    </div>
  )
}
