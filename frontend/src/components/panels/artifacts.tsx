import { ChartCard, DataTable, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { TimeCard } from "@/components/charts/time-chart"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))
const safeUrl = (u: string) => (/^https:\/\/[^\s"'<>]+$/.test(u) ? u : undefined)

export function ArtifactPublishes({ d }: { d: Dashboard }) {
  const series: SeriesDef[] = [
    { key: "new", label: "New", color: "var(--chart-1)", values: d.series.artifacts_new },
    { key: "update", label: "Update", color: "var(--chart-2)", values: d.series.artifacts_updated },
  ]
  return (
    <TimeCard id="artifacts" title="Artifact publishes" figure={fmt.int(d.kpis.artifacts)} description="Artifact tool calls and publish-artifact runs"
      d={d} series={series} fmt={intFmt} compare={d.previous_series?.artifacts} />
  )
}

export function ArtifactList({ d }: { d: Dashboard }) {
  return (
    <ChartCard title="Artifacts" figure={fmt.int(d.tables.artifacts.length)}>
      <DataTable rows={d.tables.artifacts} rowKey={r => r.url} sortKey="last"
        columns={[
          { key: "path", label: "Artifact", className: "max-w-48 truncate", sortValue: r => r.path ?? r.url, render: r => {
            const name = (r.path ? r.path.split("/").pop() : "") || r.url.split("/").pop()
            const href = safeUrl(r.url)
            return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-link hover:underline" title={r.session_title ?? ""}>{name}</a> : name
          } },
          { key: "session", label: "Session", className: "max-w-48 truncate", sortValue: r => r.session_title ?? "", render: r => r.session_title || "–" },
          { key: "publishes", label: "Publishes", num: true, sortValue: r => r.publishes, render: r => fmt.int(r.publishes) },
          { key: "last", label: "Last", sortValue: r => r.last, render: r => fmt.ago(r.last) },
        ]} />
    </ChartCard>
  )
}
