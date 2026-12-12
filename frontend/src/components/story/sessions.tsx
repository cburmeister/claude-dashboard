import { toast } from "sonner"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DataTable, Empty } from "@/components/charts/kit"
import { Concurrency, SessionTimeline } from "@/components/viz/timeline"
import { fmt } from "@/lib/format"
import { useNow } from "@/lib/use-dashboard"
import type { Dashboard } from "@/lib/types"

/** When each session ran, how many ran at once, and the list to resume from. */
export function Sessions({ d }: { d: Dashboard }) {
  const now = useNow(60_000)
  const tl = d.deep?.timeline
  const copy = (id: string) => {
    const cmd = `claude --resume ${id}`
    if (!navigator.clipboard) return toast(cmd)
    navigator.clipboard.writeText(cmd).then(() => toast.success("Copied", { description: cmd }), () => toast.error("Could not copy", { description: `Run: ${cmd}` }))
  }
  return (
    <div className="grid gap-4">
      <Card className="gap-4">
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Every session, on the clock</CardTitle>
          <CardDescription className="text-[13px]">
            One band per project, one bar for each stretch a session was active. Bars that overlap ran at the same time. Select a bar to copy its resume command.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {!tl?.sessions.length ? <Empty>No sessions in this range</Empty> : (
            <>
              <SessionTimeline sessions={tl.sessions} start={d.start} end={d.now} now={now} />
              <Concurrency sessions={tl.sessions} start={d.start} end={d.now} slot={tl.slot} />
            </>
          )}
        </CardContent>
      </Card>
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Sessions</CardTitle>
          <CardDescription className="text-[13px]">Most recent first. Select a session to copy its resume command.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable rows={d.tables.sessions} rowKey={r => r.session_id} sortKey="last" onRow={r => copy(r.session_id)}
            columns={[
              { key: "title", label: "Session", className: "max-w-90 truncate", sortValue: r => r.title ?? "", render: r => (
                <button type="button" className="max-w-full cursor-pointer truncate text-left font-medium" title={`Copy claude --resume ${r.session_id}`}>
                  {r.title || r.session_id.slice(0, 8)}
                </button>) },
              { key: "project", label: "Project", sortValue: r => r.project, render: r => r.project },
              { key: "account", label: "Seat", sortValue: r => r.account, render: r => (r.account ? String(r.account) : "?") },
              { key: "last", label: "Last active", sortValue: r => r.last, render: r => fmt.ago(r.last) },
              { key: "busy", label: "Agent time", num: true, sortValue: r => r.busy, render: r => fmt.dur(r.busy) },
              { key: "cost", label: "Cost", num: true, sortValue: r => r.cost, render: r => fmt.usd(r.cost) },
              { key: "tools", label: "Tool calls", num: true, sortValue: r => r.tools, render: r => fmt.int(r.tools) },
              { key: "context", label: "Peak context", num: true, sortValue: r => r.context, render: r => fmt.compact(r.context) },
              { key: "compactions", label: "Compactions", num: true, sortValue: r => r.compactions, render: r => fmt.int(r.compactions) },
              { key: "models", label: "Models", render: r => r.models.join(" + ") },
            ]} />
        </CardContent>
      </Card>
    </div>
  )
}

export function sessionsSummary(d: Dashboard) {
  const tl = d.deep?.timeline
  if (!tl?.sessions.length) return "No sessions in this range."
  const top = [...tl.sessions].sort((a, b) => b.cost - a.cost)[0]
  return `${fmt.int(d.kpis.sessions)} sessions. The costliest was ${top.title ? `“${top.title}”` : top.session_id.slice(0, 8)} in ${top.project} at ${fmt.usd(top.cost)}.`
}
