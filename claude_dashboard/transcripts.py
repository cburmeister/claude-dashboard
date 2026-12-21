"""Read Claude Code transcripts and prompt history into the store, incrementally.

Each transcript is a JSONL file that only grows. The store remembers how far it
read each file (offset, size, inode), so a rescan reads only the new bytes. The
first run reads everything, spread over a process pool.

Only the record types the dashboard uses are parsed. The rest are skipped on a
substring check, which keeps the first run to seconds instead of minutes:
tool results hold most of the bytes and are parsed only when they carry an
error flag or an artifact link.

Every line is also counted by record type as used, skipped or unusable
(db.reader_days), so a change in the transcript format shows up as a number:
records of a type the dashboard reads that it could not use, or a type it has
not met before.
"""
import collections
import json
import os
import re
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path

from . import config, db

ARTIFACT_URL = re.compile(rb"https://claude\.ai/(?:code/)?artifact/[A-Za-z0-9-]+")
ARTIFACT_TOOLS = {"Artifact", "mcp__main__Artifact"}
# A skipped line this short is parsed to name its record type; a longer one is named only when the type leads it.
NAME_UNDER = 4096
LEADING_TYPE = re.compile(rb'\{"type":"([^"\\]+)"')
SUBCOMMAND_TOOLS = {"gh", "git", "npm", "npx", "make", "docker", "uv", "kubectl", "claude-account", "bd", "just", "pnpm", "yarn", "brew", "aws", "terraform"}


def ts_ms(value):
    if isinstance(value, (int, float)):
        return int(value)
    try:
        return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)
    except (AttributeError, ValueError):
        return None


def project_of(cwd):
    if not cwd:
        return "unknown"
    s = str(cwd)
    if "/scratchpad" in s or s.startswith(("/private/tmp", "/tmp/", "/var/folders")):
        return "scratchpad"
    p = Path(s)
    try:
        parts = p.relative_to(config.HOME / "src").parts
    except ValueError:
        parts = None
    if parts and len(parts) >= 2:
        return parts[1]
    try:
        rel = p.relative_to(config.HOME).parts
    except ValueError:
        return p.name or s
    return "~/" + "/".join(rel[:3]) if rel else "~"


def bash_detail(command):
    if not command:
        return None
    if "publish-artifact" in command:
        return "publish-artifact"
    line = command.strip().splitlines()[0] if command.strip() else ""
    # Skip a leading "cd somewhere &&" and environment assignments.
    while True:
        m = re.match(r"^\s*cd\s+\S+\s*(?:&&|;)\s*", line)
        if not m:
            break
        line = line[m.end():]
    line = re.sub(r"^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+", "", line)
    words = line.split()
    if not words:
        return None
    prog = os.path.basename(words[0].strip("\"'()"))[:40]
    if prog in SUBCOMMAND_TOOLS and len(words) > 1 and not words[1].startswith("-"):
        return f"{prog} {words[1][:24]}"
    return prog or None


def tool_detail(name, inp):
    """A second label for a tool call: the skill, the MCP server, the command."""
    if not isinstance(inp, dict):
        inp = {}
    if name == "Bash":
        return bash_detail(inp.get("command")), None
    if name in ARTIFACT_TOOLS:
        return inp.get("action") or "publish", inp.get("file_path")
    if name == "Skill":
        return inp.get("skill"), None
    if name in ("Agent", "Task"):
        return inp.get("subagent_type") or "general-purpose", None
    if name.startswith("mcp__"):
        parts = name.split("__")
        return (parts[1] if len(parts) > 1 else name), None
    return None, None


def skipped_type(raw):
    """The record type of a line the reader does not use, for the reader counts."""
    m = LEADING_TYPE.match(raw)
    if m and m.group(1) != b"system":
        return m.group(1).decode()
    if len(raw) > NAME_UNDER:
        return "(long)"
    try:
        rec = json.loads(raw)
    except ValueError:
        return "(not JSON)"
    if not isinstance(rec, dict) or not rec.get("type"):
        return "(no type)"
    return f"system:{rec.get('subtype')}" if rec["type"] == "system" else str(rec["type"])


