import { ChartCard, Empty, RankList } from "@/components/charts/kit"
import { modelColor } from "@/components/panels/tokens"
import { seatColor } from "@/components/panels/seats"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

type Part = { label: string; value: number; color: string }

/** A whole split into parts as one thin bar, with each part's share and amount in the key below. */
function SplitBar({ title, parts }: { title: string; parts: Part[] }) {
  const total = parts.reduce((t, p) => t + p.value, 0)
  if (!total) return null
  return (
    <div className="grid gap-1.5">
      <span className="text-xs text-muted-foreground">{title}</span>
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`${title}: ${parts.map(p => `${p.label} ${fmt.pct(p.value / total)}`).join(", ")}`}>
        {parts.filter(p => p.value > 0).map(p => (
          <div key={p.label} title={`${p.label}: ${fmt.pct(p.value / total, 1)}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      <div className="numeric flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {parts.map(p => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <i className="size-2 rounded-[2px]" style={{ background: p.color }} />{p.label} <b className="font-semibold text-foreground">{fmt.pct(p.value / total)}</b> {fmt.usd(p.value)}
          </span>
        ))}
      </div>
    </div>
  )
}

export function SplitCard({ d }: { d: Dashboard }) {
  const models = d.breakdowns.models.map(m => ({ label: m.model, value: m.cost, color: modelColor(m.model) }))
  const seats = (d.breakdowns.accounts ?? []).map(a => ({ label: a.account ? `Seat ${a.account}` : "Unknown", value: a.cost, color: a.account ? seatColor(a.account) : "var(--chart-other)" }))
  return (
    <ChartCard title="Spend split" description="Share of API-equivalent cost">
      {!models.length ? <Empty>No spend in this range</Empty> : (
        <div className="grid gap-4">
          <SplitBar title="By model" parts={models} />
          <SplitBar title="By seat" parts={seats} />
        </div>
      )}
    </ChartCard>
  )
}

export function ProjectsCard({ d }: { d: Dashboard }) {
  const p = d.breakdowns.projects
  return (
    <ChartCard title="Projects" figure={fmt.int(p.length)} description="By cost; the note is sessions and agent time">
      <RankList fmt={fmt.usd} rows={p.map(r => ({ label: r.project, n: r.cost, note: `${r.sessions} · ${fmt.hours(r.busy_hours)}` }))} />
    </ChartCard>
  )
}
