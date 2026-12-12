import { useMemo, useState, type ComponentProps, type ReactNode } from "react"
import { Ellipsis } from "lucide-react"
import { cn } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { ChartContainer } from "@/components/ui/chart"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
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
export function DataTable<R>({ columns, rows, sortKey, rowKey, onRow, maxHeight = 260, empty = "Nothing in this range" }: {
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
    <div className="scroll-fade-x -mx-3 overflow-x-auto px-3" style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}>
      <Table className="numeric text-xs">
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow className="hover:bg-transparent">
            {columns.map(col => {
              const active = sort.key === col.key
              return (
                <TableHead key={col.key} className={cn("h-7 text-xs font-medium", col.num && "text-right")}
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
                <TableCell key={col.key} className={cn("py-1.5", col.num && "text-right", col.className)}>{col.render(r)}</TableCell>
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
    <div className={cn("grid min-h-24 flex-1 place-items-center px-3 py-4 text-center text-xs text-balance text-muted-foreground", className)}>
      {children}
    </div>
  )
}

// ---------- cards ----------

export const CHART_H = 150

/**
 * A chart that fills what is left of its card, at least CHART_H tall. The chart sits in an absolute
 * layer, so it takes the height the board row gives it and never pushes the row taller.
 */
export function FillChart({ className, ...props }: ComponentProps<typeof ChartContainer>) {
  return (
    <div className={cn("relative min-w-0 flex-1", className)} style={{ minHeight: CHART_H }}>
      <ChartContainer className="absolute inset-0 aspect-auto" {...props} />
    </div>
  )
}

/**
 * A board card: a one-line title with an optional figure beside it, a one-line note, and a menu
 * holding the card's display options. A chart card can switch to its table view, so every value
 * stays readable without hover.
 */
export function ChartCard({ title, figure, description, menu, table, children, className }: {
  title: ReactNode
  figure?: ReactNode
  description?: ReactNode
  menu?: ReactNode
  table?: { columns: Column<Record<string, unknown>>[]; rows: Record<string, unknown>[]; rowKey: (r: Record<string, unknown>, i: number) => string }
  children: ReactNode
  className?: string
}) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Card className={cn("h-full min-w-0 gap-2 py-3 [--card-spacing:--spacing(3)]", className)}>
      <div className="grid gap-0.5 px-3">
        <div className="flex min-h-6 items-center gap-2">
          <h3 className="truncate text-[13px] font-semibold">{title}</h3>
          {figure != null && <span className="numeric truncate text-[13px] text-muted-foreground">{figure}</span>}
          {(menu || table) && (
            <CardMenu label={typeof title === "string" ? title : "Card"}>
              {!asTable && menu}
              {table && (
                <DropdownMenuGroup>
                  {menu && !asTable && <DropdownMenuSeparator />}
                  <DropdownMenuCheckboxItem checked={asTable} onCheckedChange={setAsTable}>Show as a table</DropdownMenuCheckboxItem>
                </DropdownMenuGroup>
              )}
            </CardMenu>
          )}
        </div>
        {description && (
          <p className="truncate text-xs text-muted-foreground" title={typeof description === "string" ? description : undefined}>{description}</p>
        )}
      </div>
      <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col">
        {asTable && table ? <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} maxHeight={CHART_H + 40} /> : children}
      </CardContent>
    </Card>
  )
}

/** The card's options menu, behind one small button at the right of the title. */
function CardMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="ml-auto size-6 shrink-0 text-muted-foreground hover:text-foreground" aria-label={`${label} options`} />}>
        <Ellipsis className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-52">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A labelled set of choices in a card menu. */
export function MenuChoice<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={value} onValueChange={v => onChange(v as T)}>
        {options.map(o => <DropdownMenuRadioItem key={o.value} value={o.value}>{o.label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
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
    <div className="-mx-1.5 mb-1 flex flex-wrap gap-0.5">
      {items.length > 1 && items.map(it => {
        const off = hidden?.has(it.key) ?? false
        return (
          <button key={it.key} type="button" aria-pressed={!off} disabled={!onToggle}
            onClick={() => onToggle?.(it.key)}
            className={cn("inline-flex h-6 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-[color,background-color,opacity] enabled:hover:bg-accent enabled:hover:text-foreground disabled:cursor-default",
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
    <ul className="grid max-h-48 grid-cols-[minmax(0,42%)_minmax(40px,1fr)_auto] content-start items-center gap-x-2.5 gap-y-[6px] overflow-y-auto pr-1 text-xs">
      {rows.map(r => {
        const failedShare = r.failed ? r.failed / r.n : 0
        return (
          <li key={r.label} className="contents">
            <span className="truncate" title={r.label}>{r.label}</span>
            <span className="flex h-1.5 overflow-hidden rounded-full bg-track" aria-hidden>
              <span className="flex h-full min-w-[3px] gap-[2px] overflow-hidden rounded-full" style={{ width: `${(100 * r.n) / max}%` }}>
                <b className="h-full flex-1 bg-chart-1" />
                {failedShare > 0 && <b className="h-full bg-critical" style={{ flexBasis: `${Math.max(failedShare * 100, 2)}%` }} />}
              </span>
            </span>
            <span className="numeric text-right font-medium whitespace-nowrap">
              {fmt(r.n)}
              {r.note && <small className="ml-1.5 text-xs font-normal text-muted-foreground">{r.note}</small>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