def parse_lines(data, path_hint=""):
    """Parse a block of complete JSONL lines into rows for each table."""
    sidechain_file = "/subagents/" in path_hint
    out = {"messages": {}, "tool_calls": [], "tool_errors": [], "artifacts": [], "turns": [],
           "events": [], "sessions": {}, "counts": collections.Counter()}
    counts = out["counts"]

    def session(sid):
        return out["sessions"].setdefault(sid, {})

    for raw in data.split(b"\n"):
        if not raw:
            continue
        if b'"type":"assistant"' in raw:
            kind = "assistant"
        elif b'"type":"user"' in raw:
            if b'"is_error":true' not in raw and not (b'"tool_use_id"' in raw and b"artifact/" in raw):
                counts["user", "skipped"] += 1
                continue
            kind = "user"
        elif b'"type":"system"' in raw:
            if not (b'"subtype":"turn_duration"' in raw or b'"subtype":"compact_boundary"' in raw
                    or b'"subtype":"api_error"' in raw):
                counts[skipped_type(raw), "skipped"] += 1
                continue
            kind = "system"
        elif b'"type":"session-owner"' in raw or b'"type":"cost-state"' in raw or b'"type":"ai-title"' in raw:
            kind = "meta"
        else:
            counts[skipped_type(raw), "skipped"] += 1
            continue
        try:
            rec = json.loads(raw)
        except ValueError:
            counts[kind, "unusable"] += 1
            continue
        label = f"system:{rec.get('subtype')}" if kind == "system" else str(rec.get("type") or kind)
        sid = rec.get("sessionId") or rec.get("session_id")
        if not sid:
            counts[label, "unusable"] += 1
            continue
        t = ts_ms(rec.get("timestamp"))
        state = "skipped"

        if kind == "assistant":
            msg = rec.get("message") or {}
            model = msg.get("model")
            usage = msg.get("usage") or {}
            side = 1 if (rec.get("isSidechain") or sidechain_file) else 0
            if model == "<synthetic>":
                label = "assistant:synthetic"
            elif not (model and usage and t):
                state = "unusable"
            else:
                state = "used"
            if state == "used":
                cc = usage.get("cache_creation") or {}
                c5 = cc.get("ephemeral_5m_input_tokens") or 0
                c1 = cc.get("ephemeral_1h_input_tokens") or 0
                total_cc = usage.get("cache_creation_input_tokens") or 0
                if c5 + c1 < total_cc:  # older records do not split the cache write
                    c5 += total_cc - c5 - c1
                inp = usage.get("input_tokens") or 0
                outp = usage.get("output_tokens") or 0
                read = usage.get("cache_read_input_tokens") or 0
                think = (usage.get("output_tokens_details") or {}).get("thinking_tokens") or 0
                web = (usage.get("server_tool_use") or {}).get("web_search_requests") or 0
                fast = 1 if usage.get("speed") == "fast" else 0
                mid = msg.get("id") or rec.get("requestId") or rec.get("uuid")
                out["messages"][mid] = (
                    mid, sid, t, model, side, inp, outp, read, c5, c1, think, web, fast,
                    config.cost(model, inp, outp, read, c5, c1, bool(fast)), inp + read + c5 + c1)
            for block in msg.get("content") or []:
                if isinstance(block, dict) and block.get("type") == "tool_use" and block.get("id"):
                    name = block.get("name") or "?"
                    detail, arg = tool_detail(name, block.get("input"))
                    out["tool_calls"].append((block["id"], sid, t, name, detail, arg, side))
            if not side:
                s = session(sid)
                for key, field in (("cwd", "cwd"), ("version", "version"), ("gitBranch", "branch"),
                                   ("entrypoint", "entrypoint")):
                    if rec.get(key):
                        s[field] = rec[key]
        elif kind == "user":
            content = (rec.get("message") or {}).get("content")
            if not isinstance(content, list):
                content = []
            for block in content:
                if not isinstance(block, dict) or block.get("type") != "tool_result":
                    continue
                tid = block.get("tool_use_id")
                state = "used"
                if block.get("is_error"):
                    out["tool_errors"].append(tid)
                text = json.dumps(block.get("content")).encode() if not isinstance(block.get("content"), str) \
                    else block["content"].encode()
                m = ARTIFACT_URL.search(text)
                if m and not block.get("is_error"):
                    out["artifacts"].append((tid, t, m.group(0).decode(), sid))
        elif kind == "system":
            sub = rec.get("subtype")
            uid = rec.get("uuid")
            if sub in ("turn_duration", "compact_boundary", "api_error"):
                state = "used" if uid else "unusable"
            if sub == "turn_duration" and uid:
                out["turns"].append((uid, sid, t, rec.get("durationMs") or 0, rec.get("messageCount") or 0))
            elif sub == "compact_boundary" and uid:
                meta = rec.get("compactMetadata") or {}
                out["events"].append((uid, sid, t, "compaction", meta.get("preTokens"), meta.get("trigger")))
            elif sub == "api_error" and uid:
                err = rec.get("error") or rec.get("content") or ""
                out["events"].append((uid, sid, t, "api_error", None, str(err)[:200]))
        else:
            s = session(sid)
            typ = rec.get("type")
            if typ == "session-owner":
                state = "used" if rec.get("accountUuid") else "unusable"
            elif typ == "ai-title":
                state = "used" if rec.get("aiTitle") else "unusable"
            elif typ == "cost-state":
                state = "used" if rec.get("totalCostUSD") is not None else "unusable"
            if typ == "session-owner" and rec.get("accountUuid"):
                s["account"] = rec["accountUuid"]
            elif typ == "ai-title" and rec.get("aiTitle"):
                s["title"] = rec["aiTitle"]
            elif typ == "cost-state":
                s["cost_state"] = rec.get("totalCostUSD")
                s["lines_added"] = rec.get("totalLinesAdded")
                s["lines_removed"] = rec.get("totalLinesRemoved")
        counts[label, state] += 1
    out["messages"] = list(out["messages"].values())
    return out


