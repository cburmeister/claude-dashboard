import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import uPlot from "uplot"
import "uplot/dist/uPlot.min.css"
import { useTheme } from "@/lib/theme"
import { FONT, alpha, niceMax, resolveColor, tipHtml, type ChartSpec, type TipRow } from "@/components/charts/spec"

type Built = { opts: Omit<uPlot.Options, "width" | "height">; data: uPlot.AlignedData; tip: (i: number) => string | null }

/**
 * uPlot options and data for a chart spec. uPlot has no stacking: stacked series are drawn as running
 * totals, the top one first, with bands filling between neighbouring areas. Scatter groups share one
 * sorted x and leave gaps where a point belongs to another group.
 */
function build(spec: ChartSpec, el: HTMLElement): Built {
  const c = (v: string) => resolveColor(el, v)
  const muted = c("var(--muted-foreground)"), border = c("var(--border)"), card = c("var(--card)")
  const yFmt = spec.y?.fmt ?? spec.fmt
  const series: uPlot.Series[] = [{}]
  const cols: (number | null)[][] = []
  const bands: uPlot.Band[] = []
  let xs = spec.x
  let tip: (i: number) => string | null

  if (spec.scatter) {
    const pts = spec.scatter.flatMap((g, gi) => g.points.map(p => ({ ...p, gi }))).sort((a, b) => a.x - b.x)
    xs = pts.map(p => p.x)
    spec.scatter.forEach((g, gi) => {
      cols.push(pts.map(p => (p.gi === gi ? p.y : null)))
      series.push({ label: g.label, stroke: c(g.color), paths: () => null, points: { show: true, size: 9, fill: c(g.color), stroke: card, width: 1 } })
    })
    tip = i => {
      const p = pts[i]
      if (!p) return null
      const g = spec.scatter![p.gi]
      return tipHtml(p.name, [{ color: c(g.color), label: `${g.label} · ${spec.title?.(p.x) ?? ""}`, value: spec.fmt(p.y) }])
    }
  } else {
    const stacked = spec.series.filter(s => s.stack)
    const flat = spec.series.filter(s => !s.stack)
    let run = xs.map(() => 0)
    const tops = stacked.map(s => {
      run = run.map((r, i) => r + (s.values[i] ?? 0))
      return { s, values: run as (number | null)[] }
    }).reverse()
    const drawn = [...tops, ...flat.map(s => ({ s, values: s.values }))]
    drawn.forEach(({ s, values }, k) => {
      const filled = s.kind === "area" || (s.kind === "step" && !!s.fill)
      const below = s.stack && k < tops.length - 1
      cols.push(values)
      series.push({
        label: s.label,
        stroke: c(s.color),
        width: s.kind === "bar" ? 0 : s.width ?? 2,
        dash: s.dash,
        spanGaps: s.connect ?? true,
        fill: s.kind === "bar" ? c(s.color) : filled && !below ? alpha(c(s.color), s.fill ?? 0.2) : undefined,
        paths: s.kind === "bar" ? uPlot.paths.bars?.({ size: [0.72, 28], radius: 0.12 }) : s.kind === "step" ? uPlot.paths.stepped?.({ align: 1 }) : undefined,
        points: { show: false },
      })
      if (filled && below) bands.push({ series: [k + 1, k + 2], fill: alpha(c(s.color), s.fill ?? 0.2) })
    })
    tip = i => {
      const rows: TipRow[] = [...spec.series].reverse().flatMap(s => {
        const v = s.values[i]
        return v == null ? [] : [{ color: c(s.color), label: s.label, value: spec.fmt(v), dash: !!s.dash }]
      })
      if (!rows.length) return null
      const total = spec.total && stacked.length > 1 ? spec.fmt(stacked.reduce((t, s) => t + (s.values[i] ?? 0), 0)) : undefined
      return tipHtml(spec.title?.(xs[i]) ?? "", rows, total)
    }
  }

  const half = spec.band && xs.length > 1 ? (xs[1] - xs[0]) / 2 : 0
  const opts: Built["opts"] = {
    ms: 1,
    padding: spec.bare ? [3, 3, 3, 3] : [10, 10, 0, 0],
    legend: { show: false },
    cursor: spec.bare ? { show: false } : { y: false, points: { show: false }, drag: { x: false, y: false, setScale: false } },
    scales: {
      x: { time: spec.time !== false, range: (_u, lo, hi) => spec.xDomain ?? [lo - half, hi + half] },
      y: {
        distr: spec.y?.log ? 3 : 1,
        log: 10,
        range: (_u, lo, hi) => [spec.y?.min ?? (spec.y?.log ? lo : Math.min(0, lo ?? 0)), spec.y?.max ?? (spec.y?.log ? hi : niceMax(hi ?? 0))],
      },
    },
    axes: spec.bare ? [{ show: false }, { show: false }] : [
      { stroke: muted, font: FONT, size: 22, gap: 4, space: 64, grid: { show: false }, ticks: { show: false },
        values: (_u, splits) => splits.map(v => (spec.xFmt ? spec.xFmt(v) : String(v))) },
      { stroke: muted, font: FONT, size: 46, gap: 6, space: 28, grid: { stroke: border, width: 1 }, ticks: { show: false },
        splits: spec.y?.ticks ? () => spec.y!.ticks! : undefined, filter: spec.y?.ticks ? (_u, splits) => splits : undefined,
        values: (_u, splits) => splits.map(v => (v == null ? "" : yFmt(v))) },
    ],
    series,
    bands,
    hooks: {
      draw: [u => {
        const ctx = u.ctx, px = uPlot.pxRatio
        const { left, top, width, height } = u.bbox
        ctx.save()
        ctx.textAlign = "left"
        ctx.textBaseline = "alphabetic"
        for (const r of spec.refs ?? []) {
          ctx.strokeStyle = c(r.color ?? "var(--muted-foreground)")
          ctx.lineWidth = 1.25 * px
          ctx.setLineDash(r.dash ? [5 * px, 4 * px] : [])
          ctx.beginPath()
          if (r.y != null) {
            const y = Math.round(u.valToPos(r.y, "y", true))
            ctx.moveTo(left, y)
            ctx.lineTo(left + width, y)
            ctx.stroke()
            if (r.label) {
              ctx.setLineDash([])
              ctx.fillStyle = muted
              ctx.font = FONT.replace("11px", `${11 * px}px`)
              ctx.fillText(r.label, left + 4 * px, y - 4 * px)
            }
          } else if (r.x != null) {
            const x = Math.round(u.valToPos(r.x, "x", true))
            ctx.moveTo(x, top)
            ctx.lineTo(x, top + height)
            ctx.stroke()
          }
        }
        ctx.setLineDash([])
        for (const dt of spec.dots ?? []) {
          const x = u.valToPos(dt.x, "x", true), y = u.valToPos(dt.y, "y", true)
          ctx.beginPath()
          ctx.arc(x, y, 3.5 * px, 0, 2 * Math.PI)
          ctx.fillStyle = c(dt.color)
          ctx.strokeStyle = card
          ctx.lineWidth = 2 * px
          ctx.fill()
          ctx.stroke()
          if (dt.label) {
            ctx.fillStyle = c("var(--foreground)")
            ctx.font = `600 ${FONT.replace("11px", `${11 * px}px`)}`
            ctx.textAlign = "center"
            ctx.fillText(dt.label, x, y - 8 * px)
            ctx.textAlign = "start"
          }
        }
        ctx.restore()
      }],
    },
  }
  return { opts, data: [xs, ...cols] as uPlot.AlignedData, tip }
}

