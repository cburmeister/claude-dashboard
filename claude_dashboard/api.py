"""Turn the store into the one JSON document the page draws.

Every number is scoped by the same filters: a time range, and optionally one
account (seat) and one project. Time series come back bucketed in local time,
aligned to the bucket starts in `x`, with zeros for empty buckets.
"""
import bisect
import statistics
import time
from datetime import datetime, timedelta

from . import config, db, seats, supervisor

RANGES = {
    # key: (span, bucket unit, bucket size in units)
    "24h": (timedelta(hours=24), "hour", 1),
    "7d": (timedelta(days=7), "day", 1),
    "30d": (timedelta(days=30), "day", 1),
    "90d": (timedelta(days=90), "day", 1),
    "1y": (timedelta(days=364), "week", 1),
}

# The bucket units each range can be drawn in; the first is the default.
UNITS = {"24h": ("hour",), "7d": ("day", "hour"), "30d": ("day", "week"), "90d": ("day", "week"), "1y": ("week",)}
# Seats and projects past this many fold into "Other" in the grouped series.
GROUP_TOP = 7

MODEL_ORDER = ["Opus 5.5", "Fable 5.2", "Fable 5.1", "Haiku 5.5", "Sonnet 5.5", "Opus 5"]


def model_name(model):
    m = (model or "?").split("[")[0].removeprefix("claude-")
    parts = m.split("-")
    if len(parts) >= 2 and parts[0] in ("opus", "fable", "sonnet", "haiku", "mythos"):
        nums = [p for p in parts[1:] if p.isdigit() and len(p) <= 2]
        return parts[0].capitalize() + " " + ".".join(nums)
    return m


def ms(dt):
    return int(dt.timestamp() * 1000)


