import { Card } from "@/components/ui/card"
import { Sparkline } from "@/components/charts/stat"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const sumAt = (arrs: number[][]) => (arrs[0] ?? []).map((_, i) => arrs.reduce((t, a) => t + (a[i] ?? 0), 0))
const change = (cur: number | null, prev: number | null) => (cur != null && prev ? (cur - prev) / prev : null)

type Figure = { label: string; value: string; was: string | null; ch: number | null; spark?: (number | null)[]; note?: string; zero?: boolean
  /** Put the note before the change, so a narrow card cuts the change and not the note. */
  noteFirst?: boolean }

/** The figures that say what the period cost and what it produced, against the period before. */
export function figures(d: Dashboard): Figure[] {
  const k = d.kpis, p = d.previous, s = d.series
  const cpp = k.prs_merged ? k.cost / k.prs_merged : null
  const cppPrev = p.prs_merged ? p.cost / p.prs_merged : null
  const t = d.deep?.trouble
  const sv = d.supervisor
  const responses = (free: boolean) => (d.unpriced ?? []).filter(m => (m.priced_as == null) === free).reduce((t, m) => t + m.responses, 0)
  const unpriced = responses(true) ? `${fmt.int(responses(true))} responses have no price` : responses(false) ? `${fmt.int(responses(false))} responses at a guessed price` : undefined
  return [
    { label: "API-equivalent spend", value: fmt.usd(k.cost), was: fmt.usd(p.cost), ch: change(k.cost, p.cost), spark: sumAt(Object.values(s.cost_by_model)), note: unpriced, noteFirst: true },
    { label: "PRs merged", value: fmt.int(k.prs_merged), was: fmt.int(p.prs_merged), ch: change(k.prs_merged, p.prs_merged), spark: sumAt([s.prs_merged_claude, s.prs_merged_other]), note: `${fmt.int(k.prs_opened)} opened` },
    { label: "Lines changed", value: t ? `+${fmt.compact(t.lines_added)}` : "–", was: null, ch: null, note: t ? `−${fmt.compact(t.lines_removed)} removed` : undefined },
    { label: "Spend per merged PR", value: cpp != null ? fmt.usd(cpp) : "–", was: cppPrev != null ? fmt.usd(cppPrev) : null, ch: change(cpp, cppPrev) },
    { label: "Fan-out", value: sv?.fanout != null ? sv.fanout.toFixed(1) : "–", was: sv?.fanout_prev != null ? sv.fanout_prev.toFixed(1) : null,
      ch: change(sv?.fanout ?? null, sv?.fanout_prev ?? null), spark: sv?.series.fanout, zero: false,
      note: sv?.nt != null && sv.it != null ? `run ${fmt.secs(sv.nt)} · reply ${fmt.secs(sv.it)}` : undefined },
    { label: "Cache hit rate", value: fmt.pct(k.cache_hit, 1), was: null, ch: null, spark: s.cache_hit, zero: false,
      note: k.cache_hit != null && p.cache_hit != null ? `${k.cache_hit >= p.cache_hit ? "+" : ""}${((k.cache_hit - p.cache_hit) * 100).toFixed(1)} pts` : undefined },
  ]
}

/** One figure: its value, its change against the period before, and a sparkline. */
export function FigureCard({ f }: { f: Figure }) {
  return (
    <Card className="h-full min-w-0 gap-0 px-3 py-2.5">
      <span className="truncate text-xs text-muted-foreground">{f.label}</span>
      <span className="numeric text-2xl leading-tight font-bold tracking-tight">{f.value}</span>
      <span className="numeric truncate text-xs text-muted-foreground">
        {f.noteFirst && f.note && <>{f.note}{f.ch != null && " · "}</>}
        {f.ch != null && <b className="font-semibold text-foreground">{f.ch >= 0 ? "↑" : "↓"} {fmt.pct(Math.abs(f.ch))}</b>}
        {f.ch != null && f.was && <> from {f.was}</>}
        {!f.noteFirst && f.ch != null && f.note && <> · {f.note}</>}
        {!f.noteFirst && f.ch == null && f.note}
      </span>
      <div className="mt-auto pt-1.5">{f.spark ? <Sparkline values={f.spark} zero={f.zero !== false} /> : <div className="h-9" aria-hidden />}</div>
    </Card>
  )
}
