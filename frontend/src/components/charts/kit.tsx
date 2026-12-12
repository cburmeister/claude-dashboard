import { useMemo, useState, type ReactNode } from "react"
import { ChartColumnBig, Table2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { bucketLabel } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

export type Fmt = (v: number, full?: boolean) => string

export type SeriesDef = { key: string; label: string; color: string; values: (number | null)[] }

// ---------- tables ----------

export type Column<R> = {
  key: string
  label: string
  num?: boolean
  render: (row: R) => ReactNode
  sortValue?: (row: R) => number | string | null
  className?: string
}

/** A sortable table. Sort headers are buttons with aria-sort; it scrolls sideways with faded edges. */
export function DataTable<R>({ columns, rows, sortKey, rowKey, onRow, maxHeight = 440, empty = "Nothing in this range" }: {
  columns: Column<R>[]
  rows: R[]
  sortKey?: string
  rowKey: (row: R, i: number) => string
  onRow?: (row: R) => void
  maxHeight?: number | null
  empty?: string
}) {
  const [sort, setSort] = useState({ key: sortKey, asc: false })
  const sorted = useMemo(() => {
    const col = columns.find(c => c.key === sort.key)
    if (!col?.sortValue) return rows
    const get = col.sortValue
    return [...rows].sort((a, b) => {
      const va = get(a), vb = get(b)
      const cmp = va == null ? 1 : vb == null ? -1 : va < vb ? -1 : va > vb ? 1 : 0
      return sort.asc ? cmp : -cmp
    })
  }, [rows, columns, sort])
  if (!rows.length) return <Empty>{empty}</Empty>
  return (
    <div className="scroll-fade-x -mx-4 overflow-x-auto px-4" style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}>
      <Table className="numeric text-[13px]">
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow className="hover:bg-transparent">
            {columns.map(col => {
              const active = sort.key === col.key
              return (
                <TableHead key={col.key} className={cn("h-9 text-xs font-medium", col.num && "text-right")}
                  aria-sort={active ? (sort.asc ? "ascending" : "descending") : undefined}>
                  {col.sortValue ? (
                    <button type="button" className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground")}
                      onClick={() => setSort(s => ({ key: col.key, asc: s.key === col.key ? !s.asc : false }))}>
                      {col.label}
                      {active && <span aria-hidden>{sort.asc ? "↑" : "↓"}</span>}
                    </button>
                  ) : col.label}
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((r, i) => (
            <TableRow key={rowKey(r, i)} className={onRow ? "cursor-pointer" : undefined}
              onClick={onRow ? e => !(e.target as Element).closest("a") && onRow(r) : undefined}>
              {columns.map(col => (
                <TableCell key={col.key} className={cn("py-2", col.num && "text-right", col.className)}>{col.render(r)}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function Empty({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-h-40 place-items-center px-4 py-6 text-center text-[13px] text-balance text-muted-foreground", className)}>
      {children}
    </div>
  )
}

// ---------- cards ----------

/** A card for one chart, with a switch to its table view: every value stays readable without hover. */
export function ChartCard({ title, description, action, table, children, className }: {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  table?: { columns: Column<Record<string, unknown>>[]; rows: Record<string, unknown>[]; rowKey: (r: Record<string, unknown>, i: number) => string }
  children: ReactNode
  className?: string
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Card className={cn("min-w-0 gap-3", className)}>
      <CardHeader className="max-sm:grid-cols-1!">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        {description && <CardDescription className="text-[13px]">{description}</CardDescription>}
        {(action || table) && (
          <CardAction className="flex flex-wrap items-center gap-2 max-sm:col-start-1! max-sm:row-span-1! max-sm:row-start-3! max-sm:mt-2 max-sm:justify-self-start!">
            {!asTable && action}
            {table && <TableToggle on={asTable} onChange={setAsTable} />}
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="min-w-0">
        {asTable && table ? <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} maxHeight={360} /> : children}
      </CardContent>
    </Card>
  )
}

/** Switches a chart to its table view and back. */
export function TableToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
      aria-pressed={on} onClick={() => onChange(!on)} title={on ? "Show as a chart" : "Show as a table"}>
      {on ? <ChartColumnBig className="size-3.5" /> : <Table2 className="size-3.5" />}
      {on ? "Chart" : "Table"}
    </Button>
  )
}

// ---------- legend ----------

/** Legend entries are buttons: select one to hide or show its series. */
export function Legend({ items, hidden, onToggle, line = false, extra }: {
  items: { key: string; label: string; color: string }[]
  hidden?: Set<string>
  onToggle?: (key: string) => void
  line?: boolean
  extra?: ReactNode
}) {
  if (items.length < 2 && !extra) return null
  return (
    <div className="-mx-2 -mt-1 mb-2 flex flex-wrap gap-0.5">
      {items.length > 1 && items.map(it => {
        const off = hidden?.has(it.key) ?? false
        return (
          <button key={it.key} type="button" aria-pressed={!off} disabled={!onToggle}
            onClick={() => onToggle?.(it.key)}
            className={cn("inline-flex h-7 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground transition-[color,background-color,opacity] enabled:hover:bg-accent enabled:hover:text-foreground disabled:cursor-default",
              off && "opacity-45")}>
            <i className={cn("shrink-0", line ? "h-[3px] w-3.5 rounded-full" : "size-2.5 rounded-[3px]")} style={{ background: it.color }} />
            {it.label}
          </button>
        )
      })}
      {extra}
    </div>
  )
}

// ---------- tooltip ----------

type TipItem = { dataKey?: unknown; value?: unknown; color?: string; name?: unknown }

/** Tooltip body: the bucket, one row per visible series (top of the stack first), and a total for stacks. */
export function ChartTip({ active, payload, title, fmt, labels, colors, total = false, order = "reverse" }: {
  active?: boolean
  payload?: ReadonlyArray<TipItem>
  title: ReactNode
  fmt: Fmt
  labels: Record<string, string>
  colors: Record<string, string>
  total?: boolean
  order?: "reverse" | "natural"
}) {
  if (!active || !payload?.length) return null
  const rows = payload.filter(p => typeof p.value === "number")
  const shown = order === "reverse" ? [...rows].reverse() : rows
  const sum = rows.reduce((s, p) => s + (p.value as number), 0)
  return (
    <div className="numeric min-w-44 rounded-lg border bg-popover px-3 py-2.5 text-xs text-popover-foreground shadow-[0_14px_36px_-10px_rgb(0_0_0/0.3),0_3px_8px_-2px_rgb(0_0_0/0.12)]">
      <div className="mb-1.5 font-medium text-muted-foreground">{title}</div>
      {shown.map(p => {
        const key = String(p.dataKey)
        return (
          <div key={key} className="grid grid-cols-[12px_auto_1fr] items-center gap-2 leading-6">
            <i className="h-[3px] w-3 rounded-full" style={{ background: colors[key] ?? p.color }} />
            <b className="font-semibold">{fmt(p.value as number, true)}</b>
            <span className="truncate text-muted-foreground">{labels[key] ?? key}</span>
          </div>
        )
      })}
      {total && rows.length > 1 && (
        <div className="mt-1.5 grid grid-cols-[12px_auto_1fr] items-center gap-2 border-t pt-1.5 leading-6">
          <i />
          <b className="font-semibold">{fmt(sum, true)}</b>
          <span className="text-muted-foreground">total</span>
        </div>
      )}
    </div>
  )
}

// ---------- bars ----------

type BarShape = { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: Record<string, unknown> }

const GAP = 2
const RADIUS = 4

/** Stacked segments with the mark spec: a 2px surface gap between segments, 4px rounded top on the topmost. */
export function stackShape(keys: string[], key: string) {
  const i = keys.indexOf(key)
  return (props: unknown) => {
    const { x = 0, y = 0, width = 0, height = 0, fill, payload = {} } = props as BarShape
    if (!(height > 0)) return <g />
    const v = (k: string) => Number(payload[k] ?? 0)
    const above = keys.slice(i + 1).some(k => v(k) > 0)
    const below = keys.slice(0, i).some(k => v(k) > 0)
    const h = Math.max(1, below ? height - GAP : height)
    const r = above ? 0 : Math.min(RADIUS, h, width / 2)
    const d = `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + h} Z`
    return <path d={d} fill={fill} />
  }
}

export const axisTick = { fontSize: 11 }

/** A time-series table for a chart card: one row per bucket, newest first. */
export function seriesTable(d: Dashboard, series: SeriesDef[], fmt: Fmt) {
  const rows = d.x.map((t, i) => ({ t, ...Object.fromEntries(series.map(s => [s.key, s.values[i]])) })).reverse()
  return {
    rowKey: (r: Record<string, unknown>) => String(r.t),
    rows: rows as Record<string, unknown>[],
    columns: [
      { key: "t", label: "Time", render: (r: Record<string, unknown>) => bucketLabel(Number(r.t), d) },
      ...series.map(s => ({
        key: s.key, label: s.label, num: true,
        render: (r: Record<string, unknown>) => (r[s.key] == null ? "–" : fmt(Number(r[s.key]), true)),
      })),
    ],
  }
}

/** Hide or show series by key. */
export function useHidden() {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const toggle = (key: string) => setHidden(h => {
    const next = new Set(h)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  return { hidden, toggle }
}

// ---------- ranked bars ----------

/** Ranked horizontal bars, one hue: name, bar, figure. An optional failed share is drawn in the status red at the bar's end. */
export function RankList({ rows, fmt, empty = "Nothing in this range" }: {
  rows: { label: string; n: number; failed?: number; note?: string }[]
  fmt: (n: number) => string
  empty?: string
}) {
  if (!rows.length) return <Empty>{empty}</Empty>
  const max = Math.max(1, ...rows.map(r => r.n))
  return (
    <ul className="grid grid-cols-[minmax(0,42%)_minmax(48px,1fr)_auto] items-center gap-x-3 gap-y-[7px] text-[13px]">
      {rows.map(r => {
        const failedShare = r.failed ? r.failed / r.n : 0
        return (
          <li key={r.label} className="contents">
            <span className="truncate" title={r.label}>{r.label}</span>
            <span className="flex h-2 overflow-hidden rounded-full bg-track" aria-hidden>
              <span className="flex h-full min-w-[3px] gap-[2px] overflow-hidden rounded-full" style={{ width: `${(100 * r.n) / max}%` }}>
                <b className="h-full flex-1 bg-chart-1" />
                {failedShare > 0 && <b className="h-full bg-critical" style={{ flexBasis: `${Math.max(failedShare * 100, 2)}%` }} />}
              </span>
            </span>
            <span className="numeric text-right font-medium whitespace-nowrap">
              {fmt(r.n)}
              {r.note && <small className="ml-1.5 text-[13px] font-normal text-muted-foreground">{r.note}</small>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
