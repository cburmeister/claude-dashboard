export type Range = "24h" | "7d" | "30d" | "90d" | "1y"
export type Unit = "hour" | "day" | "week"
export const RANGES: Range[] = ["24h", "7d", "30d", "90d", "1y"]

export type Kpis = {
  cost: number
  output: number
  tokens: number
  cache_hit: number | null
  sessions: number
  prompts: number
  busy_hours: number
  tool_calls: number
  tool_error_rate: number | null
  compactions: number
  artifacts: number
  artifacts_distinct: number
  prs_merged: number
  prs_opened: number
  reviews_given: number
  ttm_median_h: number | null
  ready_to_merge_median_h: number | null
  first_review_median_h: number | null
}

type Counted = { label: string; n: number; errors: number }

export type Series = {
  tokens: { input: number[]; output: number[]; cache_read: number[]; cache_write: number[]; thinking: number[] }
  cache_hit: (number | null)[]
  models: string[]
  cost_by_model: Record<string, number[]>
  output_by_model: Record<string, number[]>
  sessions: number[]
  prompts: number[]
  commands: number[]
  busy_hours: number[]
  tool_calls: number[]
  subagent_tool_calls: number[]
  tool_errors: number[]
  artifacts_new: number[]
  artifacts_updated: number[]
  prs_opened: number[]
  prs_merged_claude: number[]
  prs_merged_other: number[]
  reviews_given: number[]
  ttm_median_h: (number | null)[]
  ready_to_merge_median_h: (number | null)[]
  ttm_histogram: { label: string; n: number }[]
  ttm_points: [number, number, number, string][]
  seats?: string[]
  projects?: string[]
  cost_by_seat?: Record<string, number[]>
  output_by_seat?: Record<string, number[]>
  cost_by_project?: Record<string, number[]>
  output_by_project?: Record<string, number[]>
}

export type PreviousSeries = {
  x: number[]
  cost: number[]
  output: number[]
  tokens: number[]
  cache_hit: (number | null)[]
  sessions: number[]
  prompts: number[]
  busy_hours: number[]
  tool_calls: number[]
  prs_merged: number[]
  reviews_given: number[]
  artifacts: number[]
}

export type Limit = { kind: string; percent: number; severity: string; resets_at: number | null }

export type Seat = {
  n: number
  email: string | null
  role: string | null
  updated: number | null
  limits: Limit[]
  extra: { used: number; limit: number | null; currency: string } | null
  /** The lower-numbered seat signed in as the same account, when there is one. */
  same_as?: number | null
}

export type Session = {
  session_id: string
  title: string | null
  project: string
  account: number | null
  started: number
  last: number
  busy: number
  cost: number
  output: number
  tools: number
  context: number
  compactions: number
  models: string[]
}

export type OpenPr = {
  repo: string
  number: number
  title: string
  url: string
  draft: number
  created: number
  reviews: number
  additions: number
  deletions: number
}

export type MergedPr = {
  repo: string
  number: number
  title: string
  url: string
  created: number
  merged: number
  claude: number
}

export type Artifact = {
  url: string
  path: string | null
  first: number
  last: number
  publishes: number
  session_title: string | null
}

export type TaskStatus = {
  interval: number
  last_ok: number | null
  last_error: number | null
  error: string | null
  duration_ms: number | null
}

/** A model with responses in range that the price table does not list. */
export type Unpriced = {
  model: string
  id: string
  /** The table entry whose price it borrows, a guess. Null when it has no price and counts as $0. */
  priced_as: string | null
  responses: number
  tokens: number
  cost: number
}

type ReaderSpan = { lines: number; used: number; unusable: number }

/** What the transcript reader did with the lines it read: the last 7 days against the 28 before. */
export type Reader = {
  since: number
  week: ReaderSpan
  before: ReaderSpan
  unusable: { type: string; n: number }[]
  new_types: { type: string; first: number; n: number }[]
}

export type Dashboard = {
  range: Range
  unit: Unit
  units?: Unit[]
  step: number
  x: number[]
  start: number
  end: number
  now: number
  kpis: Kpis
  previous: Kpis
  series: Series
  previous_series?: PreviousSeries
  deep?: Deep
  supervisor?: Supervisor
  breakdowns: {
    models: { model: string; messages: number; output: number; cache_read: number; cost: number }[]
    projects: { project: string; sessions: number; cost: number; output: number; busy_hours: number }[]
    accounts?: { account: number; sessions: number; cost: number; output: number; tokens: number }[]
    tools: Counted[]
    bash: Counted[]
    skills: Counted[]
    mcp: Counted[]
    agents: Counted[]
    heatmap: number[][]
  }
  tables: { sessions: Session[]; open_prs: OpenPr[]; merged_prs: MergedPr[]; artifacts: Artifact[] }
  seats: {
    current: Seat[]
    samples: Record<string, Record<string, [number, number][]>>
    extra: Record<string, [number, number, number | null][]>
    since: number | null
  }
  org: { org: string; weeks: { week: number; merged: number; merged_claude: number }[] }
  filters: { projects: string[]; accounts: { n: number; email: string | null; role: string | null }[] }
  health: { rows: Record<string, number>; first_message: number | null; first_prompt: number | null; db_bytes: number | null }
  unpriced?: Unpriced[] | null
  reader?: Reader | null
  status: Record<string, TaskStatus>
  query_ms: number
}

/** The server is ours, but the payload still crosses a boundary: check the parts every view reads. */
export function isDashboard(v: unknown): v is Dashboard {
  if (typeof v !== "object" || v === null) return false
  const d = v as Record<string, unknown>
  return Array.isArray(d.x) && typeof d.kpis === "object" && typeof d.series === "object"
    && typeof d.breakdowns === "object" && typeof d.tables === "object" && typeof d.seats === "object"
}

export type TimelineSession = {
  session_id: string
  first: number
  last: number
  cost: number
  output: number
  context: number | null
  models: string[]
  title: string | null
  project: string | null
  branch: string | null
  entrypoint: string | null
  lines_added: number | null
  lines_removed: number | null
  seat: number | null
  compactions: number
  busy: number | null
  spans: [number, number][]
  live: boolean
}

export type Deep = {
  timeline: { slot: number; sessions: TimelineSession[]; live: string[] }
  calendar: { days: number[]; cost: number[]; prompts: number[]; sessions: number[]; cost_since: number | null; prompts_since: number | null }
  pr_weeks: { weeks: number[]; claude: number[]; other: number[]; reviews: number[] }
  trouble: {
    api_errors: { ts: number; message: string }[]
    compactions: number
    compacted_sessions: number
    context_bins: { label: string; n: number }[]
    entrypoints: { entrypoint: string; sessions: number; cost: number }[]
    lines_added: number
    lines_removed: number
  }
}

export type Supervisor = {
  pairs: number
  nt?: number
  it?: number
  fanout?: number | null
  fanout_prev: number | null
  away_share?: number
  waiting_share?: number | null
  long_runs?: number
  long_work?: number | null
  busy: { hours: number; median: number | null; p90: number | null; max: number | null; bins: number[] }
  series: { nt: (number | null)[]; it: (number | null)[]; fanout: (number | null)[] }
}
