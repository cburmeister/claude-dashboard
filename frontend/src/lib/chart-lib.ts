import { useSyncExternalStore } from "react"

export type ChartLib = "recharts" | "echarts" | "uplot"

export const CHART_LIBS: { value: ChartLib; label: string }[] = [
  { value: "recharts", label: "Recharts" },
  { value: "echarts", label: "ECharts" },
  { value: "uplot", label: "uPlot" },
]

const KEY = "chart-lib"
const listeners = new Set<() => void>()

function stored(): ChartLib {
  try {
    const v = localStorage.getItem(KEY)
    return CHART_LIBS.find(l => l.value === v)?.value ?? "recharts"
  } catch (e) {
    console.warn("chart library not read", e)
    return "recharts"
  }
}

let current = stored()

/** Which library draws the charts; the browser remembers the choice. */
export function setChartLib(lib: ChartLib) {
  current = lib
  try {
    localStorage.setItem(KEY, lib)
  } catch (e) {
    console.warn("chart library not saved", e)
  }
  listeners.forEach(l => l())
}

export function useChartLib(): ChartLib {
  return useSyncExternalStore(cb => {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }, () => current)
}
