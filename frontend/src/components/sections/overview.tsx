import { Card } from "@/components/ui/card"
import { StatTile, type Delta } from "@/components/charts/stat"
import { fmt, RANGE_WORDS } from "@/lib/format"
import type { Dashboard, Kpis } from "@/lib/types"

const sumAt = (arrs: (number | null)[][]) => arrs[0].map((_, i) => arrs.reduce((s, a) => s + (a[i] ?? 0), 0))

type Tile = {
  key: keyof Kpis
  label: string
  f: (v: number | null) => string
  points?: boolean
  /** The direction that is good news, when there is one. */
  better?: "up" | "down"
  sub?: (k: Kpis) => string
  spark: (d: Dashboard) => (number | null)[]
}

const GROUPS: { title: string; tiles: Tile[] }[] = [
  {
    title: "Spend",
    tiles: [
      { key: "cost", label: "API-equivalent cost", f: fmt.usd, better: "down", spark: d => sumAt([...Object.values(d.series.cost_by_model), d.x.map(() => 0)]) },
      { key: "tokens", label: "Tokens", f: fmt.compact, spark: d => sumAt([d.series.tokens.input, d.series.tokens.output, d.series.tokens.cache_read, d.series.tokens.cache_write]) },
      { key: "output", label: "Output tokens", f: fmt.compact, spark: d => d.series.tokens.output },
      { key: "cache_hit", label: "Cache hit rate", f: v => fmt.pct(v, 1), points: true, better: "up", spark: d => d.series.cache_hit },
    ],
  },
  {
    title: "Work",
    tiles: [
      { key: "sessions", label: "Sessions", f: fmt.int, spark: d => d.series.sessions },
      { key: "prompts", label: "Prompts", f: fmt.int, spark: d => d.series.prompts },
      { key: "busy_hours", label: "Agent working time", f: fmt.hours, better: "up", spark: d => d.series.busy_hours },
      { key: "tool_calls", label: "Tool calls", f: fmt.compact, sub: k => fmt.pct(k.tool_error_rate, 1) + " failed", spark: d => sumAt([d.series.tool_calls, d.series.subagent_tool_calls]) },
    ],
  },
  {
    title: "Shipping",
    tiles: [
      { key: "prs_merged", label: "PRs merged", f: fmt.int, better: "up", sub: k => `${k.prs_opened} opened`, spark: d => sumAt([d.series.prs_merged_claude, d.series.prs_merged_other]) },
      { key: "ttm_median_h", label: "Median time to merge", f: fmt.hours, better: "down", sub: k => "ready to merge " + fmt.hours(k.ready_to_merge_median_h), spark: d => d.series.ttm_median_h },
      { key: "reviews_given", label: "Reviews given", f: fmt.int, better: "up", sub: k => "first review on mine " + fmt.hours(k.first_review_median_h), spark: d => d.series.reviews_given },
      { key: "artifacts", label: "Artifact publishes", f: fmt.int, better: "up", sub: k => `${k.artifacts_distinct} artifacts`, spark: d => sumAt([d.series.artifacts_new, d.series.artifacts_updated]) },
    ],
  },
]

function delta(t: Tile, cur: number | null, prev: number | null, words: string): Delta {
  if (cur == null || prev == null) return null
  const title = `Previous ${words}: ${t.f(prev)}${t.better ? ` · ${t.better === "up" ? "higher" : "lower"} is better` : ""}`
  const tone = (dir: "up" | "down", text: string) =>
    !t.better || text === "0%" || text === "0.0 pts" ? "neutral" : dir === t.better ? "good" : "bad"
  if (t.points) {
    const diff = (cur - prev) * 100
    const dir = diff >= 0 ? "up" : "down"
    const text = `${Math.abs(diff).toFixed(1)} pts`
    return { dir, text, title, tone: tone(dir, text) }
  }
  if (prev > 0) {
    const ch = (cur - prev) / prev
    const dir = ch >= 0 ? "up" : "down"
    const text = `${Math.abs(ch * 100).toFixed(0)}%`
    return { dir, text, title, tone: tone(dir, text) }
  }
  return cur > 0 ? { dir: "new", text: "new", title, tone: "neutral" } : null
}

export function Overview({ d }: { d: Dashboard | null }) {
  const words = d ? RANGE_WORDS[d.range] : ""
  return (
    <div className="grid gap-4 min-[1360px]:grid-cols-3">
      {GROUPS.map(g => (
        <Card key={g.title} className="@container gap-0 overflow-hidden py-0">
          <h3 className="px-4 py-3 text-[13px] font-semibold">{g.title}</h3>
          <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-px border-t bg-border @[640px]:grid-cols-4">
            {g.tiles.map(t => {
              const cur = d ? (d.kpis[t.key] as number | null) : null
              return (
                <StatTile key={t.key} label={t.label} value={d ? t.f(cur) : null}
                  delta={d ? delta(t, cur, d.previous[t.key] as number | null, words) : null}
                  sub={d && t.sub ? t.sub(d.kpis) : undefined}
                  spark={d ? t.spark(d) : []} zero={!t.points} />
              )
            })}
          </div>
        </Card>
      ))}
    </div>
  )
}
