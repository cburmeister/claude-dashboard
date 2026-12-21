import { BurnUp } from "@/components/viz/burn-up"
import { ChartCard, Empty } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import { useNow } from "@/lib/use-dashboard"
import type { Dashboard, Seat } from "@/lib/types"

const sinceFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

/** The sessions with a response in the last ten minutes. */
export function RunningNow({ d }: { d: Dashboard }) {
  const live = (d.deep?.timeline.sessions ?? []).filter(s => s.live).sort((a, b) => b.last - a.last)
  return (
    <ChartCard title="Running now" figure={live.length || undefined} description="Sessions with a response in the last ten minutes">
      {!live.length ? <Empty>Nothing is running</Empty> : (
        <ul className="grid max-h-48 content-start gap-2 overflow-y-auto pr-1">
          {live.map(s => (
            <li key={s.session_id} className="grid min-w-0 gap-px">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <i className="size-1.5 shrink-0 rounded-full bg-good" aria-hidden />
                <span className="truncate" title={s.title ?? ""}>{s.title || s.session_id.slice(0, 8)}</span>
                <span className="numeric ml-auto shrink-0 font-normal text-muted-foreground">{fmt.usd(s.cost)}</span>
              </span>
              <span className="truncate pl-3 text-xs text-muted-foreground">
                {s.project}{s.seat ? ` · seat ${s.seat}` : ""} · since {sinceFmt.format(s.spans.at(-1)?.[0] ?? s.first)} · replied {fmt.ago(s.last)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  )
}

/** One seat's limits as burn-ups, and its extra usage this month. */
export function SeatLimits({ d, seat }: { d: Dashboard; seat: Seat }) {
  const now = useNow(30_000)
  const x = seat.extra
  if (seat.same_as) {
    return (
      <ChartCard title={`Seat ${seat.n}`} figure={`same account as seat ${seat.same_as}`}
        description={[seat.email, seat.role].filter(Boolean).join(" · ")}>
        <Empty>
          <span>
            Seat {seat.n} is signed in as the same account as seat {seat.same_as}, so it has no quota of its own.
            Sign it in as the other account: <code className="font-mono text-foreground">claude-account login {seat.n}</code>
          </span>
        </Empty>
      </ChartCard>
    )
  }
  return (
    <ChartCard title={`Seat ${seat.n}${seat.n === 1 ? " · home" : ""}`} figure={seat.updated ? `read ${fmt.ago(seat.updated)}` : undefined}
      description={[seat.email, seat.role].filter(Boolean).join(" · ")}>
      <div className="grid grid-cols-3 gap-3">
        {seat.limits.map(l => <BurnUp key={l.kind} l={l} now={now} samples={d.seats.samples[String(seat.n)]?.[l.kind] ?? []} />)}
      </div>
      {x && (
        <div className="mt-auto grid gap-1 pt-2 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-muted-foreground">Extra usage this month</span>
            <span className="numeric"><b className="font-semibold">{fmt.usd2(x.used)}</b><span className="text-muted-foreground">{x.limit ? ` of ${fmt.usd2(x.limit)}` : " spent, no cap"}</span></span>
          </div>
          {x.limit ? (
            <div className="h-1 overflow-hidden rounded-full bg-track">
              <div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.min(100, (100 * x.used) / x.limit)}%` }} />
            </div>
          ) : null}
        </div>
      )}
    </ChartCard>
  )
}

export function NoSeats() {
  return <ChartCard title="Limits"><Empty>No quota readings yet. They appear once Claude Code's status line or claude-usage writes its cache.</Empty></ChartCard>
}
