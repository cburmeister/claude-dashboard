"""The collector: each source on its own interval, in one process.

It reads what is on this machine and writes it to SQLite. The Grafana board in
grafana/ reads that file; nothing here serves a page.
"""
import logging
import time
import traceback

from . import config, db, github, seats, transcripts

log = logging.getLogger("claude-dashboard")


def _seats(conn):
    seats.refresh_if_stale()
    return seats.sample(conn)


def tasks(github_enabled=True):
    """(name, interval in seconds, function) for each source."""
    found = [
        ("accounts", 600, transcripts.sync_accounts),
        ("transcripts", 15, transcripts.ingest_transcripts),
        ("history", 15, transcripts.ingest_history),
        ("seats", 60, _seats),
    ]
    if github_enabled:
        found += [("pull requests", 600, github.sync_prs), ("org adoption", 6 * 3600, github.sync_org_weeks)]
    return found


def run_due(conn, todo, due, now=None):
    """Run each task whose time has come. A failing task logs, backs off and retries."""
    now = time.time() if now is None else now
    for name, every, fn in todo:
        if now < due.get(name, 0):
            continue
        started = time.perf_counter()
        try:
            result = fn(conn)
            due[name] = time.time() + every
            log.debug("%s: %s in %d ms", name, result, (time.perf_counter() - started) * 1000)
        except Exception as e:  # keep collecting the other sources
            log.error("%s failed: %s", name, e)
            log.debug(traceback.format_exc())
            due[name] = time.time() + min(every * 2, 1800)


def collect(github_enabled=True):
    conn = db.connect()
    todo, due = tasks(github_enabled), {}
    log.info("collecting into %s", config.DB_PATH)
    try:
        while True:
            run_due(conn, todo, due)
            time.sleep(2)
    except KeyboardInterrupt:
        pass
