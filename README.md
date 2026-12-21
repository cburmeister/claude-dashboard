# claude-dashboard

A local dashboard for your Claude Code use and what it produces: tokens, cost,
sessions, plan quota per account, tools, pull requests, time to merge, and
artifacts.

Claude Code can export its own telemetry, and there are Grafana dashboards for
that. This one is for what that telemetry does not hold: the quota of each
account over time, how long your pull requests take to merge, the artifacts you
publish, how well your replies keep agents busy, and your history from before
you set anything up. It reads the files Claude Code already leaves on your
machine and keeps what it reads there. It calls out for three things only:
GitHub for your pull requests, Anthropic for your quota (through
`claude-account`), and grafana.com one time for the SQLite plugin.

It has two parts:

- **A collector.** One Python process with no dependencies outside the standard
  library. It reads what is already on your machine and stores it in SQLite.
- **A Grafana board.** Grafana runs in Docker and reads that SQLite file
  read-only, through the
  [SQLite data source](https://github.com/fr-ser/grafana-sqlite-datasource).

```console
$ make install        # collect at login, as a launchd agent
collecting, log in ~/Library/Logs/claude-dashboard.log. Next: make grafana
$ make grafana        # the board (needs Docker)
running at http://127.0.0.1:7879
```

Or `make run` to collect in the foreground. The board is empty until the
collector has run.

## What you need

- macOS. It is written for and tested on macOS: `make install` uses launchd,
  and `claude-account`, which refreshes the plan quota, reads the macOS
  Keychain. `make run` and the board do not need launchd.
- Python 3.9 or later, for the collector.
- Docker, for the board.
- The GitHub CLI (`gh`), signed in, for pull requests. Without it the pull
  request panels stay empty and the log says that the sync failed.
- [claude-account-failover](https://github.com/cburmeister/claude-account-failover),
  optional, for plan quota from more than one account.

## What it shows

One dashboard, `grafana/dashboards/claude-dashboard.json`. The time range,
bucket, seat (account) and project filters are at the top.

The board, top to bottom: eight figures, each against the period before, fan-out
among them; what is running now, a forecast for each plan limit and extra usage
this month; each plan limit over time, one chart per limit with a line per seat
(a seat with no new reading keeps its last one until that limit resets);
the supervisor numbers (fan-out, after Olsen and Wood 2004, the run and reply
medians, replies after 3 min, long runs, agent time spent waiting on you), how
sessions start and context pressure; spend by model, project and seat, tokens
and the cache hit rate; the costliest sessions, ranked, with the command to
resume each, and the recent sessions; prompts, active sessions, agent time, tool
calls per prompt and prompts by weekday and hour; merged PRs, time to merge, the
org's Claude Code share, two years of merged PRs, and the open and merged PR
lists; top tools, shell commands, MCP servers, skills, failing tools and API
errors; artifact publishes; a year of spend and of prompts by day; what the
collector read in the last 7 days.

The limit forecast is a straight line from the start of each limit's window
through its latest reading. Buckets are cut in UTC, and sums are exact to the
hour, not to the minute.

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
- **A model the price table does not list** is never silent. One with no entry
  counts as $0. One that only starts with an entry's name, as a new minor
  version does (`claude-opus-5-6` and `claude-opus-5`), borrows that entry's
  price. The board counts the responses with no price under "Collector"; it
  does not list a borrowed price. Costs are stored when a
  response is read, and recomputed on the next start after the table changes,
  so adding the model corrects the past as well.
- **Transcript reader.** The transcript format is internal to Claude Code and
  can change. The collector counts, by day and record type, the lines it used,
  the ones it skipped, and the records of a type it reads that were in a shape
  it could not use (0 is normal). The board shows the last 7 days under
  "Collector". The counts start when this version first runs.
- **Quota** history starts when the collector first runs, and it fills in only
  while the collector runs. The collector never calls the usage endpoint
  itself. When any cache is more than 5 minutes old it runs
  `claude-account list`, at most once in 5 minutes; that refreshes each cache
  that is more than a minute old. This needs
  [claude-account-failover](https://github.com/cburmeister/claude-account-failover);
  without it the collector only reads the caches.
- **A seat you have not used for about 8 hours has no new reading.**
  `claude-account` reads a seat's quota with that seat's access token, which
  lasts about 8 hours and is renewed only when Claude Code runs on that seat.
  The seat is still signed in. Until you use it again, the board keeps its
  last reading, says how old it is, and shows 0 for a limit that has reset.
- **Time to merge** is from opened to merged. Draft PRs count from when they
  were opened. The board also shows ready-to-merge time and time to first
  review by someone else.
- **Says Claude Code** means the PR description contains "Claude Code" or a
  `Co-Authored-By: Claude` line. A PR whose author removed that line counts as
  "Other".
- **Artifacts** come from Artifact tool calls and `publish-artifact` runs in
  Claude Code transcripts. Artifacts made on claude.ai are not included.
- **Seats across the org** (seat assignment and activity for everyone) are not
  included: that data comes from the Claude admin console. On the Team plan it
  has no API.

## Grafana

`make grafana` starts Grafana 13.4 from `grafana/compose.yaml`, bound to this
machine only, with no login. `make grafana-down` stops it. The first start
downloads the SQLite plugin into a Docker volume. Later starts reuse it.

| Variable | Default | Meaning |
|---|---|---|
| `GRAFANA_PORT` | `7879` | Port on `127.0.0.1` |
| `GRAFANA_ROLE` | `Viewer` | `Admin` lets you edit panels. Grafana 13.4 still accepts it but logs that only `Viewer` will be supported. |
| `CLAUDE_DASHBOARD_DATA_DIR` | `~/.local/share/claude-dashboard` | Folder that holds `dashboard.db` |
| `TZ` | this machine's zone | Time zone for the "When you prompt" table, for example `America/Los_Angeles`. `make grafana` reads it from `/etc/localtime`; a plain `docker compose up` uses `UTC`. |

To change or add a panel, start Grafana with edit rights, edit in the browser,
then copy the dashboard JSON (Export, then Export as code, then Copy to
clipboard) over the file:

```console
$ GRAFANA_ROLE=Admin make grafana
```

To add your own Grafana settings or plugins, put them in
`grafana/compose.override.yaml`. Docker Compose merges that file in when it
exists, and git ignores it. A theme such as
[Catppuccin for Grafana](https://github.com/cburmeister/catppuccin-grafana)
goes in this way.

## Configuration

Optional, in `~/.config/claude-dashboard/config.json`. Environment variables
`CLAUDE_DASHBOARD_<NAME>` override the file.

```json
{
  "github_org": "your-org",
  "github_backfill_months": 24
}
```

| Key | Default | Meaning |
|---|---|---|
| `github_org` | empty | Org for the "Org share that says Claude Code" chart. Empty leaves that chart with no data. |
| `data_dir` | `~/.local/share/claude-dashboard` | The SQLite file |
| `github_backfill_months` | `24` | How far back the first PR sync reaches |

## Cost of running it

- The first run reads all transcripts in a few seconds, on a pool of
  processes. In testing, 2.7 GB took 1.8 s. After that, a rescan checks file
  sizes and reads only new lines, usually in under 0.1 s.
- Tool results hold most of the transcript bytes. They are parsed only when
  they carry an error flag or an artifact link.
- The board reads an hourly summary of the responses (about 30 times fewer
  rows). Each import refreshes the summary from the earliest hour it touched.
  A panel query takes 3 to 150 ms over 90 days.
- Grafana in Docker takes about 450 MB of memory.

## Layout

```
claude_dashboard/
  transcripts.py   transcript and history ingest
  seats.py         quota cache readings
  github.py        PRs, reviews, org adoption
  collector.py     runs each source on its interval
  db.py            the SQLite schema and the hourly summary
  config.py        settings and the price table
grafana/
  compose.yaml     Grafana in Docker
  provisioning/    the SQLite data source and the dashboard folder
  dashboards/      the board
tests/             python3 -m unittest discover -s tests
```

`make uninstall` removes the launchd agent. The data stays in `data_dir`.
