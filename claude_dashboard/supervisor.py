"""How well your replies keep agents busy: fan-out, reply waits, and how busy each working hour was.

Interactive sessions only. A run is from a typed prompt to the session's last response before the
next prompt. A wait is from that response to the next prompt; a wait under PRESENT_S counts as a reply
while present. Fan-out (Olsen and Wood, CHI 2004) is (NT + IT) / IT, with NT the median run and IT the
median present reply: the number of agents one person can keep working.
"""
import bisect
from datetime import datetime
from statistics import median

PRESENT_S = 180
WAIT_CAP_S = 3600
LONG_RUN_S = 300
WORK_HOURS = range(9, 18)
HOUR_MS = 3_600_000
BUSY_BINS = 10
MIN_BUCKET_PAIRS = 5

PAIRS = """WITH p AS (
  SELECT session_id, ts, LEAD(ts) OVER (PARTITION BY session_id ORDER BY ts) nxt FROM prompts
  WHERE kind = 'prompt' AND ts >= ? AND ts < ?{pf}
    AND session_id IN (SELECT session_id FROM sessions WHERE entrypoint = 'cli'))
SELECT ts, (SELECT max(m.ts) FROM messages m WHERE m.session_id = p.session_id AND m.sidechain = 0
            AND m.ts > p.ts AND m.ts < p.nxt) last, nxt
FROM p WHERE nxt IS NOT NULL"""


def pairs(conn, q, a, b):
    """(prompt, last response, next prompt) for each answered prompt in [a, b)."""
    pf, pa = q.prompts()
    return [r for r in conn.execute(PAIRS.format(pf=pf), [a, b] + pa) if r[1] is not None]


def summarize(ps):
    """Fan-out and the waits behind it, or None when there is no reply while present."""
    runs = [(last - ts) / 1000 for ts, last, _ in ps]
    waits = [(nxt - last) / 1000 for _, last, nxt in ps]
    present = [w for w in waits if w < PRESENT_S]
    if not present or not runs:
        return None
    nt, it = median(runs), median(present)
    capped = sum(min(w, WAIT_CAP_S) for w in waits)
    long = [r for r in runs if r >= LONG_RUN_S]
    return {
        "pairs": len(ps), "nt": nt, "it": it, "fanout": (nt + it) / it if it > 0 else None,
        "away_share": 1 - len(present) / len(waits),
        "waiting_share": capped / (capped + sum(runs)) if capped + sum(runs) else None,
        "long_runs": len(long) / len(runs), "long_work": sum(long) / sum(runs) if sum(runs) else None,
    }


def busy(ps):
    """Share of each weekday working hour spent replying while present, merged across sessions."""
    spans = sorted((last, nxt) for _, last, nxt in ps if (nxt - last) / 1000 < PRESENT_S)
    merged = []
    for s, e in spans:
        if merged and s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    hours = {}
    for s, e in merged:
        t = s
        while t < e:
            edge = min(e, (t // HOUR_MS + 1) * HOUR_MS)
            local = datetime.fromtimestamp(t / 1000)
            if local.weekday() < 5 and local.hour in WORK_HOURS:
                key = t // HOUR_MS
                hours[key] = hours.get(key, 0) + (edge - t) / HOUR_MS
            t = edge
    shares = sorted(hours.values())
    if not shares:
        return {"hours": 0, "median": None, "p90": None, "max": None, "bins": [0] * BUSY_BINS}
    bins = [0] * BUSY_BINS
    for v in shares:
        bins[min(BUSY_BINS - 1, int(v * BUSY_BINS))] += 1
    return {"hours": len(shares), "median": median(shares), "p90": shares[min(len(shares) - 1, int(0.9 * len(shares)))],
            "max": shares[-1], "bins": bins}


def per_bucket(ps, starts, end):
    """NT, IT and fan-out for the prompts in each time bucket; None where a bucket has too few replies."""
    groups = [[] for _ in starts]
    for p in ps:
        if p[0] < end:
            i = bisect.bisect_right(starts, p[0]) - 1
            if i >= 0:
                groups[i].append(p)
    out = {"nt": [], "it": [], "fanout": []}
    for g in groups:
        s = summarize(g) if len(g) >= MIN_BUCKET_PAIRS else None
        for k in out:
            out[k].append(round(s[k], 2) if s and s[k] is not None else None)
    return out


def measure(conn, q, a, b, starts, end):
    span = b - a
    ps = pairs(conn, q, a, b)
    prev = summarize(pairs(conn, q, a - span, a))
    return {**(summarize(ps) or {"pairs": len(ps)}), "fanout_prev": prev and prev["fanout"],
            "busy": busy(ps), "series": per_bucket(ps, starts, end)}