def buckets(key, now=None, unit=None):
    span, default_unit, step = RANGES[key]
    if unit in UNITS[key] and unit != default_unit:
        step = 1
    else:
        unit = default_unit
    now = now or datetime.now()
    if unit == "hour":
        top = now.replace(minute=0, second=0, microsecond=0)
        end = top - timedelta(hours=top.hour % step) + timedelta(hours=step)
        n = int(span / timedelta(hours=step))
        starts = [end - timedelta(hours=step * (n - i)) for i in range(n)]
    elif unit == "day":
        end = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        n = span.days
        starts = [end - timedelta(days=n - i) for i in range(n)]
    else:
        monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        end = monday + timedelta(days=7)
        n = -(-span.days // 7)
        starts = [end - timedelta(weeks=n - i) for i in range(n)]
    return [ms(s) for s in starts], ms(end), unit, step


class Q:
    """Filters, as SQL fragments for each kind of table."""

    def __init__(self, account=None, project=None):
        self.account = int(account) if account not in (None, "", "all") else None
        self.project = project or None

    def sessions(self, col="session_id"):
        clauses, args = [], []
        if self.account is not None:
            clauses.append(f"{col} IN (SELECT s.session_id FROM sessions s JOIN accounts a ON a.uuid = s.account "
                           f"WHERE a.n = ?)")
            args.append(self.account)
        if self.project:
            clauses.append(f"{col} IN (SELECT session_id FROM sessions WHERE project = ?)")
            args.append(self.project)
        return "".join(" AND " + c for c in clauses), args

    def prompts(self):
        clauses, args = [], []
        if self.account is not None:
            c, a = self.sessions()
            clauses.append(c.removeprefix(" AND "))
            args += a
        if self.project:
            clauses.append("project = ?")
            args.append(self.project)
        return "".join(" AND " + c for c in clauses), args

    def repos(self, col="repo"):
        if self.project:
            return f" AND ({col} = ? OR {col} LIKE ?)", [self.project, "%/" + self.project]
        return "", []


def bucketize(rows, starts, end, ncols):
    """rows: (hour number, v1, v2, ...). Sum each value into its bucket."""
    out = [[0] * len(starts) for _ in range(ncols)]
    for row in rows:
        t = row[0] * 3_600_000
        if t >= end:
            continue
        i = bisect.bisect_right(starts, t) - 1
        if i < 0:
            continue
        for k in range(ncols):
            out[k][i] += row[k + 1] or 0
    return out


def responses(q, a, b):
    """Responses in [a, b) as hourly rows: h, session_id, model, sidechain, n (responses), cost, output, input,
    cache_read, cache_5m, cache_1h, thinking, context (peak), first, last. Whole hours come from message_hours;
    the partial hours at either edge come from messages, so the window stays exact."""
    sf, sa = q.sessions()
    raw = f"""SELECT ts / {db.HOUR_MS} h, session_id, model, sidechain, 1 n, cost, output, input, cache_read,
        cache_5m, cache_1h, thinking, context, ts first, ts last FROM messages WHERE"""
    ha, hb = -(-a // db.HOUR_MS), b // db.HOUR_MS
    if ha >= hb:
        return f"{raw} ts >= ? AND ts < ?{sf}", [a, b] + sa
    return (f"""SELECT h, nullif(session_id, '') session_id, nullif(model, '') model, sidechain, n, cost, output,
        input, cache_read, cache_5m, cache_1h, thinking, context, first, last FROM message_hours
        WHERE h >= ? AND h < ?{sf}
        UNION ALL {raw} ((ts >= ? AND ts < ?) OR (ts >= ? AND ts < ?)){sf}""",
            [ha, hb] + sa + [a, ha * db.HOUR_MS, hb * db.HOUR_MS, b] + sa)


def bucket_index(starts, end, t):
    if t is None or t >= end:
        return None
    i = bisect.bisect_right(starts, t) - 1
    return i if i >= 0 else None


def pct(values, p):
    if not values:
        return None
    values = sorted(values)
    k = (len(values) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(values) - 1)
    return values[lo] + (values[hi] - values[lo]) * (k - lo)


TTM_BINS = [(1, "< 1h"), (4, "1–4h"), (24, "4–24h"), (72, "1–3d"), (168, "3–7d"), (None, "> 7d")]


def histogram(hours):
    counts = [0] * len(TTM_BINS)
    for h in hours:
        for i, (top, _) in enumerate(TTM_BINS):
            if top is None or h < top:
                counts[i] += 1
                break
    return [{"label": label, "n": n} for (_, label), n in zip(TTM_BINS, counts)]


def kpis(conn, q, a, b):
    sf, sa = q.sessions()
    pf, pa = q.prompts()
    rf, ra = q.repos()
    resp, resp_args = responses(q, a, b)
    m = conn.execute(f"""SELECT sum(cost) cost, sum(output) output,
        sum(input + output + cache_read + cache_5m + cache_1h) tokens,
        sum(cache_read) cache_read, sum(input + cache_read + cache_5m + cache_1h) prompt_tokens,
        count(DISTINCT CASE WHEN sidechain = 0 THEN session_id END) sessions
        FROM ({resp})""", resp_args).fetchone()
    prompts = conn.execute(f"SELECT count(*) FROM prompts WHERE kind = 'prompt' AND ts >= ? AND ts < ?{pf}",
                           [a, b] + pa).fetchone()[0]
    busy = conn.execute(f"SELECT sum(duration_ms) FROM turns WHERE ts >= ? AND ts < ?{sf}", [a, b] + sa).fetchone()[0]
    tools = conn.execute(f"SELECT count(*), sum(is_error) FROM tool_calls WHERE ts >= ? AND ts < ?{sf}",
                         [a, b] + sa).fetchone()
    compactions = conn.execute(f"SELECT count(*) FROM events WHERE kind = 'compaction' AND ts >= ? AND ts < ?{sf}",
                               [a, b] + sa).fetchone()[0]
    arts = conn.execute(f"""SELECT count(*), count(DISTINCT url) FROM artifact_publishes
        WHERE ts >= ? AND ts < ?{sf}""", [a, b] + sa).fetchone()
    merged = conn.execute(f"""SELECT merged - created, merged - coalesce(ready, created),
        first_review - coalesce(ready, created) FROM prs
        WHERE role = 'author' AND merged >= ? AND merged < ?{rf}""", [a, b] + ra).fetchall()
    opened = conn.execute(f"SELECT count(*) FROM prs WHERE role = 'author' AND created >= ? AND created < ?{rf}",
                          [a, b] + ra).fetchone()[0]
    reviewed = conn.execute(f"""SELECT count(*) FROM prs WHERE role = 'reviewer' AND my_review >= ?
        AND my_review < ?{rf}""", [a, b] + ra).fetchone()[0]
    def median_h(col):
        vals = [r[col] for r in merged if r[col] is not None and r[col] >= 0]
        return statistics.median(vals) / 3_600_000 if vals else None
    return {
        "cost": m["cost"] or 0, "output": m["output"] or 0, "tokens": m["tokens"] or 0,
        "cache_hit": (m["cache_read"] or 0) / m["prompt_tokens"] if m["prompt_tokens"] else None,
        "sessions": m["sessions"] or 0, "prompts": prompts, "busy_hours": (busy or 0) / 3_600_000,
        "tool_calls": tools[0] or 0, "tool_error_rate": (tools[1] or 0) / tools[0] if tools[0] else None,
        "compactions": compactions, "artifacts": arts[0] or 0, "artifacts_distinct": arts[1] or 0,
        "prs_merged": len(merged), "prs_opened": opened, "reviews_given": reviewed,
        "ttm_median_h": median_h(0), "ready_to_merge_median_h": median_h(1),
        "first_review_median_h": median_h(2),
    }


def series(conn, q, starts, end):
    a = starts[0]
    sf, sa = q.sessions()
    pf, pa = q.prompts()
    rf, ra = q.repos()
    n = len(starts)
    hour = "ts / 3600000"

    resp, resp_args = responses(q, a, end)
    tok = bucketize(conn.execute(f"""SELECT h, sum(input), sum(output), sum(cache_read),
        sum(cache_5m + cache_1h), sum(thinking) FROM ({resp}) GROUP BY h""", resp_args), starts, end, 5)

    # Cost and output tokens per model.
    per_model = {}
    for h, model, c, o in conn.execute(f"SELECT h, model, sum(cost), sum(output) FROM ({resp}) GROUP BY h, model", resp_args):
        name = model_name(model)
        cost_s, out_s = per_model.setdefault(name, ([0] * n, [0] * n))
        i = bucket_index(starts, end, h * 3_600_000)
        if i is not None:
            cost_s[i] += c or 0
            out_s[i] += o or 0
    models = sorted(per_model, key=lambda k: -sum(per_model[k][0]))

    # Distinct sessions with any main-thread activity per bucket.
    active = [set() for _ in range(n)]
    for h, sid in conn.execute(f"SELECT DISTINCT h, session_id FROM ({resp}) WHERE sidechain = 0", resp_args):
        i = bucket_index(starts, end, h * 3_600_000)
        if i is not None:
            active[i].add(sid)

    prompts = bucketize(conn.execute(f"""SELECT {hour} h, sum(kind = 'prompt'), sum(kind = 'command')
        FROM prompts WHERE ts >= ? AND ts < ?{pf} GROUP BY h""", [a, end] + pa), starts, end, 2)
    busy = bucketize(conn.execute(f"""SELECT {hour} h, sum(duration_ms) / 3600000.0 FROM turns
        WHERE ts >= ? AND ts < ?{sf} GROUP BY h""", [a, end] + sa), starts, end, 1)[0]
    tools = bucketize(conn.execute(f"""SELECT {hour} h, sum(sidechain = 0), sum(sidechain = 1), sum(is_error)
        FROM tool_calls WHERE ts >= ? AND ts < ?{sf} GROUP BY h""", [a, end] + sa), starts, end, 3)

    first_publish = dict(conn.execute("SELECT url, min(ts) FROM artifact_publishes GROUP BY url"))
    art_new, art_update = [0] * n, [0] * n
    for t, url in conn.execute(f"SELECT ts, url FROM artifact_publishes WHERE ts >= ? AND ts < ?{sf}", [a, end] + sa):
        i = bucket_index(starts, end, t)
        if i is not None:
            (art_new if first_publish.get(url) == t else art_update)[i] += 1

    opened, merged_claude, merged_other, reviews = [0] * n, [0] * n, [0] * n, [0] * n
    ttm = [[] for _ in range(n)]
    ready_ttm = [[] for _ in range(n)]
    ttm_all = []
    points = []
    for role, created, ready, merged, my_review, claude, repo, number, title in conn.execute(
            f"""SELECT role, created, ready, merged, my_review, claude, repo, number, title FROM prs
            WHERE (created >= ? OR merged >= ? OR my_review >= ?){rf}""", [a, a, a] + ra):
        if role == "author":
            i = bucket_index(starts, end, created)
            if i is not None:
                opened[i] += 1
            i = bucket_index(starts, end, merged)
            if i is not None:
                (merged_claude if claude else merged_other)[i] += 1
                ttm[i].append((merged - created) / 3_600_000)
                ready_ttm[i].append(max(0, merged - (ready or created)) / 3_600_000)
                ttm_all.append((merged - created) / 3_600_000)
                points.append((merged, max(merged - created, 60_000) / 3_600_000, claude,
                               f"{repo.split('/')[-1]}#{number} {title}"[:90]))
        else:
            i = bucket_index(starts, end, my_review)
            if i is not None:
                reviews[i] += 1

    hit = []
    for i in range(n):
        prompt_tokens = tok[0][i] + tok[2][i] + tok[3][i]
        hit.append(tok[2][i] / prompt_tokens if prompt_tokens else None)

    return {
        "tokens": {"input": tok[0], "output": tok[1], "cache_read": tok[2], "cache_write": tok[3],
                   "thinking": tok[4]},
        "cache_hit": hit,
        "models": models,
        "cost_by_model": {k: per_model[k][0] for k in models},
        "output_by_model": {k: per_model[k][1] for k in models},
        "sessions": [len(s) for s in active],
        "prompts": prompts[0], "commands": prompts[1],
        "busy_hours": busy,
        "tool_calls": tools[0], "subagent_tool_calls": tools[1], "tool_errors": tools[2],
        "artifacts_new": art_new, "artifacts_updated": art_update,
        "prs_opened": opened, "prs_merged_claude": merged_claude, "prs_merged_other": merged_other,
        "reviews_given": reviews,
        "ttm_median_h": [statistics.median(v) if v else None for v in ttm],
        "ready_to_merge_median_h": [statistics.median(v) if v else None for v in ready_ttm],
        "ttm_histogram": histogram(ttm_all),
        "ttm_points": sorted(points),
    }


def breakdowns(conn, q, a, b):
    sf, sa = q.sessions()
    msf, _ = q.sessions("m.session_id")
    tsf, _ = q.sessions("t.session_id")
    pf, pa = q.prompts()
    by_model = {}
    resp, resp_args = responses(q, a, b)
    for row in conn.execute(f"""SELECT model, sum(n) n, sum(input) input, sum(output) output,
            sum(cache_read) cache_read, sum(cache_5m + cache_1h) cache_write, sum(cost) cost, sum(thinking) thinking
            FROM ({resp}) GROUP BY model""", resp_args):
        d = by_model.setdefault(model_name(row["model"]), {"model": model_name(row["model"]), "messages": 0,
                                                            "input": 0, "output": 0, "cache_read": 0,
                                                            "cache_write": 0, "cost": 0.0, "thinking": 0})
        for k in ("input", "output", "cache_read", "cache_write", "cost", "thinking"):
            d[k] += row[k] or 0
        d["messages"] += row["n"]

    projects = [dict(r) for r in conn.execute(f"""
        SELECT coalesce(s.project, 'unknown') project, count(DISTINCT m.session_id) sessions,
               sum(m.cost) cost, sum(m.output) output, sum(m.n) messages
        FROM ({resp}) m LEFT JOIN sessions s USING (session_id)
        GROUP BY 1 ORDER BY cost DESC LIMIT 25""", resp_args)]
    busy = dict(conn.execute(f"""SELECT coalesce(s.project, 'unknown'), sum(t.duration_ms) / 3600000.0
        FROM turns t LEFT JOIN sessions s USING (session_id) WHERE t.ts >= ? AND t.ts < ?
        {tsf} GROUP BY 1""", [a, b] + sa))
    for p in projects:
        p["busy_hours"] = busy.get(p["project"], 0)

    accounts = [dict(r) for r in conn.execute(f"""
        SELECT a.n account, count(DISTINCT m.session_id) sessions, sum(m.cost) cost, sum(m.output) output,
               sum(m.input + m.output + m.cache_read + m.cache_5m + m.cache_1h) tokens
        FROM ({resp}) m JOIN sessions s USING (session_id) LEFT JOIN accounts a ON a.uuid = s.account
        GROUP BY 1 ORDER BY a.n""", resp_args)]

    def tool_rows(where, col="name", limit=15):
        return [dict(r) for r in conn.execute(f"""SELECT {col} label, count(*) n, sum(is_error) errors
            FROM tool_calls WHERE ts >= ? AND ts < ?{sf} AND {where} GROUP BY 1 ORDER BY n DESC LIMIT {limit}""",
                                               [a, b] + sa)]

    heat = [[0] * 24 for _ in range(7)]
    for dow, hr, n in conn.execute(f"""SELECT CAST(strftime('%w', ts / 1000, 'unixepoch', 'localtime') AS INT),
            CAST(strftime('%H', ts / 1000, 'unixepoch', 'localtime') AS INT), count(*)
            FROM prompts WHERE ts >= ? AND ts < ?{pf} GROUP BY 1, 2""", [a, b] + pa):
        heat[(dow + 6) % 7][hr] = n  # Monday first

    return {
        "models": sorted(by_model.values(), key=lambda d: -d["cost"]),
        "projects": projects,
        "accounts": accounts,
        "tools": tool_rows("1 = 1"),
        "bash": tool_rows("name = 'Bash' AND detail IS NOT NULL", "detail"),
        "skills": tool_rows("name = 'Skill' AND detail IS NOT NULL", "detail"),
        "mcp": tool_rows("name LIKE 'mcp__%'", "detail"),
        "agents": tool_rows("name IN ('Agent', 'Task')", "detail"),
        "heatmap": heat,
    }


def tables(conn, q, a, b):
    sf, sa = q.sessions()
    rf, ra = q.repos()
    resp, resp_args = responses(q, a, b)
    recent = [dict(r) for r in conn.execute(f"""
        WITH r AS ({resp}), m AS (
          SELECT session_id, min(first) first, max(last) last, sum(cost) cost, sum(output) output,
                 max(context) context, group_concat(DISTINCT model) models
          FROM r GROUP BY session_id)
        SELECT m.*, (SELECT min(ts) FROM messages x WHERE x.session_id = m.session_id) started,
          s.title, s.project, s.branch, s.lines_added, s.lines_removed, acc.n account,
          (SELECT count(*) FROM tool_calls t WHERE t.session_id = m.session_id AND t.ts >= ? AND t.ts < ?) tools,
          (SELECT sum(duration_ms) FROM turns u WHERE u.session_id = m.session_id AND u.ts >= ? AND u.ts < ?) busy,
          (SELECT count(*) FROM events e WHERE e.session_id = m.session_id AND e.kind = 'compaction') compactions
        FROM m LEFT JOIN sessions s USING (session_id) LEFT JOIN accounts acc ON acc.uuid = s.account
        WHERE m.session_id IN (SELECT session_id FROM r WHERE sidechain = 0)
        ORDER BY m.last DESC LIMIT 60""", resp_args + [a, b, a, b])]
    for r in recent:
        r["models"] = sorted({model_name(x) for x in (r["models"] or "").split(",") if x})

    open_prs = [dict(r) for r in conn.execute(f"""SELECT repo, number, title, url, draft, created, ready,
        first_review, reviews, claude, additions, deletions FROM prs
        WHERE role = 'author' AND state = 'OPEN'{rf} ORDER BY created DESC LIMIT 60""", ra)]
    merged = [dict(r) for r in conn.execute(f"""SELECT repo, number, title, url, created, ready, first_review,
        merged, claude, additions, deletions FROM prs
        WHERE role = 'author' AND merged >= ? AND merged < ?{rf} ORDER BY merged DESC LIMIT 60""", [a, b] + ra)]
    psf, _ = q.sessions("p.session_id")
    artifacts = [dict(r) for r in conn.execute(f"""
        WITH g AS (
          SELECT p.url, min(p.ts) first, max(p.ts) last, count(*) publishes, max(p.session_id) sid
          FROM artifact_publishes p WHERE p.ts >= ? AND p.ts < ?{psf} GROUP BY p.url)
        SELECT g.url, g.first, g.last, g.publishes, s.title session_title, s.project,
               (SELECT path FROM artifact_publishes x WHERE x.url = g.url AND x.path IS NOT NULL
                ORDER BY x.ts DESC LIMIT 1) path
        FROM g LEFT JOIN sessions s ON s.session_id = g.sid ORDER BY g.last DESC LIMIT 60""", [a, b] + sa)]
    return {"sessions": recent, "open_prs": open_prs, "merged_prs": merged, "artifacts": artifacts}


def downsample(points, width):
    """Keep the highest reading in each `width`-ms slot, at that reading's own time."""
    if len(points) <= 400:
        return points
    best = {}
    for p in points:
        slot = p[0] // width
        if slot not in best or p[1] > best[slot][1]:
            best[slot] = p
    return [best[k] for k in sorted(best)]


def seat_section(conn, q, a, b):
    current = seats.read_caches()
    samples = {}
    for t, n, kind, pct_ in conn.execute("""SELECT ts, account, kind, percent FROM seat_samples
            WHERE ts >= ? AND ts < ? ORDER BY ts""", [a, b]):
        samples.setdefault(n, {}).setdefault(kind, []).append((t, pct_))
    extra = {}
    for t, n, used, lim in conn.execute("""SELECT ts, account, used, monthly_limit FROM seat_extra
            WHERE ts >= ? AND ts < ? ORDER BY ts""", [a, b]):
        extra.setdefault(n, []).append((t, used, lim))
    first = conn.execute("SELECT min(ts) FROM seat_samples").fetchone()[0]
    width = max(60_000, (b - a) // 400)  # at most ~400 points per line; keep the peak in each slot
    samples = {n: {k: downsample(v, width) for k, v in kinds.items()} for n, kinds in samples.items()}
    extra = {n: downsample(v, width) for n, v in extra.items()}
    if q.account is not None:
        current = [s for s in current if s["n"] == q.account]
        samples = {n: v for n, v in samples.items() if n == q.account}
        extra = {n: v for n, v in extra.items() if n == q.account}
    for s in current:
        s.pop("uuid", None)
    return {"current": current, "samples": samples, "extra": extra, "since": first}


def org_section(conn, weeks=26):
    rows = [dict(r) for r in conn.execute("SELECT week, merged, merged_claude FROM org_weeks ORDER BY week")]
    return {"org": config.GITHUB_ORG, "weeks": rows[-weeks:]}


def health(conn):
    def count(t):
        return conn.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
    return {
        "rows": {t: count(t) for t in ("messages", "tool_calls", "prompts", "turns", "prs", "seat_samples",
                                       "artifact_publishes")},
        "first_message": conn.execute("SELECT min(ts) FROM messages").fetchone()[0],
        "first_prompt": conn.execute("SELECT min(ts) FROM prompts").fetchone()[0],
        "db_bytes": config.DB_PATH.stat().st_size if config.DB_PATH.exists() else None,
    }


TOKENS = "input + output + cache_read + cache_5m + cache_1h"


def unpriced(conn, q, a, b):
    """Models with responses in [a, b) that the price table does not list, or None when it lists them all.

    A model with no entry at all counts as $0 in every other number (`priced_as` is None). One that only
    matches an entry by prefix, as a new minor version does, is priced as that entry: a guess.
    """
    models = {r[0]: config.assumed_price(r[0]) for r in conn.execute("SELECT DISTINCT model FROM message_hours")
              if r[0] and (config.model_key(r[0]) is None or config.assumed_price(r[0]))}
    if not models:
        return None
    resp, args = responses(q, a, b)
    rows = conn.execute(f"""SELECT model, sum(n) n, sum({TOKENS}) tokens, sum(cost) cost FROM ({resp})
        WHERE model IN ({",".join("?" * len(models))}) GROUP BY 1""", args + list(models)).fetchall()
    out = {}
    for r in rows:  # claude-x[1m] and claude-x are one model
        base = r["model"].split("[")[0]
        m = out.setdefault(base, {"model": model_name(base), "id": base, "priced_as": models[r["model"]],
                                  "responses": 0, "tokens": 0, "cost": 0})
        m["responses"] += r["n"]
        m["tokens"] += r["tokens"] or 0
        m["cost"] += r["cost"] or 0
    return sorted(out.values(), key=lambda m: -m["tokens"]) or None


READER_WEEK = 7 * 86_400_000
# Record types met in the first days of counting are the baseline, not news.
READER_SETTLE = 3 * 86_400_000


def reader(conn, now):
    """What the transcript reader did with the lines it read, or None before the first count.

    `week` is the last 7 days and `before` the 28 days before them: lines read, lines used, and records of
    a type the dashboard reads that it could not use. `unusable` names those for the week. `new_types` are
    record types first met in the last 14 days, once counting has run for 3 days.
    """
    since = conn.execute("SELECT min(day) FROM reader_days").fetchone()[0]
    if since is None:
        return None

    def span(a, b):
        r = conn.execute("""SELECT coalesce(sum(n), 0) lines, coalesce(sum(n) FILTER (WHERE state = 'used'), 0) used,
            coalesce(sum(n) FILTER (WHERE state = 'unusable'), 0) unusable
            FROM reader_days WHERE day >= ? AND day < ?""", (a, b)).fetchone()
        return dict(r)
    week = now - READER_WEEK
    unusable = [dict(r) for r in conn.execute("""SELECT type, sum(n) n FROM reader_days
        WHERE state = 'unusable' AND day >= ? GROUP BY 1 ORDER BY 2 DESC""", (week,))]
    new_types = [dict(r) for r in conn.execute("""SELECT type, min(day) first, sum(n) n FROM reader_days
        GROUP BY 1 HAVING min(day) > ? AND min(day) >= ? ORDER BY 3 DESC""",
                                               (since + READER_SETTLE, now - 2 * READER_WEEK))]
    return {"since": since, "week": span(week, now + 1), "before": span(week - 4 * READER_WEEK, week),
            "unusable": unusable, "new_types": new_types}


def filters(conn):
    r, ra = responses(Q(), ms(datetime.now() - timedelta(days=90)), ms(datetime.now()) + db.HOUR_MS)
    projects = [row[0] for row in conn.execute(f"""SELECT s.project FROM ({r}) m JOIN sessions s USING (session_id)
        WHERE s.project IS NOT NULL GROUP BY 1 ORDER BY sum(m.cost) DESC LIMIT 40""", ra)]
    accounts = [dict(r) for r in conn.execute("SELECT n, email, role FROM accounts ORDER BY n")]
    return {"projects": projects, "accounts": accounts}


def group_series(conn, q, starts, end):
    """Cost and output tokens per bucket by seat and by project. The top seats and projects by
    cost keep their own series; the rest fold into "Other"."""
    r, ra = responses(q, starts[0], end)
    n = len(starts)
    by_seat, by_project = {}, {}
    for h, project, seat, c, o in conn.execute(f"""SELECT m.h, s.project, a.n, sum(m.cost), sum(m.output)
            FROM ({r}) m LEFT JOIN sessions s ON s.session_id = m.session_id
            LEFT JOIN accounts a ON a.uuid = s.account
            GROUP BY m.h, s.project, a.n""", ra):
        i = bucket_index(starts, end, h * 3_600_000)
        if i is None:
            continue
        for table, key in ((by_seat, str(seat) if seat else "?"), (by_project, project or "?")):
            cost_s, out_s = table.setdefault(key, ([0.0] * n, [0] * n))
            cost_s[i] += c or 0
            out_s[i] += o or 0

    def top(table):
        order = sorted(table, key=lambda k: -sum(table[k][0]))
        kept = {k: table[k] for k in order[:GROUP_TOP]}
        rest = order[GROUP_TOP:]
        if rest:
            kept["Other"] = ([sum(table[k][0][i] for k in rest) for i in range(n)],
                             [sum(table[k][1][i] for k in rest) for i in range(n)])
        return kept

    seats_, projects = top(by_seat), top(by_project)
    return {
        "seats": list(seats_), "projects": list(projects),
        "cost_by_seat": {k: v[0] for k, v in seats_.items()}, "output_by_seat": {k: v[1] for k, v in seats_.items()},
        "cost_by_project": {k: v[0] for k, v in projects.items()},
        "output_by_project": {k: v[1] for k, v in projects.items()},
    }


def previous_series(conn, q, starts, end):
    """The totals each chart can compare against: the same buckets, one range earlier."""
    shift = end - starts[0]
    prev = [t - shift for t in starts]
    s = series(conn, q, prev, starts[0])
    t = s["tokens"]
    add = lambda *arrs: [sum(v) for v in zip(*arrs)]  # noqa: E731
    return {
        "x": prev,
        "cost": add(*s["cost_by_model"].values()) if s["cost_by_model"] else [0] * len(prev),
        "output": t["output"],
        "tokens": add(t["input"], t["output"], t["cache_read"], t["cache_write"]),
        "cache_hit": s["cache_hit"],
        "sessions": s["sessions"], "prompts": add(s["prompts"], s["commands"]), "busy_hours": s["busy_hours"],
        "tool_calls": add(s["tool_calls"], s["subagent_tool_calls"]),
        "prs_merged": add(s["prs_merged_claude"], s["prs_merged_other"]),
        "reviews_given": s["reviews_given"],
        "artifacts": add(s["artifacts_new"], s["artifacts_updated"]),
    }


def deep(conn, q, a, now):
    from . import views  # views reads this module's helpers
    return views.build(conn, q, a, now, now)


def dashboard(conn, range_key="7d", account=None, project=None, status=None, unit=None):
    range_key = range_key if range_key in RANGES else "7d"
    q = Q(account, project)
    starts, end, unit, step = buckets(range_key, unit=unit)
    now = ms(datetime.now())
    span = ms(datetime.now()) - ms(datetime.now() - RANGES[range_key][0])
    a = now - span
    started = time.perf_counter()
    out = {
        "range": range_key, "unit": unit, "units": list(UNITS[range_key]), "step": step, "x": starts, "end": end,
        "now": now, "start": a,
        "kpis": kpis(conn, q, a, now), "previous": kpis(conn, q, a - span, a),
        "series": {**series(conn, q, starts, end), **group_series(conn, q, starts, end)},
        "previous_series": previous_series(conn, q, starts, end),
        "deep": deep(conn, q, a, now),
        "supervisor": supervisor.measure(conn, q, a, now, starts, end),
        "breakdowns": breakdowns(conn, q, a, now),
        "tables": tables(conn, q, a, now),
        "seats": seat_section(conn, q, a, now),
        "org": org_section(conn, weeks=max(13, len(starts) if unit == "week" else 26)),
        "filters": filters(conn),
        "health": health(conn),
        "unpriced": unpriced(conn, q, a, now),
        "reader": reader(conn, now),
        "status": status or {},
    }
    out["query_ms"] = round((time.perf_counter() - started) * 1000, 1)
    return out