def read_new(path, offset):
    """(rows, new offset) for the complete lines after offset."""
    with open(path, "rb") as f:
        f.seek(offset)
        data = f.read()
    end = data.rfind(b"\n")
    if end < 0:
        return None, offset
    return parse_lines(data[:end + 1], str(path)), offset + end + 1


def _work(job):
    path, offset = job
    try:
        rows, new_offset = read_new(path, offset)
    except OSError:
        return path, None, offset
    return path, rows, new_offset


SESSION_FIELDS = ("cwd", "project", "account", "title", "entrypoint", "version", "branch",
                  "cost_state", "lines_added", "lines_removed")


def write(conn, rows):
    if not rows:
        return
    conn.executemany("INSERT OR REPLACE INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows["messages"])
    conn.executemany(
        "INSERT INTO tool_calls(id, session_id, ts, name, detail, arg, sidechain) VALUES (?,?,?,?,?,?,?) "
        "ON CONFLICT(id) DO NOTHING", rows["tool_calls"])
    conn.executemany("UPDATE tool_calls SET is_error = 1 WHERE id = ?", [(t,) for t in rows["tool_errors"] if t])
    for tid, t, url, sid in rows["artifacts"]:
        call = conn.execute("SELECT name, detail, arg FROM tool_calls WHERE id = ?", (tid,)).fetchone()
        if not call:
            continue
        if (call["name"] in ARTIFACT_TOOLS and call["detail"] == "publish") or \
                (call["name"] == "Bash" and call["detail"] == "publish-artifact"):
            conn.execute("INSERT OR IGNORE INTO artifact_publishes VALUES (?,?,?,?,?,NULL)",
                         (tid, t, url, sid, call["arg"]))
    conn.executemany("INSERT OR REPLACE INTO turns VALUES (?,?,?,?,?)", rows["turns"])
    conn.executemany("INSERT OR REPLACE INTO events VALUES (?,?,?,?,?,?)", rows["events"])
    for sid, fields in rows["sessions"].items():
        if "cwd" in fields:
            fields["project"] = project_of(fields["cwd"])
        conn.execute("INSERT OR IGNORE INTO sessions(session_id) VALUES (?)", (sid,))
        sets = [(k, v) for k, v in fields.items() if k in SESSION_FIELDS and v is not None]
        if sets:
            conn.execute(f"UPDATE sessions SET {', '.join(k + ' = ?' for k, _ in sets)} WHERE session_id = ?",
                         [v for _, v in sets] + [sid])


def _changed_files(conn, paths):
    known = {r["path"]: r for r in conn.execute("SELECT * FROM files")}
    jobs = []
    for p in paths:
        try:
            st = p.stat()
        except OSError:
            continue
        row = known.get(str(p))
        offset = 0
        if row is not None:
            if row["size"] == st.st_size and row["mtime"] == st.st_mtime and row["inode"] == st.st_ino:
                continue
            # A file that shrank or was replaced is read again from the start.
            if row["inode"] == st.st_ino and st.st_size >= row["offset"]:
                offset = row["offset"]
        jobs.append((p, offset, st))
    return jobs


def ingest_transcripts(conn, workers=None):
    """Read new transcript lines. Returns the number of files that had news."""
    paths = []
    for d in config.projects_dirs():
        paths.extend(d.rglob("*.jsonl"))
    jobs = _changed_files(conn, paths)
    if not jobs:
        return 0
    stats = {str(p): st for p, _, st in jobs}
    work = [(str(p), off) for p, off, _ in jobs]
    if len(work) > 20:
        with ProcessPoolExecutor(max_workers=workers or min(8, os.cpu_count() or 2)) as pool:
            results = list(pool.map(_work, work, chunksize=4))
    else:
        results = [_work(j) for j in work]
    written = [m[2] for _, rows, _ in results if rows for m in rows["messages"] if m[2] is not None]
    with conn:
        # Tool calls first, so a result in a later file can find its call.
        for path, rows, new_offset in results:
            if rows:
                write(conn, rows)
        if written:
            db.refresh_hours(conn, min(written))
        counts = collections.Counter()
        for _, rows, _ in results:
            if rows:
                counts.update(rows["counts"])
        db.count_lines(conn, counts)
        for path, rows, new_offset in results:
            st = stats[path]
            conn.execute("INSERT OR REPLACE INTO files VALUES (?,?,?,?,?)",
                         (path, st.st_size, st.st_mtime, new_offset, st.st_ino))
    return len(jobs)


# Bump when project_of() changes, so stored labels are recomputed.
LABELS_VERSION = "2"


def relabel(conn):
    """Recompute stored project labels after project_of() changed."""
    from .db import get_meta, set_meta
    if get_meta(conn, "labels_version") == LABELS_VERSION:
        return
    with conn:
        for sid, cwd in conn.execute("SELECT session_id, cwd FROM sessions WHERE cwd IS NOT NULL").fetchall():
            conn.execute("UPDATE sessions SET project = ? WHERE session_id = ?", (project_of(cwd), sid))
        # Prompts keep only the label, so they are read again from the start.
        conn.execute("DELETE FROM prompts")
        for path in config.history_files():
            conn.execute("DELETE FROM files WHERE path = ?", (str(path),))
        set_meta(conn, "labels_version", LABELS_VERSION)


def ingest_history(conn):
    """Typed prompts from history.jsonl."""
    relabel(conn)
    added = 0
    for path in config.history_files():
        jobs = _changed_files(conn, [path])
        if not jobs:
            continue
        _, offset, st = jobs[0]
        with open(path, "rb") as f:
            f.seek(offset)
            data = f.read()
        end = data.rfind(b"\n")
        if end < 0:
            continue
        rows = []
        for raw in data[:end + 1].split(b"\n"):
            if not raw:
                continue
            try:
                rec = json.loads(raw)
            except ValueError:
                continue
            t = ts_ms(rec.get("timestamp"))
            text = rec.get("display") or ""
            if not t:
                continue
            kind = "command" if text.startswith("/") else "prompt"
            rows.append((t, rec.get("sessionId") or "", project_of(rec.get("project")), len(text), kind))
        with conn:
            conn.executemany("INSERT OR IGNORE INTO prompts VALUES (?,?,?,?,?)", rows)
            conn.execute("INSERT OR REPLACE INTO files VALUES (?,?,?,?,?)",
                         (str(path), st.st_size, st.st_mtime, offset + end + 1, st.st_ino))
        added += len(rows)
    return added


def sync_accounts(conn):
    """Map each login's account UUID to its number, so sessions show which seat ran them.

    When two logins are the same account, the lower number keeps it: a second login
    as the home account must not move the home account's sessions to that seat.
    """
    seen = set()
    with conn:
        for n, _, cfg in config.account_dirs():
            try:
                acct = json.loads(cfg.read_text()).get("oauthAccount") or {}
            except (OSError, ValueError):
                continue
            if acct.get("accountUuid") and acct["accountUuid"] not in seen:
                seen.add(acct["accountUuid"])
                conn.execute("INSERT OR REPLACE INTO accounts VALUES (?,?,?,?,?)",
                             (acct["accountUuid"], n, acct.get("emailAddress"), acct.get("organizationRole"),
                              acct.get("organizationName")))
