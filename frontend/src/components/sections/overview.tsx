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
  if (t.points) {
    const diff = (cur - prev) * 100
    return { dir: diff >= 0 ? "up" : "down", text: `${Math.abs(diff).toFixed(1)} pts`, title }
  }
  if (prev > 0) {
    const ch = (cur - prev) / prev
    return { dir: ch >= 0 ? "up" : "down", text: `${Math.abs(ch * 100).toFixed(0)}%`, title }
  }
  return cur > 0 ? { dir: "new", text: "new", title } : null
}

/** Twelve figures in one strip, six to a row, divided by hairlines. */
export function Overview({ d }: { d: Dashboard | null }) {
  const words = d ? RANGE_WORDS[d.range] : ""
  const tiles = GROUPS.flatMap(g => g.tiles)
  return (
    <div className="@container overflow-hidden rounded-lg border bg-border">
      <div className="grid grid-cols-2 gap-px @[720px]:grid-cols-3 @[1100px]:grid-cols-6">
        {tiles.map(t => {
          const cur = d ? (d.kpis[t.key] as number | null) : null
          return (
            <StatTile key={t.key} label={t.label} value={d ? t.f(cur) : null}
              delta={d ? delta(t, cur, d.previous[t.key] as number | null, words) : null}
              sub={d && t.sub ? t.sub(d.kpis) : undefined}
              spark={d ? t.spark(d) : []} zero={!t.points} />
          )
        })}
      </div>
    </div>
  )
}