/** Draws a chart spec with uPlot on a canvas that fills its parent, with the shared tooltip. */
export default function UPlotChart({ spec }: { spec: ChartSpec }) {
  const el = useRef<HTMLDivElement>(null)
  const plot = useRef<uPlot | null>(null)
  const [hover, setHover] = useState<{ html: string; x: number; y: number; flipX: boolean; flipY: boolean } | null>(null)
  const { resolved } = useTheme()
  useEffect(() => {
    const node = el.current
    if (!node) return
    const { opts, data, tip } = build(spec, node)
    const u = new uPlot({
      ...opts,
      width: node.clientWidth,
      height: node.clientHeight,
      hooks: {
        ...opts.hooks,
        setCursor: [p => {
          const i = p.cursor.idx
          const html = i == null ? null : tip(i)
          const r = p.over.getBoundingClientRect()
          const left = p.cursor.left ?? 0, top = p.cursor.top ?? 0
          setHover(html && left >= 0 ? { html, x: r.left + left, y: r.top + top, flipX: left > r.width / 2, flipY: r.top + top > innerHeight / 2 } : null)
        }],
      },
    }, data, node)
    plot.current = u
    const ro = new ResizeObserver(() => u.setSize({ width: node.clientWidth, height: node.clientHeight }))
    ro.observe(node)
    return () => {
      ro.disconnect()
      u.destroy()
      plot.current = null
      setHover(null)
    }
  }, [spec, resolved])
  return (
    <div ref={el} className="absolute inset-0" onPointerLeave={() => setHover(null)}>
      {hover && createPortal(
        <div className="pointer-events-none fixed z-50" dangerouslySetInnerHTML={{ __html: hover.html }}
          style={{ left: hover.x + (hover.flipX ? -12 : 12), top: hover.y + (hover.flipY ? -12 : 12),
            transform: `translate(${hover.flipX ? "-100%" : "0"}, ${hover.flipY ? "-100%" : "0"})` }} />,
        document.body,
      )}
    </div>
  )
}
