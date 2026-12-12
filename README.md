# claude-dashboard

A local dashboard for your Claude Code use and what it produces: tokens, cost,
sessions, plan quota per account, tools, pull requests, time to merge, and
artifacts. One Python process with no dependencies outside the standard
library. It reads what is already on your machine, stores it in SQLite, and
serves one page on `127.0.0.1`. The page is built with Node 22 or later
(`make web`, which `make install` and `make run` run first).

```console
$ make install        # run at login as a launchd agent
running at http://127.0.0.1:7878, log in ~/Library/Logs/claude-dashboard.log
```

Or `make run` to serve in the foreground.

## What it shows

Every panel follows one filter row: time range (24h, 7d, 30d, 90d, 1y), bucket
size where the range offers a choice (hourly or daily for 7d, daily or weekly
for 30d and 90d), seat (account), and project; the project picker filters as
you type. Tabs across the top jump between sections and mark the one in view.
The top bar also switches the theme (system, light or dark); the browser
remembers it. Each section opens with one sentence worked out from the data.

| Section | Panels |
|---|---|
| Now | Sessions running now; per seat, a burn-up for each limit (use so far, the pace to the reset, and when it runs out if that comes first) and extra usage this month |
| This period | Spend, PRs merged, lines changed, spend per merged PR, agent minutes per prompt and cache hit rate, each against the period before; spend by model, seat or project |
| Sessions | Every session on a clock, one band per project, colored by model or seat; how many ran at once; the session list. Select a session to copy `claude --resume <id>` |
| Rhythm | A weekday-by-hour prompt heatmap; prompts and slash commands; agent minutes and tool calls per prompt; interactive against headless sessions; subagents |
| Where it goes | Projects by cost, agent time and output; the model and seat split |
| Shipping | Two years of merged PRs per week (with and without the Claude Code line) and reviews given; time to merge per PR; the Claude Code share of the org's merged PRs; open and merged PRs; artifact publishes |
| Health | Failing tools and MCP servers; the cache hit rate; context pressure and compactions; API errors; top tools, shell commands, skills, MCP servers |
| History | Spend and prompts per day for the last year, as calendars |

Every time chart can be drawn as stacked bars, lines, stacked area, or each
series' share of the total, and can overlay the previous period's total as a
dashed line; the choice is kept per chart in the browser. Charts have a
table view.

## Where the data comes from

| Data | Source | Refreshed |
|---|---|---|
| Tokens, models, tool calls, turns, compactions, sessions, artifacts | Claude Code transcripts in `~/.claude/projects` (and any `~/.claude-N/projects` that is not a link to it) | every 15 s, new bytes only |
| Prompts | `~/.claude/history.jsonl`, which reaches further back than transcripts | every 15 s |
| Which account ran a session | the `session-owner` record in each transcript, matched to each login's `.claude.json` | every 10 min |
| Plan quota per account | the per-account cache that Claude Code's status line, `claude-usage` and `claude-account` keep in `$TMPDIR` | read every 60 s |
| Pull requests and reviews | GitHub search through `gh api graphql` | every 10 min, after a 24-month backfill |
| Org adoption | GitHub search counts for the configured org | every 6 h |

Notes on what the numbers mean:

- **Cost** is what the tokens would cost at API list prices
  (`claude_dashboard/config.py`). On a subscription it is not what you paid.
  Per-session totals match Claude Code's own per-session cost records: the
  median ratio is 1.00 for Opus 5.5 and 0.99 for Fable 5.1 and 5.2.
- **Quota** history starts when the dashboard first runs, and it fills in only
  while the dashboard runs. The dashboard never calls the usage endpoint
  itself. When every cache is more than 5 minutes old it runs
  `claude-account list`, which refreshes a cache only when it is more than a
  minute old. This needs
  [claude-account-failover](https://github.com/cburmeister/claude-account-failover);
  without it the dashboard only reads the caches.
- **Time to merge** is from opened to merged. Draft PRs count from when they
  were opened. The tile also shows ready-to-merge time and time to first
  review by someone else.
- **Says Claude Code** means the PR description contains "Claude Code" or a
  `Co-Authored-By: Claude` line. A PR whose author removed that line counts as
  "Other".
- **Artifacts** come from Artifact tool calls and `publish-artifact` runs in
  Claude Code transcripts. Artifacts made on claude.ai are not included.
- **Seats across the org** (seat assignment and activity for everyone) are not
  included: that data comes from the Claude admin console. On the Team plan it
  has no API.

## Configuration

Optional, in `~/.config/claude-dashboard/config.json`. Environment variables
`CLAUDE_DASHBOARD_<NAME>` override the file.

```json
{
  "github_org": "your-org",
  "port": 7878,
  "github_backfill_months": 24
}
```

| Key | Default | Meaning |
|---|---|---|
| `github_org` | empty | Org for the weekly adoption chart. Empty skips it. |
| `port`, `host` | `7878`, `127.0.0.1` | Where the page is served |
| `data_dir` | `~/.local/share/claude-dashboard` | The SQLite file |
| `github_backfill_months` | `24` | How far back the first PR sync reaches |

## Cost of running it

- The first run reads all transcripts in a few seconds, on a pool of
  processes. In testing, 2.7 GB took 1.8 s. After that, a rescan checks file
  sizes and reads only new lines, usually in under 0.1 s.
- Tool results hold most of the transcript bytes. They are parsed only when
  they carry an error flag or an artifact link.
- A dashboard request runs its queries in 50–350 ms. Answers are cached for
  10 s per filter set, and gzipped to about 20 KB. By default the page
  refreshes when you come back to its tab or window, at most once every 10 s.
  The setting in the top bar switches it to every 30 s, 1 minute or 5 minutes
  while the tab is visible, or to manual only; the browser remembers it.

## Layout

```
claude_dashboard/
  transcripts.py   transcript and history ingest
  seats.py         quota cache readings
  github.py        PRs, reviews, org adoption
  api.py           the queries behind /api/dashboard
  views.py         the session timeline, calendars, two-year PR weeks, trouble
  server.py        HTTP server and the background collector
  config.py        settings and the price table
frontend/          the page: React, shadcn/ui, Recharts, Tailwind; see DESIGN.md
web/               the built page that the server serves (make web; not in git)
tests/             python3 -m unittest discover -s tests
```

`make uninstall` removes the launchd agent. The data stays in `data_dir`.
