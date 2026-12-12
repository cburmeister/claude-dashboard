import { lazy, Suspense } from "react"
import { CHART_H } from "@/components/charts/kit"
import type { ChartSpec } from "@/components/charts/spec"

const EChart = lazy(() => import("@/components/charts/echarts-chart"))
const UPlotChart = lazy(() => import("@/components/charts/uplot-chart"))

/**
 * A chart spec drawn by ECharts or uPlot, filling what is left of its card or at a fixed height.
 * Each library loads only when it is picked.
 */
export function Plot({ lib, spec, height }: { lib: "echarts" | "uplot"; spec: ChartSpec; height?: number }) {
  const Chart = lib === "echarts" ? EChart : UPlotChart
  return (
    <div className={height ? "relative w-full" : "relative min-w-0 flex-1"} style={height ? { height } : { minHeight: CHART_H }}>
      <Suspense fallback={null}><Chart spec={spec} /></Suspense>
    </div>
  )
}
