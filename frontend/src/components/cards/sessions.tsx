import { useState } from "react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { ChartCard, DataTable, Empty } from "@/components/charts/kit"
import { Concurrency, peakLabel, useConcurrency } from "@/components/viz/concurrency"
import { fmt } from "@/lib/format"
import type { Dashboard, TimelineSession } from "@/lib/types"

const copy = (id: string) => {
  const cmd = `claude --resume ${id}`
  if (!navigator.clipboard) return toast(cmd)
  navigator.clipboard.writeText(cmd).then(() => toast.success("Copied", { description: cmd }), () => toast.error("Could not copy", { description: `Run: ${cmd}` }))
}

const TOP_SESSIONS = 25
const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })

/** The costliest sessions in range, ranked: what each was, what it cost, how long the agent worked, and when it last ran. */
export function CostliestSessions({ d }: { d: Dashboard }) {
  const [hover, setHover] = useState<{ s: TimelineSession; x: number; y: number } | null>(null)
  const all = d.deep?.timeline.sessions ?? []
  const top = [...all].sort((a, b) => b.cost - a.cost).slice(0, TOP_SESSIONS)
  const max = Math.max(1, ...top.map(s => s.cost))
  return (
    <ChartCard title="Costliest sessions" figure={top.length ? `top ${top.length} of ${fmt.int(d.kpis.sessions)}` : undefined}
      description="Select a session to copy its resume command">
      {!top.length ? <Empty>No sessions in this range</Empty> : (
        <div className="relative min-h-56 flex-1" onPointerLeave={() => setHover(null)}>
          <div className="absolute inset-0 overflow-y-auto pr-1">
            <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_minmax(64px,22%)_3.5rem_3.5rem_4.5rem] gap-x-3 bg-card pb-1 text-[11px] text-muted-foreground">
              <span>Session</span><span>Cost</span><span /><span className="text-right">Agent</span><span className="text-right">Last active</span>
            </div>
            <ul>
              {top.map(s => (
                <li key={s.session_id}>
                  <button type="button" onClick={() => copy(s.session_id)}
                    aria-label={`${s.title || s.session_id.slice(0, 8)}, ${s.project}, ${fmt.usd(s.cost)}. Copy the resume command.`}
                    onPointerMove={e => setHover({ s, x: e.clientX, y: e.clientY })}
                    onFocus={e => { const r = e.currentTarget.getBoundingClientRect(); setHover({ s, x: r.left + 40, y: r.bottom }) }}
                    onBlur={() => setHover(null)}
                    className={cn("grid h-7 w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(64px,22%)_3.5rem_3.5rem_4.5rem] items-center gap-x-3 rounded-sm text-left text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
                      hover?.s.session_id === s.session_id && "bg-accent")}>
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      {s.live && <i className="size-1.5 shrink-0 self-center rounded-full bg-good" title="Running now" />}
                      <span className="truncate font-medium">{s.title || s.session_id.slice(0, 8)}</span>
                      <span className="truncate text-muted-foreground">{s.project}</span>
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-track"><b className="block h-full rounded-full bg-chart-1" style={{ width: `${(100 * s.cost) / max}%` }} /></span>
                    <span className="numeric text-right font-semibold">{fmt.usd(s.cost)}</span>
                    <span className="numeric text-right text-muted-foreground">{s.busy ? fmt.dur(s.busy) : "–"}</span>
                    <span className="numeric text-right text-muted-foreground">{s.live ? "running" : fmt.ago(s.last)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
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
        </div>
      )}
    </ChartCard>
  )
}

export function ConcurrencyCard({ d }: { d: Dashboard }) {
  const tl = d.deep?.timeline
  const c = useConcurrency(tl?.sessions ?? [], d.start, d.now, tl?.slot ?? 3600e3)
  return (
    <ChartCard title="Sessions at once" figure={c.peak.c ? `peak ${c.peak.c} · avg ${c.avg.toFixed(1)}` : undefined}
      description={c.peak.c ? `Peak on ${peakLabel(c.peak.t)}; average while any ran` : "Sessions active in each slot"}>
      {!c.peak.c ? <Empty>No sessions in this range</Empty> : <Concurrency rows={c.rows} peak={c.peak} start={d.start} end={d.now} />}
    </ChartCard>
  )
}

export function SessionsTable({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="Sessions" figure={fmt.int(d.tables.sessions.length)} description="Most recent first. Select a session to copy its resume command">
      <DataTable rows={d.tables.sessions} rowKey={r => r.session_id} sortKey="last" onRow={r => copy(r.session_id)}
        columns={[
          { key: "title", label: "Session", className: "max-w-72 truncate", sortValue: r => r.title ?? "", render: r => (
            <button type="button" className="max-w-full cursor-pointer truncate text-left font-medium" title={`Copy claude --resume ${r.session_id}`}>
              {r.title || r.session_id.slice(0, 8)}
            </button>) },
          { key: "project", label: "Project", className: "max-w-40 truncate", sortValue: r => r.project, render: r => r.project },
          { key: "last", label: "Last", sortValue: r => r.last, render: r => fmt.ago(r.last) },
          { key: "cost", label: "Cost", num: true, sortValue: r => r.cost, render: r => fmt.usd(r.cost) },
          { key: "busy", label: "Agent", num: true, sortValue: r => r.busy, render: r => fmt.dur(r.busy) },
          { key: "tools", label: "Tools", num: true, sortValue: r => r.tools, render: r => fmt.int(r.tools) },
          { key: "context", label: "Context", num: true, sortValue: r => r.context, render: r => fmt.compact(r.context) },
          { key: "account", label: "Seat", num: true, sortValue: r => r.account, render: r => (r.account ? String(r.account) : "?") },
          { key: "models", label: "Models", render: r => r.models.join(" + ") },
        ]} />
    </ChartCard>
  )
}
