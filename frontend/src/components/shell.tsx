import { useEffect, useState, type ReactNode } from "react"
import { Activity, Coins, FileText, GitPullRequest, Gauge, LayoutDashboard, Monitor, Moon, SquareTerminal, Sun } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, SidebarTrigger,
} from "@/components/ui/sidebar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmt, scopeText } from "@/lib/format"
import { useTheme, type ThemeChoice } from "@/lib/theme"
import { useNow, type Filters } from "@/lib/use-dashboard"
import { SectionBoundary } from "@/components/section-boundary"
import { RANGES, type Dashboard, type Range } from "@/lib/types"

export const SECTIONS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "seats", label: "Seats", icon: Gauge },
  { id: "tokens", label: "Tokens and cost", icon: Coins },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "tools", label: "Tools", icon: SquareTerminal },
  { id: "prs", label: "Pull requests", icon: GitPullRequest },
  { id: "artifacts", label: "Artifacts", icon: FileText },
] as const

const STALE_MS = 90_000
const ALL = "all"

/** The section crossing the upper part of the viewport. */
function useActiveSection(ready: boolean) {
  const [active, setActive] = useState<string>(SECTIONS[0].id)
  useEffect(() => {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) setActive(e.target.id)
    }, { rootMargin: "-20% 0px -70% 0px" })
    SECTIONS.forEach(s => {
      const el = document.getElementById(s.id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [ready])
  return active
}

function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <rect x="1" y="9" width="3" height="6" rx="1" fill="#338ced" />
      <rect x="6.5" y="5" width="3" height="10" rx="1" fill="#338ced" />
      <rect x="12" y="1" width="3" height="14" rx="1" fill="#e76624" />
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
    <ToggleGroup aria-label="Theme" value={[theme]} spacing={0}
      onValueChange={(v, e) => v[0] && setTheme(v[0] as ThemeChoice, (e.event.target as Element | null)?.closest("button"))}
      className="w-full rounded-lg bg-sidebar-accent/60 p-0.5 group-data-[collapsible=icon]:flex-col">
      {THEMES.map(t => (
        <ToggleGroupItem key={t.value} value={t.value} aria-label={t.label} title={t.label}
          className="h-7 flex-1 rounded-md! text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground data-pressed:bg-sidebar-accent data-pressed:text-sidebar-foreground">
          <t.icon className="size-4" />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** `ready` is true once the sections below the overview exist, so they can be observed. */
export function AppSidebar({ ready }: { ready: boolean }) {
  const active = useActiveSection(ready)
  return (
    <Sidebar collapsible="icon" className="border-r-0">
      <SidebarHeader className="px-3 pt-4">
        <a href="#overview" className="flex items-center gap-2.5 rounded-md px-1 py-1 outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <Mark className="size-5 shrink-0" />
          <span className="truncate text-[15px] font-semibold tracking-tight group-data-[collapsible=icon]:hidden">Claude dashboard</span>
        </a>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="text-sidebar-muted">Sections</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {SECTIONS.map(s => (
                <SidebarMenuItem key={s.id}>
                  <SidebarMenuButton isActive={active === s.id} tooltip={s.label}
                    className="text-sidebar-muted data-active:[&_svg]:text-sidebar-primary"
                    render={<a href={`#${s.id}`} aria-current={active === s.id ? "location" : undefined} />}>
                    <s.icon />
                    <span>{s.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="px-3 pb-4">
        <ThemeSwitch />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

function Live({ fetchedAt, failing }: { fetchedAt: number; failing: boolean }) {
  const now = useNow()
  const state = failing ? "down" : !fetchedAt ? "wait" : now - fetchedAt > STALE_MS ? "stale" : "live"
  return (
    <span className="numeric inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      <i aria-hidden className={cn("size-[7px]", state === "down" ? "rounded-[1.5px] bg-critical" : "rounded-full",
        state === "live" && "bg-good", state === "stale" && "bg-warning", state === "wait" && "bg-muted-foreground/50")} />
      {state === "down" ? "Server unreachable, retrying" : fetchedAt ? `Updated ${fmt.ago(fetchedAt)}` : "Connecting"}
    </span>
  )
}

function FilterSelect({ label, value, onChange, items }: {
  label: string
  value: string
  onChange: (v: string) => void
  items: { value: string; label: string }[]
}) {
  const all = [{ value: ALL, label: `All ${label.toLowerCase()}s` }, ...items]
  return (
    <Select items={all} value={value || ALL} onValueChange={v => onChange(!v || v === ALL ? "" : String(v))}>
      <SelectTrigger aria-label={label} size="sm" className="h-8 max-w-60 min-w-0 flex-1 bg-card sm:flex-none">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {all.map(it => <SelectItem key={it.value} value={it.value}>{it.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export function Topbar({ d, filters, setFilter, fetchedAt, failing }: {
  d: Dashboard | null
  filters: Filters
  setFilter: <K extends keyof Filters>(k: K, v: Filters[K]) => void
  fetchedAt: number
  failing: boolean
}) {
  const seatName = (n: number) => (n === 1 ? "Seat 1 · home" : `Seat ${n}`)
  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background/95 px-4 py-3 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 md:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="h-4" />
        <span className="text-[15px] font-semibold tracking-tight whitespace-nowrap">{d ? scopeText(d) : "Last 7 days"}</span>
        <Live fetchedAt={fetchedAt} failing={failing} />
      </div>
      <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <ToggleGroup variant="outline" size="sm" spacing={0} aria-label="Time range" value={[filters.range]}
          onValueChange={v => v[0] && setFilter("range", v[0] as Range)} className="w-full bg-card sm:w-auto">
          {RANGES.map(r => <ToggleGroupItem key={r} value={r} className="numeric flex-1 px-3 text-xs sm:flex-none">{r}</ToggleGroupItem>)}
        </ToggleGroup>
        <FilterSelect label="Seat" value={filters.account} onChange={v => setFilter("account", v)}
          items={(d?.filters.accounts ?? []).map(a => ({ value: String(a.n), label: seatName(a.n) }))} />
        <FilterSelect label="Project" value={filters.project} onChange={v => setFilter("project", v)}
          items={(d?.filters.projects ?? []).map(p => ({ value: p, label: p }))} />
      </div>
    </header>
  )
}

export function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-10 first:mt-0">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={`${id}-h`} className="text-xl font-semibold tracking-tight">{title}</h2>
        {note && <p className="text-[13px] text-muted-foreground">{note}</p>}
      </div>
      <SectionBoundary name={title}>{children}</SectionBoundary>
    </section>
  )
}

export function Footer({ d }: { d: Dashboard }) {
  const h = d.health
  return (
    <footer className="numeric mx-auto grid w-full max-w-[1640px] gap-2 border-t px-4 pt-4 pb-8 text-xs text-muted-foreground md:px-8">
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
    </footer>
  )
}
