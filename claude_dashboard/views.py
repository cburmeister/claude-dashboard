"""The data behind the page's deeper views: what is running now, when each session was active,
the long history by day and week, and the signs of trouble. Scoped by the same filters as api.py.
"""
import json
from datetime import datetime, timedelta

from . import api

RUNNING_IF_REPLIED_WITHIN_MS = 10 * 60_000
TIMELINE_MAX_SESSIONS = 300
CONTEXT_BINS = [(0, 200_000, "< 200K"), (200_000, 400_000, "200–400K"), (400_000, 600_000, "400–600K"),
                (600_000, 800_000, "600–800K"), (800_000, None, "800K +")]
CALENDAR_WEEKS = 53
PR_WEEKS = 104


def slot_ms(span_ms):
    """Activity is merged into slots: 10 minutes up to a week, an hour beyond."""
    return 600_000 if span_ms <= 8 * 86_400_000 else 3_600_000


def timeline(conn, q, a, b, now):
    """The costliest sessions in range, at most TIMELINE_MAX_SESSIONS, with the stretches when each was active."""
    sf, sa = q.sessions("m.session_id")
    slot = slot_ms(b - a)
    rows = conn.execute(f"""
        SELECT m.session_id, min(m.ts) first, max(m.ts) last, sum(m.cost) cost, sum(m.output) output,
               max(m.context) context, group_concat(DISTINCT m.model) models,
               s.title, s.project, s.branch, s.entrypoint, s.lines_added, s.lines_removed, acc.n seat,
               (SELECT count(*) FROM events e WHERE e.session_id = m.session_id AND e.kind = 'compaction') compactions,
               (SELECT sum(duration_ms) FROM turns u WHERE u.session_id = m.session_id AND u.ts >= ? AND u.ts < ?) busy
        FROM messages m LEFT JOIN sessions s USING (session_id) LEFT JOIN accounts acc ON acc.uuid = s.account
        WHERE m.ts >= ? AND m.ts < ? AND m.sidechain = 0{sf}
        GROUP BY m.session_id ORDER BY cost DESC LIMIT ?""", [a, b, a, b] + sa + [TIMELINE_MAX_SESSIONS]).fetchall()
    sessions = {r["session_id"]: dict(r) for r in rows}
    if not sessions:
        return {"slot": slot, "sessions": [], "live": []}
    marks = ",".join("?" * len(sessions))
    spans = {}
    for sid, s in conn.execute(f"""SELECT session_id, ts / ? s FROM messages
            WHERE ts >= ? AND ts < ? AND sidechain = 0 AND session_id IN ({marks})
            GROUP BY session_id, s ORDER BY session_id, s""", [slot, a, b] + list(sessions)):
        segs = spans.setdefault(sid, [])
        start = s * slot
        if segs and start - segs[-1][1] <= slot:
            segs[-1][1] = start + slot
        else:
            segs.append([start, start + slot])
    out = []
    for sid, r in sessions.items():
        r["models"] = sorted({api.model_name(x) for x in (r["models"] or "").split(",") if x})
        r["spans"] = spans.get(sid, [])
        r["live"] = now - r["last"] < RUNNING_IF_REPLIED_WITHIN_MS
        out.append(r)
    return {"slot": slot, "sessions": out, "live": [r["session_id"] for r in out if r["live"]]}


def calendar(conn, q, now):
    """Cost, prompts and sessions per local day, for the last year, Monday-aligned."""
    sf, sa = q.sessions()
    pf, pa = q.prompts()
    today = datetime.fromtimestamp(now / 1000).replace(hour=0, minute=0, second=0, microsecond=0)
    first = today - timedelta(days=today.weekday() + 7 * (CALENDAR_WEEKS - 1))
    days = [first + timedelta(days=i) for i in range((today - first).days + 1)]
    starts = [api.ms(d) for d in days]
    end = api.ms(today + timedelta(days=1))
    cost = api.bucketize(conn.execute(f"""SELECT ts / 3600000 h, sum(cost) FROM messages
        WHERE ts >= ? AND ts < ?{sf} GROUP BY h""", [starts[0], end] + sa), starts, end, 1)[0]
    prompts = api.bucketize(conn.execute(f"""SELECT ts / 3600000 h, count(*) FROM prompts
        WHERE ts >= ? AND ts < ?{pf} GROUP BY h""", [starts[0], end] + pa), starts, end, 1)[0]
    sessions = [set() for _ in starts]
    for h, sid in conn.execute(f"""SELECT DISTINCT ts / 3600000 h, session_id FROM messages
            WHERE sidechain = 0 AND ts >= ? AND ts < ?{sf}""", [starts[0], end] + sa):
        i = api.bucket_index(starts, end, h * 3_600_000)
        if i is not None:
            sessions[i].add(sid)
    first_cost = conn.execute("SELECT min(ts) FROM messages").fetchone()[0]
    first_prompt = conn.execute("SELECT min(ts) FROM prompts").fetchone()[0]
    return {"days": starts, "cost": [round(c, 2) for c in cost], "prompts": prompts,
            "sessions": [len(s) for s in sessions], "cost_since": first_cost, "prompts_since": first_prompt}


