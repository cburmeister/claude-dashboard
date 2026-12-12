import { ArrowRight, Gauge, FolderGit2, TrendingDown, TrendingUp, Wrench, Zap, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { pace } from "@/components/sections/seats"
import { dayLabel, fmt, RANGE_WORDS } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

type Tone = "critical" | "warning" | "info"
type Insight = { id: string; tone: Tone; icon: LucideIcon; title: string; detail: string; href: string }

const PACE_GAP = 0.1
const TOP_PROJECT_SHARE = 0.25
const FAILING_CALLS = 50
const FAILING_RATE = 0.1
const CACHE_DIP = 0.05
const MAX_INSIGHTS = 4
const MAX_QUOTA = 2
const ORDER: Record<Tone, number> = { critical: 0, warning: 1, info: 2 }

/** Plain-language findings worked out from the data, most urgent first. Each links to the section behind it. */
function findInsights(d: Dashboard, now: number): Insight[] {
  const out: Insight[] = []
  const words = RANGE_WORDS[d.range]

  const quota: (Insight & { soon: number })[] = []
  for (const s of d.seats.current) {
    for (const l of s.limits) {
      const limit = l.kind === "5h" ? "5-hour window" : l.kind === "7d" ? "weekly limit" : `${l.kind} weekly limit`
      const name = `Seat ${s.n}${s.n === 1 ? " (home)" : ""}: ${limit}`
      const resetsIn = l.resets_at ? l.resets_at - now : null
      if (l.percent >= 100) {
        quota.push({ id: `q-${s.n}-${l.kind}`, tone: "critical", icon: Gauge, href: "#seats", soon: 0,
          title: `${name} is used up`, detail: resetsIn ? `It resets in ${fmt.dur(resetsIn)}.` : "No reset time on record." })
        continue
      }
      const p = pace(l, now)
      if (p?.runsOutIn != null && resetsIn != null && p.runsOutIn < resetsIn) {
        quota.push({ id: `q-${s.n}-${l.kind}`, tone: p.runsOutIn < resetsIn / 2 ? "critical" : "warning", icon: Gauge, href: "#seats",
          soon: p.runsOutIn, title: `${name} runs out in ${fmt.dur(p.runsOutIn)}`,
          detail: `${fmt.pct100(l.percent)} used at this pace, ${fmt.dur(resetsIn - p.runsOutIn)} before it resets.` })
      }
    }
  }
  out.push(...quota.sort((a, b) => a.soon - b.soon).slice(0, MAX_QUOTA))

  const prev = d.previous_series?.cost
  if (prev?.length) {
    const nowIdx = d.x.findLastIndex(t => t <= d.now)
    const costAt = (i: number) => Object.values(d.series.cost_by_model).reduce((s, v) => s + (v[i] ?? 0), 0)
    let cur = 0, before = 0
    for (let i = 0; i <= nowIdx; i++) { cur += costAt(i); before += prev[i] ?? 0 }
    const ch = before ? (cur - before) / before : null
    if (ch != null && Math.abs(ch) >= PACE_GAP) {
      out.push({ id: "pace", tone: "info", icon: ch > 0 ? TrendingUp : TrendingDown, href: "#tokens",
        title: `Spend is running ${fmt.pct(Math.abs(ch))} ${ch > 0 ? "ahead of" : "behind"} the previous ${words}`,
        detail: `${fmt.usd(cur)} so far, against ${fmt.usd(before)} at the same point.` })
    }
  }

  const projects = d.breakdowns.projects
  const totalCost = projects.reduce((s, p) => s + p.cost, 0)
  const top = projects[0]
  if (top && totalCost && top.cost / totalCost >= TOP_PROJECT_SHARE) {
    out.push({ id: "project", tone: "info", icon: FolderGit2, href: "#activity",
      title: `${top.project} drove ${fmt.pct(top.cost / totalCost)} of spend`,
      detail: `${fmt.usd(top.cost)} across ${fmt.int(top.sessions)} sessions in the last ${words}.` })
  }

  const failing = [...d.breakdowns.tools, ...d.breakdowns.mcp.map(m => ({ ...m, label: `MCP server ${m.label}` }))]
    .filter(t => t.n >= FAILING_CALLS && t.errors / t.n >= FAILING_RATE)
    .sort((a, b) => b.errors / b.n - a.errors / a.n)[0]
  if (failing) {
    out.push({ id: "fail", tone: "warning", icon: Wrench, href: "#tools",
      title: `${failing.label.replace(/^mcp__/, "mcp:")} fails ${fmt.pct(failing.errors / failing.n)} of the time`,
      detail: `${fmt.int(failing.errors)} of ${fmt.int(failing.n)} calls failed in the last ${words}.` })
  }

  const overall = d.kpis.cache_hit
  const dips = d.x.map((t, i) => ({ t, v: d.series.cache_hit[i] })).filter((x): x is { t: number; v: number } => x.v != null)
  const low = dips.sort((a, b) => a.v - b.v)[0]
  if (overall != null && low && overall - low.v >= CACHE_DIP) {
    out.push({ id: "cache", tone: "warning", icon: Zap, href: "#tokens",
      title: `Cache hit rate fell to ${fmt.pct(low.v)} on ${dayLabel(low.t)}`,
      detail: `${fmt.pct(overall, 1)} across the range. Misses cost more per token.` })
  }

  return out.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]).slice(0, MAX_INSIGHTS)
}

const TONE_STYLE: Record<Tone, string> = {
  critical: "bg-critical/12 text-critical",
  warning: "bg-warning/18 text-[color-mix(in_oklch,var(--warning),var(--foreground)_35%)]",
  info: "bg-chart-1/12 text-chart-1",
}

export function Insights({ d, now }: { d: Dashboard; now: number }) {
  const items = findInsights(d, now)
  if (!items.length) return null
  return (
    <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4" role="list" aria-label="Insights">
      {items.map(it => (
        <Card key={it.id} role="listitem" className="gap-0 py-0">
          <a href={it.href} className="group flex h-full items-start gap-3 p-4 outline-none hover:bg-control-hover focus-visible:ring-3 focus-visible:ring-ring/50">
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", TONE_STYLE[it.tone])}>
              <it.icon className="size-4" aria-hidden />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-sm leading-snug font-semibold text-pretty">{it.title}</span>
              <span className="text-[13px] text-muted-foreground">{it.detail}</span>
            </span>
            <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
          </a>
        </Card>
      ))}
    </div>
  )
}
