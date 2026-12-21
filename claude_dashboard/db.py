"""The SQLite store. One file, WAL mode, one connection per thread."""
import sqlite3
import time

from . import config

HOUR_MS = 3_600_000
HOURS_VERSION = "1"
WAL_LIMIT_BYTES = 4 * 1024 * 1024

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

-- How far each source file has been read, so a rescan only reads new bytes.
CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY, size INTEGER, mtime REAL, offset INTEGER, inode INTEGER
);

-- One row per model response, from the assistant records in the transcripts.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, session_id TEXT, ts INTEGER, model TEXT, sidechain INTEGER,
  input INTEGER, output INTEGER, cache_read INTEGER, cache_5m INTEGER, cache_1h INTEGER,
  thinking INTEGER, web_search INTEGER, fast INTEGER, cost REAL, context INTEGER
);
CREATE INDEX IF NOT EXISTS messages_ts ON messages(ts);

-- Responses summed per hour, session, model and thread. Most reads use this instead of messages;
-- refresh_hours() keeps it in step after each import.
CREATE TABLE IF NOT EXISTS message_hours (
  h INTEGER NOT NULL, session_id TEXT NOT NULL, model TEXT NOT NULL, sidechain INTEGER NOT NULL,
  n INTEGER, cost REAL, output INTEGER, input INTEGER, cache_read INTEGER, cache_5m INTEGER, cache_1h INTEGER,
  thinking INTEGER, context INTEGER, first INTEGER, last INTEGER,
  PRIMARY KEY (h, session_id, model, sidechain)
) WITHOUT ROWID;
DROP INDEX IF EXISTS messages_session;
CREATE INDEX IF NOT EXISTS messages_session_ts ON messages(session_id, ts);

-- What the transcript reader did with each line, by the day it read the line and the record type:
-- used, skipped (a type the dashboard does not read) or unusable (a type it reads, in a shape it could not).
CREATE TABLE IF NOT EXISTS reader_days (
  day INTEGER NOT NULL, type TEXT NOT NULL, state TEXT NOT NULL, n INTEGER NOT NULL,
  PRIMARY KEY (day, type, state)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY, cwd TEXT, project TEXT, account TEXT, title TEXT,
  entrypoint TEXT, version TEXT, branch TEXT, cost_state REAL,
  lines_added INTEGER, lines_removed INTEGER
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY, session_id TEXT, ts INTEGER, name TEXT, detail TEXT, arg TEXT,
  sidechain INTEGER, is_error INTEGER DEFAULT 0
);
DROP INDEX IF EXISTS tool_calls_ts;
CREATE INDEX IF NOT EXISTS tool_calls_ts_cover ON tool_calls(ts, name, detail, sidechain, is_error, session_id);
CREATE INDEX IF NOT EXISTS tool_calls_session ON tool_calls(session_id);

-- How long the agent worked on each turn (system turn_duration records).
CREATE TABLE IF NOT EXISTS turns (
  uuid TEXT PRIMARY KEY, session_id TEXT, ts INTEGER, duration_ms INTEGER, messages INTEGER
);
CREATE INDEX IF NOT EXISTS turns_ts ON turns(ts);
CREATE INDEX IF NOT EXISTS turns_session ON turns(session_id);

-- Compactions and API errors.
CREATE TABLE IF NOT EXISTS events (
  uuid TEXT PRIMARY KEY, session_id TEXT, ts INTEGER, kind TEXT, value REAL, detail TEXT
);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS events_session ON events(session_id);

-- Typed prompts, from history.jsonl (it reaches further back than transcripts).
CREATE TABLE IF NOT EXISTS prompts (
  ts INTEGER, session_id TEXT, project TEXT, chars INTEGER, kind TEXT,
  PRIMARY KEY (ts, session_id)
);
CREATE INDEX IF NOT EXISTS prompts_ts ON prompts(ts);

-- Artifact publishes seen in the transcripts.
CREATE TABLE IF NOT EXISTS artifact_publishes (
  tool_id TEXT PRIMARY KEY, ts INTEGER, url TEXT, session_id TEXT, path TEXT, updated INTEGER
);
CREATE INDEX IF NOT EXISTS artifact_publishes_ts ON artifact_publishes(ts);
CREATE INDEX IF NOT EXISTS artifact_publishes_url ON artifact_publishes(url);

CREATE TABLE IF NOT EXISTS accounts (
  uuid TEXT PRIMARY KEY, n INTEGER, email TEXT, role TEXT, org TEXT
);