def pr_weeks(conn, q, now):
    """My merged PRs per week, with and without the Claude Code line, and my first reviews, for two years."""
    rf, ra = q.repos()
    today = datetime.fromtimestamp(now / 1000).replace(hour=0, minute=0, second=0, microsecond=0)
    monday = today - timedelta(days=today.weekday())
    starts = [api.ms(monday - timedelta(weeks=PR_WEEKS - 1 - i)) for i in range(PR_WEEKS)]
    end = api.ms(monday + timedelta(weeks=1))
    claude, other, reviews = [0] * PR_WEEKS, [0] * PR_WEEKS, [0] * PR_WEEKS
    for role, merged, my_review, said in conn.execute(f"""SELECT role, merged, my_review, claude FROM prs
            WHERE (merged >= ? OR my_review >= ?){rf}""", [starts[0], starts[0]] + ra):
        if role == "author" and merged:
            i = api.bucket_index(starts, end, merged)
            if i is not None:
                (claude if said else other)[i] += 1
        elif role == "reviewer" and my_review:
            i = api.bucket_index(starts, end, my_review)
            if i is not None:
                reviews[i] += 1
    return {"weeks": starts, "claude": claude, "other": other, "reviews": reviews}


def trouble(conn, q, a, b):
    """Signs of trouble in range: API errors, compactions, and how close sessions came to the context limit."""
    sf, sa = q.sessions()
    errors = []
    for ts, detail in conn.execute(f"""SELECT ts, detail FROM events WHERE kind = 'api_error'
            AND ts >= ? AND ts < ?{sf} ORDER BY ts DESC LIMIT 50""", [a, b] + sa):
        message = detail
        try:
            d = json.loads(detail.replace("'", '"')) if detail else {}
            message = d.get("formatted") or d.get("message") or detail
        except (ValueError, AttributeError):
            pass
        errors.append({"ts": ts, "message": (message or "")[:160]})
    compactions = conn.execute(f"""SELECT count(*), count(DISTINCT session_id) FROM events
        WHERE kind = 'compaction' AND ts >= ? AND ts < ?{sf}""", [a, b] + sa).fetchone()
    peaks = [r[0] for r in conn.execute(f"""SELECT max(context) FROM messages WHERE ts >= ? AND ts < ?
        AND sidechain = 0{sf} GROUP BY session_id""", [a, b] + sa) if r[0]]
    bins = [{"label": label, "n": sum(1 for p in peaks if p >= lo and (hi is None or p < hi))}
            for lo, hi, label in CONTEXT_BINS]
    msf, _ = q.sessions("m.session_id")
    entry = [dict(r) for r in conn.execute(f"""SELECT coalesce(nullif(s.entrypoint, ''), 'unknown') entrypoint,
            count(DISTINCT m.session_id) sessions, sum(m.cost) cost FROM messages m
            LEFT JOIN sessions s USING (session_id) WHERE m.ts >= ? AND m.ts < ?{msf}
            GROUP BY 1 ORDER BY cost DESC""", [a, b] + sa)]
    lines = conn.execute(f"""SELECT coalesce(sum(lines_added), 0), coalesce(sum(lines_removed), 0) FROM sessions
        WHERE session_id IN (SELECT DISTINCT session_id FROM messages WHERE ts >= ? AND ts < ?{sf})""",
                         [a, b] + sa).fetchone()
    return {"api_errors": errors, "compactions": compactions[0], "compacted_sessions": compactions[1],
            "context_bins": bins, "entrypoints": entry, "lines_added": lines[0], "lines_removed": lines[1]}


def build(conn, q, a, b, now):
    return {"timeline": timeline(conn, q, a, b, now), "calendar": calendar(conn, q, now),
            "pr_weeks": pr_weeks(conn, q, now), "trouble": trouble(conn, q, a, b)}
