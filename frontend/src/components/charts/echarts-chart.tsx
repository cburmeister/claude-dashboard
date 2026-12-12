import { useEffect, useRef } from "react"
import * as echarts from "echarts/core"
import { BarChart, LineChart, ScatterChart } from "echarts/charts"
import { GridComponent, MarkLineComponent, TooltipComponent } from "echarts/components"
import { CanvasRenderer } from "echarts/renderers"
import { useTheme } from "@/lib/theme"
import { alpha, resolveColor, tipHtml, type ChartSpec, type TipRow } from "@/components/charts/spec"

echarts.use([BarChart, LineChart, ScatterChart, GridComponent, MarkLineComponent, TooltipComponent, CanvasRenderer])

const FAMILY = '"Hanken Grotesk Variable", ui-sans-serif, system-ui, sans-serif'
const DOTS = "__dots"
type AxisParam = { seriesName?: string; dataIndex: number }
type ItemParam = { color?: string; seriesName?: string; data?: { value: [number, number]; name: string } }

function tipFor(spec: ChartSpec, i: number, colorOf: (c: string) => string) {
  const rows: TipRow[] = [...spec.series].reverse().flatMap(s => {
    const v = s.values[i]
    return v == null ? [] : [{ color: colorOf(s.color), label: s.label, value: spec.fmt(v), dash: !!s.dash }]
  })
  const stacked = spec.series.filter(s => s.stack)
  const total = spec.total && stacked.length > 1 ? spec.fmt(stacked.reduce((t, s) => t + (s.values[i] ?? 0), 0)) : undefined
  return tipHtml(spec.title?.(spec.x[i]) ?? "", rows, total)
}