-- Plan quota samples per account, one row per limit per reading.
CREATE TABLE IF NOT EXISTS seat_samples (
  ts INTEGER, account INTEGER, kind TEXT, percent REAL, resets_at INTEGER,
  PRIMARY KEY (ts, account, kind)
);
CREATE TABLE IF NOT EXISTS seat_extra (
  ts INTEGER, account INTEGER, used REAL, monthly_limit REAL, currency TEXT,
  PRIMARY KEY (ts, account)
);

-- Pull requests: role 'author' for mine, 'reviewer' for ones I reviewed.
CREATE TABLE IF NOT EXISTS prs (
  id TEXT, role TEXT, repo TEXT, number INTEGER, title TEXT, url TEXT, author TEXT,
  state TEXT, draft INTEGER, created INTEGER, ready INTEGER, first_review INTEGER,
  my_review INTEGER, merged INTEGER, closed INTEGER, updated INTEGER,
  additions INTEGER, deletions INTEGER, files INTEGER, claude INTEGER, reviews INTEGER,
  PRIMARY KEY (id, role)
);
CREATE INDEX IF NOT EXISTS prs_created ON prs(created);
CREATE INDEX IF NOT EXISTS prs_merged ON prs(merged);

-- Org-wide merged pull requests per week, and how many say Claude Code made them.
CREATE TABLE IF NOT EXISTS org_weeks (
  week INTEGER PRIMARY KEY, merged INTEGER, merged_claude INTEGER, fetched INTEGER
);
"""


def connect():
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(config.DB_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute(f"PRAGMA journal_size_limit={WAL_LIMIT_BYTES}")
    conn.executescript(SCHEMA)
    if get_meta(conn, "hours_version") != HOURS_VERSION:
        with conn:
            refresh_hours(conn)
            set_meta(conn, "hours_version", HOURS_VERSION)
    if get_meta(conn, "prices_version") != config.prices_version():
        with conn:
            reprice(conn)
            set_meta(conn, "prices_version", config.prices_version())
    return conn


def reprice(conn):
    """Recompute every stored cost from the price table. Returns the number of responses that changed.

    Costs are stored when a response is read. Without this, a model added to the table later would keep
    the $0 it was stored with.
    """
    changed = []
    for r in conn.execute("SELECT id, model, input, output, cache_read, cache_5m, cache_1h, fast, cost FROM messages"):
        cost = config.cost(r["model"], r["input"] or 0, r["output"] or 0, r["cache_read"] or 0, r["cache_5m"] or 0,
                           r["cache_1h"] or 0, bool(r["fast"]))
        if abs(cost - (r["cost"] or 0)) > 1e-12:
            changed.append((cost, r["id"]))
    if changed:
        conn.executemany("UPDATE messages SET cost = ? WHERE id = ?", changed)
        refresh_hours(conn)
    return len(changed)


def count_lines(conn, counts, now=None):
    """Add what the reader did with a batch of lines to today's row for each record type."""
    day = int(time.mktime(time.localtime(now)[:3] + (0, 0, 0, 0, 0, -1))) * 1000
    conn.executemany("""INSERT INTO reader_days VALUES (?, ?, ?, ?)
        ON CONFLICT(day, type, state) DO UPDATE SET n = n + excluded.n""",
                     [(day, typ, state, n) for (typ, state), n in counts.items()])


def refresh_hours(conn, since=None):
    """Recompute message_hours from the hour that holds `since` onward, or entirely."""
    if since is None:
        conn.execute("DELETE FROM message_hours")
        where, args = "", []
    else:
        hour = since // HOUR_MS
        conn.execute("DELETE FROM message_hours WHERE h >= ?", (hour,))
        where, args = " AND ts >= ?", [hour * HOUR_MS]
    conn.execute(f"""INSERT INTO message_hours
        SELECT ts / {HOUR_MS}, coalesce(session_id, ''), coalesce(model, ''), coalesce(sidechain, 0), count(*),
               sum(cost), sum(output), sum(input), sum(cache_read), sum(cache_5m), sum(cache_1h), sum(thinking),
               max(context), min(ts), max(ts)
        FROM messages WHERE ts IS NOT NULL{where} GROUP BY 1, 2, 3, 4""", args)


def get_meta(conn, key, default=None):
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_meta(conn, key, value):
    conn.execute("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                 (key, str(value)))
