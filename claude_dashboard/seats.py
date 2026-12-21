"""Plan quota per Claude account ("seat"), sampled over time.

The numbers come from the cache that the status line, claude-usage and
claude-account already keep in $TMPDIR (one JSON file per account, written
from api.anthropic.com/api/oauth/usage). The dashboard never calls that
endpoint itself. When any cache is older than REFRESH_AFTER it runs
`claude-account list`, which refreshes each cache that is over a minute old.
It does so at most once per REFRESH_AFTER, so a seat that cannot be refreshed
costs one attempt every five minutes and no more. That is the usual state of
a seat that has been idle for about 8 hours: its access token has lapsed, and
only a Claude Code session on that seat renews it.

A seat nobody is using has no tool keeping its cache fresh. Waiting until
every cache was stale left such a seat unread for as long as another seat
was in use.
"""
import hashlib
import json
import os
import shutil
import subprocess
import time
from datetime import datetime

from . import config

REFRESH_AFTER = 300  # seconds


def cache_path(n, account_dir):
    suffix = "" if n == 1 else "-" + hashlib.sha256(str(account_dir).encode()).hexdigest()[:8]
    return config.user_temp_dir() / f"claude-statusline-usage{suffix}.json"


def limit_label(limit):
    kind = limit.get("kind")
    if kind == "session":
        return "5h"
    if kind == "weekly_all":
        return "7d"
    model = ((limit.get("scope") or {}).get("model") or {}).get("display_name")
    return model or kind or "?"


def _epoch_ms(iso):
    if not iso:
        return None
    try:
        return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


_last_refresh = 0.0


def refresh_if_stale(now=None):
    """Ask claude-account to refresh the caches when one is stale. True when it ran."""
    global _last_refresh
    caches = [cache_path(n, d) for n, d, _ in config.account_dirs()]
    now = time.time() if now is None else now
    ages = [now - p.stat().st_mtime if p.exists() else 1e9 for p in caches]
    if not ages or max(ages) < REFRESH_AFTER or now - _last_refresh < REFRESH_AFTER:
        return False
    tool = shutil.which("claude-account") or str(config.HOME / "bin" / "claude-account")
    if not os.access(tool, os.X_OK):
        return False
    _last_refresh = now
    try:
        subprocess.run([tool, "list"], capture_output=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return False
    return True


def read_caches():
    """Current quota per login: [{n, email, updated, limits, extra, same_as}].

    `same_as` is the lower-numbered seat that is signed in as the same account, when
    there is one. Its numbers are that seat's numbers, not a second quota.
    """
    out, first = [], {}
    for n, d, cfg in config.account_dirs():
        path = cache_path(n, d)
        try:
            data = json.loads(path.read_text())
            updated = int(path.stat().st_mtime * 1000)
        except (OSError, ValueError):
            data, updated = {}, None
        try:
            acct = json.loads(cfg.read_text()).get("oauthAccount") or {}
        except (OSError, ValueError):
            acct = {}
        limits = []
        for lim in data.get("limits") or []:
            pct = lim.get("percent_precise", lim.get("percent"))
            if pct is None:
                continue
            limits.append({"kind": limit_label(lim), "percent": pct, "severity": lim.get("severity"),
                           "resets_at": _epoch_ms(lim.get("resets_at"))})
        extra = None
        eu = data.get("extra_usage") or {}
        if eu.get("is_enabled"):
            scale = 10 ** (eu.get("decimal_places") or 0)
            extra = {"used": (eu.get("used_credits") or 0) / scale,
                     "limit": eu["monthly_limit"] / scale if eu.get("monthly_limit") is not None else None,
                     "currency": eu.get("currency") or "USD"}
        uuid = acct.get("accountUuid")
        out.append({"n": n, "email": acct.get("emailAddress"), "role": acct.get("organizationRole"),
                    "uuid": uuid, "updated": updated, "limits": limits, "extra": extra,
                    "same_as": first.get(uuid) if uuid else None})
        if uuid:
            first.setdefault(uuid, n)
    return out


def sample(conn):
    """Store a reading for each account whose cache changed since the last one.

    A seat signed in as another seat's account is skipped: its reading is that
    account's, and it would be stored under the wrong seat.
    """
    added = 0
    for seat in read_caches():
        if not seat["updated"] or not seat["limits"] or seat["same_as"]:
            continue
        last = conn.execute("SELECT max(ts) FROM seat_samples WHERE account = ?", (seat["n"],)).fetchone()[0]
        if last is not None and seat["updated"] <= last:
            continue
        with conn:
            conn.executemany("INSERT OR REPLACE INTO seat_samples VALUES (?,?,?,?,?)",
                             [(seat["updated"], seat["n"], lim["kind"], lim["percent"], lim["resets_at"])
                              for lim in seat["limits"]])
            if seat["extra"]:
                e = seat["extra"]
                conn.execute("INSERT OR REPLACE INTO seat_extra VALUES (?,?,?,?,?)",
                             (seat["updated"], seat["n"], e["used"], e["limit"], e["currency"]))
        added += 1
    return added
