import type { Dashboard } from "./types"

const DAY = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" })
const HM = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })
const WHEN = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const TICK_DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const TICK_HOUR = new Intl.DateTimeFormat(undefined, { hour: "numeric" })
const TICK_DAY_HOUR = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric" })
const SPAN_DAYS = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const SPAN_HOURS = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
const SPAN_YEAR = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })

export const fmt = {
  int: (n: number | null | undefined) => (n == null ? "–" : Math.round(n).toLocaleString()),
  compact(n: number | null | undefined) {
    if (n == null) return "–"
    const a = Math.abs(n)
    if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + "B"
    if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M"
    if (a >= 1e4) return (n / 1e3).toFixed(0) + "K"
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "K"
    return Number.isInteger(n) ? String(n) : n.toFixed(1)
  },
  usd(n: number | null | undefined) {
    if (n == null) return "–"
    if (n === 0) return "$0"
    if (n >= 1000) return "$" + Math.round(n).toLocaleString()
    if (n >= 10) return "$" + n.toFixed(0)
    return "$" + n.toFixed(2)
  },
  usd2: (n: number | null | undefined) =>
    n == null ? "–" : "$" + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  pct: (r: number | null | undefined, d = 0) => (r == null ? "–" : (r * 100).toFixed(d) + "%"),
  pct100: (p: number | null | undefined, d = 0) => (p == null ? "–" : p.toFixed(d) + "%"),
  hours(x: number | null | undefined) {
    if (x == null) return "–"
    if (x < 1) return Math.round(x * 60) + "m"
    if (x < 48) return x.toFixed(1) + "h"
    return (x / 24).toFixed(1) + "d"
  },
  secs(s: number | null | undefined) {
    if (s == null) return "–"
    if (s < 90) return Math.round(s) + " s"
    if (s < 5400) return (s / 60).toFixed(1) + " min"
    return (s / 3600).toFixed(1) + " h"
  },
  dur(ms: number | null | undefined) {
    if (ms == null) return "–"
    const m = Math.round(ms / 60000)
    if (m < 60) return m + "m"
    const h = Math.floor(m / 60)
    if (h < 48) return h + "h " + (m % 60) + "m"
    return Math.floor(h / 24) + "d " + (h % 24) + "h"
  },
  ago(t: number | null | undefined) {
    if (!t) return "never"
    const s = Math.max(0, (Date.now() - t) / 1000)
    if (s < 60) return Math.round(s) + "s ago"
    if (s < 3600) return Math.round(s / 60) + "m ago"
    if (s < 172800) return Math.round(s / 3600) + "h ago"
    return Math.round(s / 86400) + "d ago"
  },
  when: (t: number | null | undefined) => (t ? WHEN.format(new Date(t)) : "–"),
}

/** The span a bucket covers, for tooltips and table rows. */
export function bucketLabel(t: number, d: Pick<Dashboard, "unit" | "step">) {
  const dt = new Date(t)
  if (d.unit === "hour") {
    const s = DAY.format(dt) + ", " + HM.format(dt)
    return d.step > 1 ? s + "–" + HM.format(new Date(t + d.step * 3600e3)) : s
  }
  if (d.unit === "day") return DAY.format(dt)
  return "Week of " + DAY.format(dt)
}

/** Short axis label for a bucket start. */
export function tickLabel(t: number, d: Pick<Dashboard, "range" | "unit">) {
  if (d.unit === "hour") return d.range === "24h" ? TICK_HOUR.format(new Date(t)) : TICK_DAY_HOUR.format(new Date(t))
  return TICK_DAY.format(new Date(t))
}

export const UNIT_LABELS = { hour: "Hourly", day: "Daily", week: "Weekly" } as const

export function scopeText(d: Pick<Dashboard, "range" | "start" | "now">) {
  const f = d.range === "24h" ? SPAN_HOURS : d.range === "1y" ? SPAN_YEAR : SPAN_DAYS
  return f.formatRange(new Date(d.start), new Date(d.now))
}

export const dayLabel = (t: number) => DAY.format(new Date(t))
