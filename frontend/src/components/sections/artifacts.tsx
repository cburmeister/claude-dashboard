import { ChartCard, DataTable, Legend, TimeBars, seriesTable, type Fmt, type SeriesDef } from "@/components/charts/kit"
import { fmt } from "@/lib/format"
import type { Dashboard } from "@/lib/types"

const intFmt: Fmt = (v, full) => (full ? fmt.int(v) : fmt.compact(v))
const safeUrl = (u: string) => (/^https:\/\/[^\s"'<>]+$/.test(u) ? u : undefined)

export function Artifacts({ d }: { d: Dashboard }) {
  const series: SeriesDef[] = [
    { key: "new", label: "New", color: "var(--chart-1)", values: d.series.artifacts_new },
    { key: "update", label: "Update", color: "var(--chart-2)", values: d.series.artifacts_updated },
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard title="Artifact publishes" description="From Artifact tool calls and publish-artifact runs in Claude Code." table={seriesTable(d, series, intFmt)}>
        <Legend items={series} />
        <TimeBars d={d} series={series} fmt={intFmt} />
      </ChartCard>
      <ChartCard title="Artifacts">
        <DataTable rows={d.tables.artifacts} rowKey={r => r.url} sortKey="last"
          columns={[
            { key: "path", label: "Artifact", className: "max-w-64 truncate", sortValue: r => r.path ?? r.url, render: r => {
              const name = (r.path ? r.path.split("/").pop() : "") || r.url.split("/").pop()
              const href = safeUrl(r.url)
              return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-link hover:underline" title={r.session_title ?? ""}>{name}</a> : name
            } },
            { key: "session", label: "Session", className: "max-w-64 truncate", sortValue: r => r.session_title ?? "", render: r => r.session_title || "–" },
            { key: "publishes", label: "Publishes", num: true, sortValue: r => r.publishes, render: r => fmt.int(r.publishes) },
            { key: "last", label: "Last", sortValue: r => r.last, render: r => fmt.ago(r.last) },
          ]} />
      </ChartCard>
    </div>
  )
}