/** The ECharts option for a chart spec, with theme colors resolved against the chart's element. */
function option(spec: ChartSpec, el: HTMLElement): echarts.EChartsCoreOption {
  const c = (v: string) => resolveColor(el, v)
  const muted = c("var(--muted-foreground)"), border = c("var(--border)"), card = c("var(--card)")
  const at = (i: number, v: number | null) => (spec.band ? v : [spec.x[i], v])
  const xAt = (t: number) => (spec.band ? spec.x.indexOf(t) : t)
  const yFmt = spec.y?.fmt ?? spec.fmt
  const hasBars = spec.series.some(s => s.kind === "bar")
  const series: Record<string, unknown>[] = [
    ...spec.series.map(s => (s.kind === "bar"
      ? { type: "bar", name: s.label, stack: s.stack ? "s" : undefined, data: s.values, barMaxWidth: 28, barCategoryGap: "22%",
          itemStyle: { color: c(s.color), borderRadius: [2, 2, 0, 0] }, emphasis: { disabled: true } }
      : { type: "line", name: s.label, stack: s.stack ? "s" : undefined, data: s.values.map((v, i) => at(i, v)),
          step: s.kind === "step" ? "end" : false, showSymbol: false, connectNulls: s.connect ?? true,
          lineStyle: { color: c(s.color), width: s.width ?? 2, type: s.dash ?? "solid" }, itemStyle: { color: c(s.color) },
          areaStyle: s.kind === "area" || (s.kind === "step" && s.fill) ? { color: alpha(c(s.color), s.fill ?? 0.2), opacity: 1 } : undefined,
          emphasis: { disabled: true } })),
    ...(spec.scatter ?? []).map(g => ({ type: "scatter", name: g.label, symbolSize: 7,
      data: g.points.map(p => ({ value: [p.x, p.y], name: p.name })),
      itemStyle: { color: c(g.color), borderColor: card, borderWidth: 1.5 } })),
  ]
  if (spec.dots?.length) {
    series.push({ type: "scatter", name: DOTS, silent: true, symbolSize: 8, z: 5, tooltip: { show: false },
      data: spec.dots.map(dt => ({ value: [xAt(dt.x), dt.y], itemStyle: { color: c(dt.color), borderColor: card, borderWidth: 2 },
        label: dt.label ? { show: true, formatter: dt.label, position: "top", color: c("var(--foreground)"), fontSize: 11, fontWeight: 600 } : undefined })) })
  }
  if (spec.refs?.length) {
    series.push({ type: "line", name: "__refs", data: [], silent: true, markLine: { symbol: ["none", "none"], silent: true, animation: false,
      data: spec.refs.map(r => ({ ...(r.y != null ? { yAxis: r.y } : { xAxis: r.x }),
        lineStyle: { color: c(r.color ?? "var(--muted-foreground)"), width: 1.25, type: r.dash ? [5, 4] : "solid" },
        label: r.label ? { formatter: r.label, position: "insideStartTop", color: muted, fontSize: 11 } : { show: false } })) } })
  }
  const axisText = { color: muted, fontSize: 11, fontFamily: FAMILY }
  return {
    animation: false,
    textStyle: { fontFamily: FAMILY, fontSize: 11 },
    grid: spec.bare ? { left: 3, right: 3, top: 3, bottom: 3 } : { left: 46, right: 12, top: 12, bottom: 22 },
    xAxis: spec.band
      ? { type: "category", show: !spec.bare, data: spec.x, axisTick: { show: false }, axisLine: { show: false },
          axisLabel: { ...axisText, hideOverlap: true, interval: 0, formatter: (v: string, i: number) => {
            const label = spec.xFmt?.(Number(v)) ?? v
            return i > 0 && (spec.xFmt?.(spec.x[i - 1]) ?? "") === label ? "" : label
          } } }
      : { type: spec.time === false ? "value" : "time", show: !spec.bare, min: spec.xDomain?.[0] ?? "dataMin", max: spec.xDomain?.[1] ?? "dataMax",
          axisTick: { show: false }, axisLine: { show: false }, splitLine: { show: false },
          axisLabel: { ...axisText, hideOverlap: true, formatter: (v: number) => spec.xFmt?.(v) ?? String(v) } },
    yAxis: { type: spec.y?.log ? "log" : "value", logBase: 10, show: !spec.bare,
      min: spec.y?.min ?? (spec.y?.log ? undefined : 0), max: spec.y?.max,
      splitLine: { lineStyle: { color: border } },
      axisTick: spec.y?.ticks ? { show: false, customValues: spec.y.ticks } : { show: false },
      axisLabel: { ...axisText, formatter: (v: number) => yFmt(v), ...(spec.y?.ticks ? { customValues: spec.y.ticks } : {}) } },
    tooltip: {
      show: !spec.bare, trigger: spec.scatter ? "item" : "axis", confine: true, transitionDuration: 0,
      backgroundColor: "transparent", borderWidth: 0, padding: 0, extraCssText: "box-shadow:none",
      axisPointer: { type: hasBars && spec.band ? "shadow" : "line", lineStyle: { color: border }, shadowStyle: { color: alpha(c("var(--accent)"), 0.35) }, z: 0 },
      formatter: (p: AxisParam[] | ItemParam) => {
        if (Array.isArray(p)) {
          const first = p.find(x => x.seriesName !== DOTS)
          return first ? tipFor(spec, first.dataIndex, c) : ""
        }
        if (!p.data) return ""
        const [x, y] = p.data.value
        return tipHtml(p.data.name, [{ color: p.color ?? muted, label: `${p.seriesName ?? ""} · ${spec.title?.(x) ?? ""}`, value: spec.fmt(y) }])
      },
    },
    series,
  }
}

/** Draws a chart spec with ECharts on a canvas that fills its parent. */
export default function EChart({ spec }: { spec: ChartSpec }) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const { resolved } = useTheme()
  useEffect(() => {
    const node = el.current
    if (!node) return
    const c = echarts.init(node, null, { renderer: "canvas" })
    chart.current = c
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(node)
    return () => {
      ro.disconnect()
      c.dispose()
      chart.current = null
    }
  }, [])
  useEffect(() => {
    if (el.current && chart.current) chart.current.setOption(option(spec, el.current), { notMerge: true })
  }, [spec, resolved])
  return <div ref={el} className="absolute inset-0" />
}
