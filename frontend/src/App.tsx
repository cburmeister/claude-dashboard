import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AppSidebar, Footer, Section, Topbar } from "@/components/shell"
import { Overview } from "@/components/sections/overview"
import { Insights } from "@/components/sections/insights"
import { Seats } from "@/components/sections/seats"
import { Tokens } from "@/components/sections/tokens"
import { Activity } from "@/components/sections/activity"
import { Tools } from "@/components/sections/tools"
import { PullRequests } from "@/components/sections/prs"
import { Artifacts } from "@/components/sections/artifacts"
import { fmt, RANGE_WORDS } from "@/lib/format"
import { useDashboard } from "@/lib/use-dashboard"
import type { Dashboard } from "@/lib/types"

function Loading() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-72 rounded-xl" />)}
    </div>
  )
}

function Body({ d }: { d: Dashboard }) {
  return (
    <>
      <Section id="seats" title="Seats" note={d.seats.since ? `History since ${fmt.when(d.seats.since)}` : "No history yet"}>
        <Seats d={d} />
      </Section>
      <Section id="tokens" title="Tokens and cost"><Tokens d={d} /></Section>
      <Section id="activity" title="Activity"><Activity d={d} /></Section>
      <Section id="tools" title="Tools"><Tools d={d} /></Section>
      <Section id="prs" title="Pull requests"><PullRequests d={d} /></Section>
      <Section id="artifacts" title="Artifacts"><Artifacts d={d} /></Section>
    </>
  )
}

export function App() {
  const { data, filters, setFilter, fetchedAt, failing, loading, mode, setRefreshMode, refresh, refreshing } = useDashboard()
  return (
    <TooltipProvider>
      <SidebarProvider>
        <a href="#main" className="fixed top-3 left-3 z-50 -translate-y-24 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:translate-y-0">
          Skip to the dashboard
        </a>
        <AppSidebar ready={data != null} />
        <SidebarInset className="min-w-0">
          <Topbar d={data} filters={filters} setFilter={setFilter} fetchedAt={fetchedAt} failing={failing}
            mode={mode} setRefreshMode={setRefreshMode} refresh={refresh} refreshing={refreshing} />
          <main id="main" tabIndex={-1} aria-busy={loading}
            className="mx-auto w-full max-w-[1640px] px-4 pt-6 pb-10 outline-none transition-opacity duration-200 data-[busy=true]:opacity-75 md:px-8"
            data-busy={loading && !!data}>
            <Section id="overview" title="Overview" note={data ? `Change is against the previous ${RANGE_WORDS[data.range]}.` : undefined}>
              <div className="grid gap-4">
                {data && <Insights d={data} now={fetchedAt || data.now} />}
                <Overview d={data} />
              </div>
            </Section>
            {data ? <Body d={data} /> : <div className="mt-10"><Loading /></div>}
          </main>
          {data && <Footer d={data} />}
        </SidebarInset>
        <Toaster position="bottom-center" />
      </SidebarProvider>
    </TooltipProvider>
  )
}
