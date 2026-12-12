import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { Toaster } from "@/components/ui/sonner"
import { Footer, TopBar } from "@/components/shell"
import { SectionBoundary } from "@/components/section-boundary"
import { FigureCard, figures } from "@/components/cards/figures"
import { NoSeats, RunningNow, SeatLimits } from "@/components/cards/now"
import { ConcurrencyCard, CostliestSessions, SessionsTable } from "@/components/cards/sessions"
import { CallsPerPromptCard, DelegateCard, PromptsCard } from "@/components/cards/rhythm"
import { BusyCard, RunReplyCard, SupervisorCard } from "@/components/cards/supervisor"
import { ProjectsCard, SplitCard } from "@/components/cards/where"
import { MergedPrs, OpenPrs, TwoYears } from "@/components/cards/shipping"
import { ApiErrors, ContextPressure, McpServers, ShellCommands, Skills, TopTools } from "@/components/cards/health"
import { YearCard } from "@/components/cards/history"
import { Spend, CacheTrend } from "@/components/panels/tokens"
import { PromptClock } from "@/components/panels/activity"
import { Adoption, TimeToMerge } from "@/components/panels/prs"
import { FailingTools } from "@/components/panels/tools"
import { ArtifactList, ArtifactPublishes } from "@/components/panels/artifacts"
import { useDashboard } from "@/lib/use-dashboard"
import type { Dashboard } from "@/lib/types"

const SPAN = {
  2: "md:col-span-2 xl:col-span-2",
  3: "md:col-span-3 xl:col-span-3",
  4: "md:col-span-3 xl:col-span-4",
  6: "md:col-span-6 xl:col-span-6",
} as const

/** One card's place on the board; a card that fails to draw fails alone. */
function Cell({ span, name, children }: { span: keyof typeof SPAN; name: string; children: ReactNode }) {
  return <div className={cn("min-w-0", SPAN[span])}><SectionBoundary name={name}>{children}</SectionBoundary></div>
}

function Board({ d }: { d: Dashboard }) {
  const seats = d.seats.current
  return (
    <div className="grid grid-flow-dense grid-cols-1 gap-3 md:grid-cols-6 xl:grid-cols-12">
      {figures(d).map(f => <Cell key={f.label} span={2} name={f.label}><FigureCard f={f} /></Cell>)}

      <Cell span={4} name="Running now"><RunningNow d={d} /></Cell>
      {seats.length ? seats.slice(0, 2).map(s => <Cell key={s.n} span={4} name={`Seat ${s.n}`}><SeatLimits d={d} seat={s} /></Cell>)
        : <Cell span={4} name="Limits"><NoSeats /></Cell>}

      <Cell span={6} name="Supervisor"><SupervisorCard d={d} /></Cell>
      <Cell span={3} name="How busy you were"><BusyCard d={d} /></Cell>
      <Cell span={3} name="Sessions at once"><ConcurrencyCard d={d} /></Cell>

      <Cell span={6} name="Spend"><Spend d={d} /></Cell>
      <Cell span={6} name="Costliest sessions"><CostliestSessions d={d} /></Cell>

      <Cell span={3} name="When you prompt"><PromptClock m={d.breakdowns.heatmap} /></Cell>
      <Cell span={3} name="Prompts"><PromptsCard d={d} /></Cell>
      <Cell span={3} name="Agent run and your reply"><RunReplyCard d={d} /></Cell>
      <Cell span={3} name="Tool calls per prompt"><CallsPerPromptCard d={d} /></Cell>

      <Cell span={3} name="Cache hit rate"><CacheTrend d={d} /></Cell>
      <Cell span={3} name="Spend split"><SplitCard d={d} /></Cell>
      <Cell span={3} name="Projects"><ProjectsCard d={d} /></Cell>
      <Cell span={3} name="How sessions start"><DelegateCard d={d} /></Cell>

      <Cell span={6} name="Merged PRs, two years"><TwoYears d={d} /></Cell>
      <Cell span={3} name="Time to merge"><TimeToMerge d={d} /></Cell>
      <Cell span={3} name="Claude Code share"><Adoption d={d} /></Cell>

      <Cell span={3} name="Failing tools"><FailingTools d={d} /></Cell>
      <Cell span={3} name="Context pressure"><ContextPressure d={d} /></Cell>
      <Cell span={3} name="API errors"><ApiErrors d={d} /></Cell>
      <Cell span={3} name="MCP servers"><McpServers d={d} /></Cell>

      <Cell span={4} name="My open PRs"><OpenPrs d={d} /></Cell>
      <Cell span={4} name="Merged in this range"><MergedPrs d={d} /></Cell>
      <Cell span={4} name="Artifact publishes"><ArtifactPublishes d={d} /></Cell>

      <Cell span={6} name="Sessions"><SessionsTable d={d} /></Cell>
      <Cell span={3} name="Top tools"><TopTools d={d} /></Cell>
      <Cell span={3} name="Shell commands"><ShellCommands d={d} /></Cell>

      <Cell span={6} name="Spend by day"><YearCard d={d} measure="cost" /></Cell>
      <Cell span={6} name="Prompts by day"><YearCard d={d} measure="prompts" /></Cell>

      <Cell span={6} name="Artifacts"><ArtifactList d={d} /></Cell>
      <Cell span={6} name="Skills"><Skills d={d} /></Cell>
    </div>
  )
}

function Loading() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-6 xl:grid-cols-12">
      {[2, 2, 2, 2, 2, 2, 4, 4, 4, 6, 6].map((s, i) => <Skeleton key={i} className={cn("h-32 rounded-lg", SPAN[s as keyof typeof SPAN])} />)}
    </div>
  )
}

export function App() {
  const { data, filters, setFilter, fetchedAt, failing, loading, mode, setRefreshMode, refresh, refreshing } = useDashboard()
  return (
    <>
      <a href="#main" className="fixed top-3 left-3 z-50 -translate-y-24 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:translate-y-0">
        Skip to the dashboard
      </a>
      <TopBar d={data} filters={filters} setFilter={setFilter} fetchedAt={fetchedAt} failing={failing}
        mode={mode} setRefreshMode={setRefreshMode} refresh={refresh} refreshing={refreshing} />
      <main id="main" tabIndex={-1} aria-busy={loading} aria-label="Dashboard"
        className="w-full px-3 pt-3 pb-6 outline-none transition-opacity duration-200 data-[busy=true]:opacity-75 md:px-4"
        data-busy={loading && !!data}>
        {data ? <Board d={data} /> : <Loading />}
      </main>
      {data && <Footer d={data} />}
      <Toaster position="bottom-center" />
    </>
  )
}
