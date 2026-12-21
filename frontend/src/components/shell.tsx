import { Monitor, Moon, RefreshCw, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger, ComboboxValue } from "@/components/ui/combobox"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmt, scopeText, UNIT_LABELS } from "@/lib/format"
import { useTheme, type ThemeChoice } from "@/lib/theme"
import { REFRESH_MODES, refreshEvery, useNow, type Filters, type RefreshMode } from "@/lib/use-dashboard"
import { control, segmented } from "@/components/controls"
import { seatName } from "@/components/panels/seats"
import { RANGES, type Dashboard, type Range, type Unit } from "@/lib/types"

const STALE_INTERVALS = 3
const ALL = "all"

function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <rect x="1" y="9" width="3" height="6" rx="1" fill="#89b4fa" />
      <rect x="6.5" y="5" width="3" height="10" rx="1" fill="#89b4fa" />
      <rect x="12" y="1" width="3" height="14" rx="1" fill="#cba6f7" />
    </svg>
  )
}

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "Match the system", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
]

function ThemeSwitch() {
  const { theme, setTheme } = useTheme()
  return (
    <ToggleGroup aria-label="Theme" value={[theme]} spacing={0.5} size="sm"
      onValueChange={(v, e) => v[0] && setTheme(v[0] as ThemeChoice, (e.event.target as Element | null)?.closest("button"))}
      className={segmented.group}>
      {THEMES.map(t => (
        <ToggleGroupItem key={t.value} value={t.value} aria-label={t.label} title={t.label} className={cn(segmented.item, "px-2.5")}>
          <t.icon className="size-3.5" />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** How fresh the numbers are. Stale is only a warning when the page should be polling. */
function Live({ fetchedAt, failing, mode }: { fetchedAt: number; failing: boolean; mode: RefreshMode }) {
  const now = useNow()
  const every = refreshEvery(mode)
  const state = failing ? "down" : !fetchedAt ? "wait" : every && now - fetchedAt > STALE_INTERVALS * every ? "stale" : "live"
  return (
    <span className="numeric inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      <i aria-hidden className={cn("size-[7px]", state === "down" ? "rounded-[1.5px] bg-critical" : "rounded-full",
        state === "live" && "bg-good", state === "stale" && "bg-warning", state === "wait" && "bg-muted-foreground/50")} />
      {state === "down" ? "Server unreachable" : fetchedAt ? `Updated ${fmt.ago(fetchedAt)}` : "Connecting"}
    </span>
  )
}

function RefreshControl({ mode, setMode, refresh, refreshing }: {
  mode: RefreshMode
  setMode: (m: RefreshMode) => void
  refresh: () => void
  refreshing: boolean
}) {
  const items = REFRESH_MODES.map(m => ({ value: m.value, label: m.label }))
  return (
    <span className="inline-flex items-center">
      <Button variant="ghost" size="icon-sm" aria-label="Refresh now" title="Refresh now" onClick={refresh} disabled={refreshing}
        className={cn(control, "text-muted-foreground")}>
        <RefreshCw className={cn("size-3.5", refreshing && "animate-spin motion-reduce:animate-none")} />
      </Button>
      <Select items={items} value={mode} onValueChange={v => v && setMode(v as RefreshMode)}>
        <SelectTrigger aria-label="Refresh" size="sm" className={cn(control, "h-7 border-transparent bg-transparent px-2.5 text-xs text-muted-foreground shadow-none dark:bg-transparent")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start" className={MENU}>
          {items.map(it => <SelectItem key={it.value} value={it.value}>{it.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </span>
  )
}

const MENU = "w-auto min-w-(--anchor-width) max-w-[min(24rem,calc(100vw-2rem))] outline-none"

function FilterSelect({ label, value, onChange, items }: {
  label: string
  value: string
  onChange: (v: string) => void
  items: { value: string; label: string }[]
}) {
  const all = [{ value: ALL, label: `All ${label.toLowerCase()}s` }, ...items]
  return (
    <Select items={all} value={value || ALL} onValueChange={v => onChange(!v || v === ALL ? "" : String(v))}>
      <SelectTrigger aria-label={label} size="sm" className={cn(control, "h-7 max-w-none min-w-0 flex-1 basis-[calc(50%-0.25rem)] bg-card text-xs sm:max-w-60 sm:flex-none sm:basis-auto")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end" className={MENU}>
        {all.map(it => <SelectItem key={it.value} value={it.value}>{it.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

type Option = { value: string; label: string }

/** Projects run to dozens, so the picker filters as you type. */
function ProjectPicker({ value, onChange, projects }: { value: string; onChange: (v: string) => void; projects: string[] }) {
  const items: Option[] = [{ value: ALL, label: "All projects" }, ...projects.map(p => ({ value: p, label: p }))]
  const selected = items.find(i => i.value === (value || ALL)) ?? items[0]
  return (
    <Combobox items={items} value={selected} onValueChange={(v: Option | null) => onChange(!v || v.value === ALL ? "" : v.value)}
      isItemEqualToValue={(a: Option, b: Option) => a.value === b.value}>
      <ComboboxTrigger aria-label="Project"
        render={<Button variant="outline" size="sm" className={cn(control, "h-7 max-w-none min-w-0 flex-1 basis-[calc(50%-0.25rem)] justify-between gap-1.5 bg-card px-2.5 text-xs font-normal sm:max-w-60 sm:flex-none sm:basis-auto")} />}>
        <span className="truncate"><ComboboxValue /></span>
      </ComboboxTrigger>
      <ComboboxContent align="end" className="w-72 min-w-(--anchor-width) max-w-[calc(100vw-2rem)] outline-none">
        <ComboboxInput showTrigger={false} placeholder="Search projects" aria-label="Search projects" />
        <ComboboxEmpty>No project matches.</ComboboxEmpty>
        <ComboboxList>
          {(it: Option) => (
            <ComboboxItem key={it.value} value={it} title={it.label}>
              <span className="truncate">{it.label}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** The control bar: brand, scope and filters, freshness, refresh and theme, in one row that wraps on narrow screens. */
export function TopBar({ d, filters, setFilter, fetchedAt, failing, mode, setRefreshMode, refresh, refreshing }: {
  d: Dashboard | null
  filters: Filters
  setFilter: <K extends keyof Filters>(k: K, v: Filters[K]) => void
  fetchedAt: number
  failing: boolean
  mode: RefreshMode
  setRefreshMode: (m: RefreshMode) => void
  refresh: () => void
  refreshing: boolean
}) {
  return (
    <header className="dark relative top-0 z-30 border-b bg-header text-foreground md:sticky">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 md:px-4">
        <span className="flex items-center gap-2 pr-1 text-sm font-bold tracking-tight whitespace-nowrap">
          <Mark className="size-[18px]" />Claude dashboard
        </span>
        <span className="text-[13px] font-medium whitespace-nowrap text-muted-foreground">{d ? scopeText(d) : "Last 7 days"}</span>
        <ToggleGroup size="sm" spacing={0.5} aria-label="Time range" value={[filters.range]}
          onValueChange={v => v[0] && setFilter("range", v[0] as Range)} className={segmented.group}>
          {RANGES.map(r => <ToggleGroupItem key={r} value={r} className={cn(segmented.item, "numeric")}>{r}</ToggleGroupItem>)}
        </ToggleGroup>
        {d?.units && d.units.length > 1 && (
          <ToggleGroup size="sm" spacing={0.5} aria-label="Bucket size" value={[d.unit]}
            onValueChange={v => v[0] && setFilter("unit", v[0] as Unit)} className={segmented.group}>
            {d.units.map(u => <ToggleGroupItem key={u} value={u} className={segmented.item}>{UNIT_LABELS[u]}</ToggleGroupItem>)}
          </ToggleGroup>
        )}
        <FilterSelect label="Seat" value={filters.account} onChange={v => setFilter("account", v)}
          items={(d?.filters.accounts ?? []).map(a => ({ value: String(a.n), label: seatName(a.n) }))} />
        <ProjectPicker value={filters.project} onChange={v => setFilter("project", v)} projects={d?.filters.projects ?? []} />
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <Live fetchedAt={fetchedAt} failing={failing} mode={mode} />
          <RefreshControl mode={mode} setMode={setRefreshMode} refresh={refresh} refreshing={refreshing} />
          <ThemeSwitch />
        </span>
      </div>
    </header>
  )
}

/** Models the price table does not list: what each counts as, and what to do about it. */
function UnpricedNote({ models }: { models: NonNullable<Dashboard["unpriced"]> }) {
  return (
    <p>
      {models.map(m => (
        <span key={m.id}>
          {m.priced_as == null
            ? <>No price for <code className="font-mono">{m.id}</code>: its {fmt.int(m.responses)} responses ({fmt.compact(m.tokens)} tokens) in this range count as $0. </>
            : <><code className="font-mono">{m.id}</code> is not in the price table: its {fmt.int(m.responses)} responses in this range are priced as <code className="font-mono">{m.priced_as}</code>, {fmt.usd(m.cost)}. </>}
        </span>
      ))}
      Add {models.length > 1 ? "them" : "it"} to <code className="font-mono">PRICES</code> in <code className="font-mono">claude_dashboard/config.py</code> and restart: the stored costs are recomputed.
    </p>
  )
}

/** What the transcript reader used, could not use, and met for the first time. */
function ReaderNote({ r }: { r: NonNullable<Dashboard["reader"]> }) {
  const share = (s: { lines: number; used: number }) => (s.lines ? fmt.pct(s.used / s.lines) : "–")
  return (
    <p>
      Transcript reader, last 7 days: used {fmt.int(r.week.used)} of {fmt.int(r.week.lines)} lines ({share(r.week)}
      {r.before.lines > 0 && <>, {share(r.before)} in the 28 days before</>}).{" "}
      <span className={cn(r.week.unusable > 0 && "text-critical")}>
        {r.week.unusable > 0
          ? <>{fmt.int(r.week.unusable)} records it reads were in a shape it could not use: {r.unusable.map(t => `${t.type} (${fmt.int(t.n)})`).join(", ")}.</>
          : <>None were in a shape it could not use.</>}
      </span>
      {r.new_types.length > 0 && <> Record types first met in the last 14 days: {r.new_types.map(t => `${t.type} (${fmt.int(t.n)})`).join(", ")}.</>}
    </p>
  )
}

export function Footer({ d }: { d: Dashboard }) {
  const h = d.health
  return (
    <footer className="numeric grid w-full gap-2 border-t px-3 pt-4 pb-8 text-xs text-muted-foreground md:px-4">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {Object.entries(d.status).map(([name, st]) => (
          <span key={name} className={cn("inline-flex items-center gap-1.5", st.error && "text-critical")}>
            <i aria-hidden className={cn("size-1.5", st.error ? "rounded-[1px] bg-critical" : st.last_ok ? "rounded-full bg-good" : "rounded-full bg-muted-foreground/50")} />
            {name}: {st.error ? `failed ${fmt.ago((st.last_error ?? 0) * 1000)} (${st.error})` : st.last_ok ? `ok ${fmt.ago(st.last_ok * 1000)}` : "waiting"}
          </span>
        ))}
      </div>
      <p>
        Transcripts since {fmt.when(h.first_message)}, prompts since {fmt.when(h.first_prompt)}.{" "}
        {fmt.int(h.rows.messages)} responses, {fmt.int(h.rows.tool_calls)} tool calls, {fmt.int(h.rows.prs)} PRs.{" "}
        Store {fmt.compact(h.db_bytes)}B. Query {d.query_ms} ms.
      </p>
      {d.reader && <ReaderNote r={d.reader} />}
      {d.unpriced && <UnpricedNote models={d.unpriced} />}
    </footer>
  )
}
