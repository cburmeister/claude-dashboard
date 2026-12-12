import { Skeleton } from "@/components/ui/skeleton"
import { Toaster } from "@/components/ui/sonner"
import { Footer, Section, TopBar } from "@/components/shell"
import { Now, nowSummary } from "@/components/story/now"
import { Period, periodSummary } from "@/components/story/period"
import { Sessions, sessionsSummary } from "@/components/story/sessions"
import { Rhythm, rhythmSummary } from "@/components/story/rhythm"
import { Where, whereSummary } from "@/components/story/where"
import { Shipping, shippingSummary } from "@/components/story/shipping"
import { Health, healthSummary } from "@/components/story/health"
import { History, historySummary } from "@/components/story/history"
import { useDashboard } from "@/lib/use-dashboard"
import type { Dashboard } from "@/lib/types"

function Loading() {
  return (
    <div className="grid gap-4 pt-4">
      <Skeleton className="h-8 w-80" />
      <div className="grid gap-4 xl:grid-cols-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-64 rounded-xl" />)}</div>
    </div>
  )
}

function Story({ d, now }: { d: Dashboard; now: number }) {
  return (
    <>
      <Section id="now" title="Now" lead={nowSummary(d, now)}><Now d={d} /></Section>
      <Section id="period" title="This period" lead={periodSummary(d)}><Period d={d} /></Section>
      <Section id="sessions" title="Sessions" lead={sessionsSummary(d)}><Sessions d={d} /></Section>
      <Section id="rhythm" title="Rhythm" lead={rhythmSummary(d)}><Rhythm d={d} /></Section>
      <Section id="where" title="Where it goes" lead={whereSummary(d)}><Where d={d} /></Section>
      <Section id="shipping" title="Shipping" lead={shippingSummary(d)}><Shipping d={d} /></Section>
      <Section id="health" title="Health" lead={healthSummary(d)}><Health d={d} /></Section>
      <Section id="history" title="History" lead={historySummary(d)}><History d={d} /></Section>
    </>
  )
}

export function App() {
  const { data, filters, setFilter, fetchedAt, failing, loading, mode, setRefreshMode, refresh, refreshing } = useDashboard()
  return (
    <>
      <a href="#main" className="fixed top-3 left-3 z-50 -translate-y-24 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:translate-y-0">
        Skip to the dashboard
      </a>
      <TopBar d={data} ready={data != null} filters={filters} setFilter={setFilter} fetchedAt={fetchedAt} failing={failing}
        mode={mode} setRefreshMode={setRefreshMode} refresh={refresh} refreshing={refreshing} />
      <main id="main" tabIndex={-1} aria-busy={loading}
        className="mx-auto w-full max-w-[1680px] px-4 pt-6 pb-16 outline-none transition-opacity duration-200 data-[busy=true]:opacity-75 md:px-8"
        data-busy={loading && !!data}>
        {data ? <Story d={data} now={fetchedAt || data.now} /> : <Loading />}
      </main>
      {data && <Footer d={data} />}
      <Toaster position="bottom-center" />
    </>
  )
}
