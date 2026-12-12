import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { BurnUp } from "@/components/viz/burn-up"
import { Empty } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import { useNow } from "@/lib/use-dashboard"
import type { Dashboard, TimelineSession } from "@/lib/types"

const sinceFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

/** The sessions with a response in the last ten minutes: what is working for you right now. */
function RunningNow({ sessions }: { sessions: TimelineSession[] }) {
  const live = sessions.filter(s => s.live).sort((a, b) => b.last - a.last)
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-sm font-semibold">Running now</CardTitle>
        <CardDescription className="text-[13px]">Sessions with a response in the last ten minutes.</CardDescription>
      </CardHeader>
      <CardContent>
        {!live.length ? <p className="text-[13px] text-muted-foreground">Nothing is running.</p> : (
          <ul className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-4">
            {live.map(s => {
              const spanStart = s.spans.at(-1)?.[0] ?? s.first
              return (
                <li key={s.session_id} className="grid min-w-0 gap-0.5">
                  <span className="flex items-center gap-2 text-[13px] font-semibold">
                    <i className="size-2 shrink-0 rounded-full bg-good" aria-hidden />
                    <span className="truncate" title={s.title ?? ""}>{s.title || s.session_id.slice(0, 8)}</span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {s.project}{s.seat ? ` · seat ${s.seat}` : ""} · since {sinceFmt.format(spanStart)} · {fmt.usd(s.cost)} · last reply {fmt.ago(s.last)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** Each seat's limits as burn-ups: where the window is, where use is heading, and when it runs out. */
function Limits({ d, now }: { d: Dashboard; now: number }) {
  const seats = d.seats.current
  if (!seats.length) return <Empty>No quota readings yet. They appear once Claude Code's status line or claude-usage writes its cache.</Empty>
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {seats.map(s => (
        <Card key={s.n} className="gap-4">
          <CardHeader>
            <CardTitle className="text-sm font-semibold">Seat {s.n}{s.n === 1 ? " · home" : ""}</CardTitle>
            <CardDescription className="text-[13px] break-all">
              {[s.email, s.role].filter(Boolean).join(" · ")}{s.updated ? ` · read ${fmt.ago(s.updated)}` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            <div className="grid gap-5 sm:grid-cols-3">
              {s.limits.map(l => <BurnUp key={l.kind} l={l} now={now} samples={d.seats.samples[String(s.n)]?.[l.kind] ?? []} />)}
            </div>
            {s.extra && (
              <div className="grid gap-1.5 border-t pt-4">
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="text-muted-foreground">Extra usage this month</span>
                  <span><b className="text-base font-bold">{fmt.usd2(s.extra.used)}</b>{s.extra.limit ? <span className="text-muted-foreground"> of {fmt.usd2(s.extra.limit)}</span> : <span className="text-muted-foreground"> spent, no cap</span>}</span>
                </div>
                {s.extra.limit ? (
                  <div className="h-1.5 overflow-hidden rounded-full bg-track">
                    <div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.min(100, (100 * s.extra.used) / s.extra.limit)}%` }} />
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function Now({ d }: { d: Dashboard }) {
  const now = useNow(30_000)
  return (
    <div className="grid gap-4">
      <RunningNow sessions={d.deep?.timeline.sessions ?? []} />
      <Limits d={d} now={now} />
      {d.seats.current.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-2"><i className="w-4 border-t-2 border-dotted border-muted-foreground" />Before the first reading, assumed to rise from zero</span>
          <span className="inline-flex items-center gap-2"><i className="w-4 border-t-2 border-dashed border-chart-2" />At the current pace, to the reset</span>
          <span className="inline-flex items-center gap-2"><i className="h-3 border-l border-muted-foreground" />Now</span>
        </p>
      )}
    </div>
  )
}

/** One sentence on the limits: the soonest to run out, or that none will. */
export function nowSummary(d: Dashboard, now: number) {
  const live = d.deep?.timeline.live.length ?? 0
  const risks = d.seats.current.flatMap(s => s.limits.map(l => ({ s, l })))
    .map(({ s, l }) => {
      const len = l.kind === "5h" ? 5 * 3600e3 : 7 * 86400e3
      if (!l.resets_at) return null
      const elapsed = now - (l.resets_at - len)
      if (elapsed <= 0 || l.percent <= 0) return null
      const rate = l.percent / elapsed
      const left = (100 - l.percent) / rate
      return l.percent < 100 && now + left < l.resets_at ? { s, l, left } : null
    })
    .filter((r): r is NonNullable<typeof r> => r != null)
    .sort((a, b) => a.left - b.left)
  const running = live ? `${live} ${live === 1 ? "session is" : "sessions are"} running.` : "Nothing is running."
  if (!risks.length) return `${running} No limit runs out before it resets at this pace.`
  const r = risks[0]
  const kind = r.l.kind === "5h" ? "5-hour window" : r.l.kind === "7d" ? "weekly limit" : `${r.l.kind} weekly limit`
  return `${running} Seat ${r.s.n}'s ${kind} runs out in ${fmt.dur(r.left)} at this pace${risks.length > 1 ? `, and ${risks.length - 1} more ${risks.length === 2 ? "limit runs" : "limits run"} out before reset` : ""}.`
}
