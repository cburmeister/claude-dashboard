import { Sparkline } from "@/components/charts/stat"
import { Spend } from "@/components/panels/tokens"
import { fmt, RANGE_WORDS } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const sumAt = (arrs: number[][]) => (arrs[0] ?? []).map((_, i) => arrs.reduce((t, a) => t + (a[i] ?? 0), 0))
const change = (cur: number | null, prev: number | null) => (cur != null && prev ? (cur - prev) / prev : null)

type Figure = { label: string; value: string; was: string | null; ch: number | null; spark?: (number | null)[]; note?: string; zero?: boolean }

function figures(d: Dashboard): Figure[] {
  const k = d.kpis, p = d.previous, s = d.series
  const cpp = k.prs_merged ? k.cost / k.prs_merged : null
  const cppPrev = p.prs_merged ? p.cost / p.prs_merged : null
  const mpp = k.prompts ? (k.busy_hours * 60) / k.prompts : null
  const mppPrev = p.prompts ? (p.busy_hours * 60) / p.prompts : null
  const t = d.deep?.trouble
  return [
    { label: "API-equivalent spend", value: fmt.usd(k.cost), was: fmt.usd(p.cost), ch: change(k.cost, p.cost), spark: sumAt(Object.values(s.cost_by_model)) },
    { label: "PRs merged", value: fmt.int(k.prs_merged), was: fmt.int(p.prs_merged), ch: change(k.prs_merged, p.prs_merged), spark: sumAt([s.prs_merged_claude, s.prs_merged_other]), note: `${fmt.int(k.prs_opened)} opened` },
    { label: "Lines changed", value: t ? `+${fmt.compact(t.lines_added)}` : "–", was: null, ch: null, note: t ? `−${fmt.compact(t.lines_removed)} removed, by sessions in range` : undefined },
    { label: "Spend per merged PR", value: cpp != null ? fmt.usd(cpp) : "–", was: cppPrev != null ? fmt.usd(cppPrev) : null, ch: change(cpp, cppPrev) },
    { label: "Agent minutes per prompt", value: mpp != null ? mpp.toFixed(1) : "–", was: mppPrev != null ? mppPrev.toFixed(1) : null, ch: change(mpp, mppPrev),
      spark: s.busy_hours.map((h, i) => (s.prompts[i] ? (h * 60) / s.prompts[i] : null)), note: `${fmt.hours(k.busy_hours)} of agent time` },
    { label: "Cache hit rate", value: fmt.pct(k.cache_hit, 1), was: fmt.pct(p.cache_hit, 1), ch: null, spark: s.cache_hit, zero: false,
      note: k.cache_hit != null && p.cache_hit != null ? `${((k.cache_hit - p.cache_hit) * 100).toFixed(1)} pts` : undefined },
  ]
}

/** The figures that say what the period cost and what it produced, against the period before. */
export function Period({ d }: { d: Dashboard }) {
  return (
    <div className="grid gap-4">
      <div className="@container overflow-hidden rounded-xl border bg-border">
        <div className="grid grid-cols-2 gap-px @[720px]:grid-cols-3 @[1200px]:grid-cols-6">
          {figures(d).map(f => (
            <div key={f.label} className="bg-card">
              <div className="flex min-h-36 flex-col px-4 py-3.5">
                <span className="text-[13px] text-muted-foreground">{f.label}</span>
                <span className="mt-1 text-[1.75rem] leading-tight font-bold tracking-tight">{f.value}</span>
                <span className="mt-0.5 text-[13px] text-muted-foreground">
                  {f.ch != null && <b className="font-semibold text-foreground">{f.ch >= 0 ? "↑" : "↓"} {fmt.pct(Math.abs(f.ch))}</b>}
                  {f.ch != null && f.was && <> from {f.was}</>}
                  {f.ch == null && f.note}
                </span>
                {f.ch != null && f.note && <span className="text-xs text-muted-foreground">{f.note}</span>}
                {f.spark && <div className="mt-auto pt-2"><Sparkline values={f.spark} zero={f.zero !== false} /></div>}
              </div>
            </div>
          ))}
        </div>
      </div>
      <Spend d={d} />
    </div>
  )
}

export function periodSummary(d: Dashboard) {
  const k = d.kpis, p = d.previous
  const words = RANGE_WORDS[d.range]
  const ch = change(k.cost, p.cost)
  const dir = ch == null ? "" : ` ${fmt.pct(Math.abs(ch))} ${ch >= 0 ? "more" : "less"} than the ${words} before`
  const lines = d.deep?.trouble.lines_added
  return `${fmt.usd(k.cost)} of API-equivalent spend in the last ${words},${dir}. ${fmt.int(k.prs_merged)} PRs merged${lines ? ` and ${fmt.compact(lines)} lines added` : ""}, at ${k.prs_merged ? fmt.usd(k.cost / k.prs_merged) : "–"} of spend per merged PR.`
}
