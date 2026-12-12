import { useCallback, useEffect, useRef, useState } from "react"
import { isDashboard, RANGES, type Dashboard, type Range, type Unit } from "./types"

export type Filters = { range: Range; unit: Unit | ""; account: string; project: string }

const FETCH_TIMEOUT_MS = 20_000
const FOCUS_MIN_AGE_MS = 10_000
const REFRESH_KEY = "refresh"

export type RefreshMode = "focus" | "30s" | "1m" | "5m" | "manual"
export const REFRESH_MODES: { value: RefreshMode; label: string; ms: number | null }[] = [
  { value: "focus", label: "Refresh on focus", ms: null },
  { value: "30s", label: "Every 30 seconds", ms: 30_000 },
  { value: "1m", label: "Every minute", ms: 60_000 },
  { value: "5m", label: "Every 5 minutes", ms: 300_000 },
  { value: "manual", label: "Manual only", ms: null },
]
export const refreshEvery = (m: RefreshMode) => REFRESH_MODES.find(x => x.value === m)?.ms ?? null

function readMode(): RefreshMode {
  try {
    const v = localStorage.getItem(REFRESH_KEY)
    return REFRESH_MODES.some(m => m.value === v) ? (v as RefreshMode) : "focus"
  } catch {
    return "focus"
  }
}

function readFilters(): Filters {
  const p = new URLSearchParams(location.search)
  const range = p.get("range")
  return {
    range: RANGES.includes(range as Range) ? (range as Range) : "7d",
    unit: ["hour", "day", "week"].includes(p.get("unit") ?? "") ? (p.get("unit") as Unit) : "",
    account: p.get("account") ?? "",
    project: p.get("project") ?? "",
  }
}

function query(f: Filters) {
  const q = new URLSearchParams({ range: f.range })
  if (f.unit) q.set("unit", f.unit)
  if (f.account) q.set("account", f.account)
  if (f.project) q.set("project", f.project)
  return q
}

function writeFilters(f: Filters) {
  const q = query(f)
  if (f.range === "7d") q.delete("range")
  history.replaceState(null, "", (q.size ? "?" + q : location.pathname) + location.hash)
}

/**
 * Fetches /api/dashboard for the filters, then again by the refresh mode: when the tab or
 * window regains focus (the default), on an interval while the tab is visible, or only on request.
 * A refresh keeps the last answer on screen; `loading` is true only while new filters are pending.
 */
export function useDashboard() {
  const [filters, setFilters] = useState(readFilters)
  const [result, setResult] = useState<{ data: Dashboard; key: string; at: number } | null>(null)
  const [failing, setFailing] = useState(false)
  const [mode, setMode] = useState(readMode)
  const [refreshing, setRefreshing] = useState(false)
  const inflight = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const latest = useRef(filters)
  const fetchedAt = useRef(0)

  const load = useCallback(async (f: Filters) => {
    inflight.current?.abort()
    const ctrl = new AbortController()
    inflight.current = ctrl
    pending.current = true
    const q = query(f)
    try {
      const res = await fetch("/api/dashboard?" + q, { signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body: unknown = await res.json()
      if (!isDashboard(body)) throw new Error("unexpected response shape")
      fetchedAt.current = Date.now()
      setResult({ data: body, key: q.toString(), at: fetchedAt.current })
      setFailing(false)
    } catch (e) {
      if (ctrl.signal.aborted) return
      setFailing(true)
      console.warn("dashboard fetch failed", { query: q.toString(), error: e instanceof Error ? e.message : String(e) })
    } finally {
      if (inflight.current === ctrl) pending.current = false
    }
  }, [])

  useEffect(() => {
    latest.current = filters
    writeFilters(filters)
    load(filters)
  }, [filters, load])

  useEffect(() => {
    const every = refreshEvery(mode)
    const tick = every ? setInterval(() => !document.hidden && load(latest.current), every) : undefined
    const minAge = every ?? FOCUS_MIN_AGE_MS
    const onReturn = () => {
      if (mode === "manual" || document.hidden || pending.current) return
      if (Date.now() - fetchedAt.current > minAge) load(latest.current)
    }
    window.addEventListener("focus", onReturn)
    document.addEventListener("visibilitychange", onReturn)
    return () => {
      clearInterval(tick)
      window.removeEventListener("focus", onReturn)
      document.removeEventListener("visibilitychange", onReturn)
    }
  }, [mode, load])

  const refresh = useCallback(() => {
    setRefreshing(true)
    load(latest.current).finally(() => setRefreshing(false))
  }, [load])

  const setRefreshMode = useCallback((m: RefreshMode) => {
    setMode(m)
    try {
      localStorage.setItem(REFRESH_KEY, m)
    } catch (e) {
      console.warn("refresh setting not saved", e)
    }
  }, [])

  const setFilter = useCallback(<K extends keyof Filters>(key: K, value: Filters[K]) => {
    setFilters(f => ({ ...f, [key]: value, ...(key === "range" ? { unit: "" } : {}) }))
  }, [])

  return {
    data: result?.data ?? null,
    fetchedAt: result?.at ?? 0,
    loading: result != null && result.key !== query(filters).toString() && !failing,
    filters,
    setFilter,
    failing,
    mode,
    setRefreshMode,
    refresh,
    refreshing,
  }
}

/** Re-renders on an interval, for "updated 5s ago" text and countdowns. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
