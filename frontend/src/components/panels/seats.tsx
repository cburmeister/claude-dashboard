import type { Limit } from "@/lib/types"

const HOUR = 3600e3
const WINDOW_MS: Record<string, number> = { "5h": 5 * HOUR }
const WEEK_MS = 7 * 24 * HOUR
const PACE_MIN_ELAPSED = 0.05

export const seatName = (n: number) => (n === 1 ? "Seat 1 · home" : `Seat ${n}`)
export const seatColor = (n: number) => `var(--chart-${Math.min(n, 8)})`

/**
 * Where the limit is heading if the rest of the window goes like the part so far:
 * the share of the window gone, the projected use at reset, and when the limit runs out if that comes first.
 */
export function pace(l: Limit, now: number) {
  if (!l.resets_at) return null
  const len = WINDOW_MS[l.kind] ?? WEEK_MS
  const elapsed = now - (l.resets_at - len)
  if (elapsed <= 0 || elapsed > len) return null
  const frac = elapsed / len
  if (frac < PACE_MIN_ELAPSED || l.percent <= 0) return { frac, projected: null, runsOutIn: null }
  const perMs = l.percent / elapsed
  const projected = l.percent + perMs * (l.resets_at - now)
  const runsOutIn = l.percent < 100 && projected > 100 ? (100 - l.percent) / perMs : null
  return { frac, projected, runsOutIn }
}
