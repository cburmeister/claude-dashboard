import json
import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from claude_dashboard import collector, config, db, seats, transcripts


def line(**rec):
    return json.dumps(rec, separators=(",", ":"))


def assistant(mid, ts, content, usage=None, sid="s1", model="claude-opus-5-5", **extra):
    return line(type="assistant", sessionId=sid, timestamp=ts, cwd=str(config.HOME / "src" / "org" / "repo"),
                version="2.1.0", gitBranch="main", requestId="r-" + mid,
                message={"id": mid, "model": model, "content": content,
                         "usage": usage or {"input_tokens": 10, "output_tokens": 100, "cache_read_input_tokens": 1000,
                                            "cache_creation_input_tokens": 200,
                                            "cache_creation": {"ephemeral_5m_input_tokens": 0,
                                                               "ephemeral_1h_input_tokens": 200}}},
                **extra)


def transcript(base=datetime(2026, 12, 1, 10, tzinfo=timezone.utc)):
    def t(minutes):
        return (base + timedelta(minutes=minutes)).isoformat()
    return "\n".join([
        line(type="session-owner", accountUuid="acct-1", sessionId="s1"),
        line(type="ai-title", aiTitle="Fix the thing", sessionId="s1"),
        # One response written as two records (text, then a tool call): counted once.
        assistant("m1", t(0), [{"type": "text", "text": "hi"}]),
        assistant("m1", t(0), [{"type": "tool_use", "id": "t1", "name": "Bash",
                                "input": {"command": "cd ~/x && gh pr view 3"}}]),
        assistant("m2", t(1), [{"type": "tool_use", "id": "t2", "name": "mcp__main__Artifact",
                                "input": {"file_path": "/tmp/report.html"}}]),
        line(type="user", sessionId="s1", timestamp=t(0.5),
             message={"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "is_error": True,
                                                   "content": "boom"}]}),
        line(type="user", sessionId="s1", timestamp=t(1.5),
             message={"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t2",
                                                   "content": [{"type": "text",
                                                                "text": '{"url":"https://claude.ai/artifact/abc-123"}'}]}]}),
        line(type="system", subtype="turn_duration", durationMs=90_000, messageCount=4, uuid="u1", sessionId="s1",
             timestamp=t(2)),
        line(type="system", subtype="compact_boundary", uuid="u2", sessionId="s1", timestamp=t(3),
             compactMetadata={"trigger": "auto", "preTokens": 240000}),
        line(type="cost-state", sessionId="s1", totalCostUSD=1.5, totalLinesAdded=7, totalLinesRemoved=2),
        line(type="assistant", sessionId="s1", timestamp=t(4),
             message={"id": "m3", "model": "<synthetic>", "content": [], "usage": {"input_tokens": 0}}),
    ]) + "\n"


class ParseTest(unittest.TestCase):
    def test_parse_lines(self):
        rows = transcripts.parse_lines(transcript().encode(), "/x/s1.jsonl")
        self.assertEqual([m[0] for m in rows["messages"]], ["m1", "m2"])  # deduped, synthetic skipped
        self.assertEqual([(t[0], t[3], t[4]) for t in rows["tool_calls"]],
                         [("t1", "Bash", "gh pr"), ("t2", "mcp__main__Artifact", "publish")])
        self.assertEqual(rows["tool_errors"], ["t1"])
        self.assertEqual([a[2] for a in rows["artifacts"]], ["https://claude.ai/artifact/abc-123"])
        self.assertEqual(rows["turns"][0][3], 90_000)
        self.assertEqual(rows["events"][0][3:], ("compaction", 240000, "auto"))
        s = rows["sessions"]["s1"]
        self.assertEqual((s["account"], s["title"], s["cost_state"], s["branch"]), ("acct-1", "Fix the thing", 1.5, "main"))

    def test_subagent_file_is_sidechain(self):
        rows = transcripts.parse_lines(transcript().encode(), "/x/s1/subagents/agent-1.jsonl")
        self.assertTrue(all(m[4] == 1 for m in rows["messages"]))

    def test_bash_detail(self):
        cases = {"git log -3": "git log", "FOO=1 python3 -m x": "python3", "~/bin/claude-account list": "claude-account list",
                 "cd /a; rg foo": "rg", "x | publish-artifact y": "publish-artifact", "": None}
        for cmd, want in cases.items():
            self.assertEqual(transcripts.bash_detail(cmd), want, cmd)

    def test_project_of(self):
        h = config.HOME
        self.assertEqual(transcripts.project_of(str(h / "src" / "org" / "repo" / "web")), "repo")
        self.assertEqual(transcripts.project_of(str(h / "src" / "org")), "~/src/org")
        self.assertEqual(transcripts.project_of("/private/tmp/claude-501/x/scratchpad"), "scratchpad")
        self.assertEqual(transcripts.project_of(None), "unknown")


class CostTest(unittest.TestCase):
    def test_sonnet_matches_list_price(self):
        # 1M of each: $2 in, $10 out, $0.10 read, $2.50 5m write, $4 1h write.
        self.assertAlmostEqual(config.cost("claude-sonnet-5-5", 1e6, 1e6, 1e6, 1e6, 1e6), 18.6)

    def test_variants_and_fast(self):
        base = config.cost("claude-opus-5-5", 1000, 1000, 0, 0, 0)
        self.assertAlmostEqual(config.cost("claude-opus-5-5[1m]", 1000, 1000, 0, 0, 0), base)
        self.assertAlmostEqual(config.cost("claude-opus-5-5", 1000, 1000, 0, 0, 0, fast=True), 2 * base)
        self.assertEqual(config.model_key("claude-haiku-4-5-20251001"), "claude-haiku-4-5")
        self.assertEqual(config.cost("some-other-model", 1, 1, 1, 1, 1), 0.0)


class HourlyTest(unittest.TestCase):
    def test_summary_matches_raw_rows_for_whole_hours(self):
        conn = sqlite3.connect(":memory:")
        conn.executescript(db.SCHEMA)
        base = 1_800_000_000_000 - 1_800_000_000_000 % db.HOUR_MS
        row = lambda i: (f"m{i}", f"s{i % 3}", base + i * 7 * 60_000, "claude-opus-5-5", i % 2,
                         1, 2, 3, 4, 5, 6, 0, 0, 0.5 + i, 100 + i)
        insert = "INSERT OR REPLACE INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
        conn.executemany(insert, [row(i) for i in range(60)])
        db.refresh_hours(conn)
        conn.executemany(insert, [row(i) for i in range(50, 90)])
        db.refresh_hours(conn, base + 50 * 7 * 60_000)
        # The Grafana board reads the summary by whole hours.
        hour = base // db.HOUR_MS
        for first, last in [(0, 0), (0, 2), (1, 5), (0, 12)]:
            got = conn.execute("""SELECT sum(n), sum(cost), count(DISTINCT session_id), max(context)
                FROM message_hours WHERE h >= ? AND h <= ?""", [hour + first, hour + last]).fetchone()
            want = conn.execute("""SELECT count(*), sum(cost), count(DISTINCT session_id), max(context)
                FROM messages WHERE ts >= ? AND ts < ?""",
                                [base + first * db.HOUR_MS, base + (last + 1) * db.HOUR_MS]).fetchone()
            self.assertEqual(got, want, (first, last))


class CollectorTest(unittest.TestCase):
    def test_a_failing_task_backs_off_and_the_others_run(self):
        ran = []

        def bad(conn):
            raise RuntimeError("no")

        todo = [("bad", 15, bad), ("good", 15, lambda conn: ran.append(1) or 1)]
        due = {}
        with self.assertLogs("claude-dashboard", level="ERROR"):
            collector.run_due(None, todo, due, now=1000.0)
        self.assertEqual(ran, [1])
        self.assertGreater(due["bad"], due["good"])  # the failed task waits twice as long
        collector.run_due(None, todo, due, now=1000.0)  # nothing is due yet
        self.assertEqual(ran, [1])

    def test_github_tasks_are_optional(self):
        names = lambda on: [name for name, _, _ in collector.tasks(on)]
        self.assertEqual(names(False), ["accounts", "transcripts", "history", "seats"])
        self.assertEqual(names(True)[4:], ["pull requests", "org adoption"])


class SameAccountTest(unittest.TestCase):
    def test_second_login_as_the_home_account_is_not_a_second_seat(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            dirs = []
            for n, uuid in ((1, "acct-home"), (2, "acct-home"), (3, "acct-other")):
                d = tmp / f"claude-{n}"
                d.mkdir()
                (d / ".claude.json").write_text(json.dumps({"oauthAccount": {
                    "accountUuid": uuid, "emailAddress": f"{uuid}@example.com", "organizationRole": "user"}}))
                dirs.append((n, d, d / ".claude.json"))
            with mock.patch.object(config, "DATA_DIR", tmp / "data"), \
                    mock.patch.object(config, "DB_PATH", tmp / "data" / "d.db"), \
                    mock.patch.object(config, "account_dirs", lambda: dirs), \
                    mock.patch.object(config, "user_temp_dir", lambda: tmp):
                for n, d, _ in dirs:
                    seats.cache_path(n, d).write_text(json.dumps({"limits": [{"kind": "session", "percent": 40}]}))
                self.assertEqual([(s["n"], s["same_as"]) for s in seats.read_caches()], [(1, None), (2, 1), (3, None)])
                conn = db.connect()
                self.assertEqual(seats.sample(conn), 2)
                self.assertEqual([r[0] for r in conn.execute("SELECT DISTINCT account FROM seat_samples ORDER BY 1")],
                                 [1, 3])
                transcripts.sync_accounts(conn)
                self.assertEqual({r[0]: r[1] for r in conn.execute("SELECT uuid, n FROM accounts")},
                                 {"acct-home": 1, "acct-other": 3})


class StaleSeatTest(unittest.TestCase):
    def test_one_stale_seat_is_refreshed_while_another_is_fresh(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            dirs = [(1, tmp / "claude-1", None), (2, tmp / "claude-2", None)]
            tool = tmp / "claude-account"
            tool.write_text("#!/bin/sh\necho ran >> \"$(dirname \"$0\")/runs\"\n")
            tool.chmod(0o755)
            runs = lambda: len((tmp / "runs").read_text().split()) if (tmp / "runs").exists() else 0
            with mock.patch.object(config, "account_dirs", lambda: dirs), \
                    mock.patch.object(config, "user_temp_dir", lambda: tmp), \
                    mock.patch.object(seats.shutil, "which", lambda name: str(tool)), \
                    mock.patch.object(seats, "_last_refresh", 0.0):
                fresh, stale = seats.cache_path(1, dirs[0][1]), seats.cache_path(2, dirs[1][1])
                fresh.write_text("{}")
                stale.write_text("{}")
                now = fresh.stat().st_mtime
                os.utime(stale, (now - 3 * 86400, now - 3 * 86400))
                self.assertTrue(seats.refresh_if_stale(now))        # seat 2 is stale, seat 1 is not
                self.assertFalse(seats.refresh_if_stale(now + 60))   # not again within five minutes
                self.assertTrue(seats.refresh_if_stale(now + 301))
                self.assertEqual(runs(), 2)
                os.utime(stale, (now + 301, now + 301))
                os.utime(fresh, (now + 301, now + 301))
                self.assertFalse(seats.refresh_if_stale(now + 500))  # every cache is fresh: nothing to do
                self.assertEqual(runs(), 2)


class UnpricedTest(unittest.TestCase):
    def test_unknown_model_is_reported_then_repriced_when_the_table_has_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            proj = tmp / "projects" / "-repo"
            proj.mkdir(parents=True)
            now = datetime.now().astimezone()
            when = (now - timedelta(minutes=20)).isoformat()
            (proj / "s1.jsonl").write_text("\n".join([
                assistant("m1", when, []),
                assistant("m2", when, [], model="claude-next-9"),
                assistant("m3", when, [], model="claude-next-9", sid="s2"),
                # A new minor version borrows the price of the entry it starts with.
                assistant("m4", when, [], model="claude-opus-5-6[1m]",
                          usage={"input_tokens": 10, "output_tokens": 10}),
                # A dated id is its base model, and is in the table.
                assistant("m5", when, [], model="claude-haiku-4-5-20251001"),
            ]) + "\n")
            priced = config.cost("claude-opus-5-5", 10, 100, 1000, 0, 200) + \
                config.cost("claude-haiku-4-5", 10, 100, 1000, 0, 200)
            guessed = config.cost("claude-opus-5", 10, 10, 0, 0, 0)
            with mock.patch.object(config, "DATA_DIR", tmp / "data"), \
                    mock.patch.object(config, "DB_PATH", tmp / "data" / "d.db"), \
                    mock.patch.object(config, "projects_dirs", lambda: [tmp / "projects"]), \
                    mock.patch.object(config, "history_files", lambda: []), \
                    mock.patch.object(config, "account_dirs", lambda: []):
                conn = db.connect()
                transcripts.ingest_transcripts(conn)
                total = lambda c: c.execute("SELECT sum(cost) FROM messages").fetchone()[0]
                self.assertAlmostEqual(total(conn), priced + guessed)  # the unknown model counts as $0
                self.assertEqual(conn.execute(
                    "SELECT count(*), sum(cost) FROM messages WHERE model LIKE 'claude-next-9%'").fetchone()[:], (2, 0))
                self.assertIsNone(config.model_key("claude-next-9"))
                self.assertEqual(config.assumed_price("claude-opus-5-6[1m]"), "claude-opus-5")
                self.assertIsNone(config.assumed_price("claude-haiku-4-5-20251001"))
                conn.close()
                # The table gains the model: stored costs are recomputed on the next connect.
                with mock.patch.dict(config.PRICES, {"claude-next-9": (1.0, 5.0, 0.1), "claude-opus-5-6": (3.0, 15.0, 0.3)}):
                    conn = db.connect()
                    self.assertAlmostEqual(total(conn),
                                           priced + 2 * config.cost("claude-next-9", 10, 100, 1000, 0, 200)
                                           + config.cost("claude-opus-5-6", 10, 10, 0, 0, 0))
                    self.assertEqual(db.reprice(conn), 0)  # nothing left to change
                    conn.close()


class ReaderCountsTest(unittest.TestCase):
    def test_lines_are_counted_as_used_skipped_or_unusable(self):
        text = transcript() + "\n".join([
            line(type="brand-new", sessionId="s1"),
            line(sessionId="s1", type="later-type", note="the type key does not lead the line"),
            line(type="system", subtype="away_summary", sessionId="s1"),
            line(type="user", sessionId="s1", message={"role": "user", "content": "a prompt"}),
            line(type="assistant", sessionId="s1", timestamp="2026-12-01T10:00:00+00:00",
                 message={"id": "m8", "model": "claude-opus-5-5", "content": []}),  # no usage
            line(type="system", subtype="turn_duration", durationMs=5, sessionId="s1"),  # no uuid
            "not json",
        ]) + "\n"
        counts = transcripts.parse_lines(text.encode(), "/x/s1.jsonl")["counts"]
        self.assertEqual(dict(counts), {
            ("session-owner", "used"): 1, ("ai-title", "used"): 1, ("assistant", "used"): 3, ("user", "used"): 2,
            ("system:turn_duration", "used"): 1, ("system:compact_boundary", "used"): 1, ("cost-state", "used"): 1,
            ("assistant:synthetic", "skipped"): 1, ("brand-new", "skipped"): 1, ("later-type", "skipped"): 1,
            ("system:away_summary", "skipped"): 1, ("user", "skipped"): 1, ("(not JSON)", "skipped"): 1,
            ("assistant", "unusable"): 1, ("system:turn_duration", "unusable"): 1})

    def test_counts_add_up_by_day_type_and_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            with mock.patch.object(config, "DATA_DIR", tmp), mock.patch.object(config, "DB_PATH", tmp / "d.db"):
                conn = db.connect()
                day = 86_400_000
                now = 100 * day
                with conn:
                    db.count_lines(conn, {("assistant", "used"): 30, ("mode", "skipped"): 70}, (now - 40 * day) / 1000)
                    db.count_lines(conn, {("assistant", "used"): 10, ("mode", "skipped"): 20,
                                          ("assistant", "unusable"): 4, ("api-request", "skipped"): 6}, now / 1000 - 3600)
                    db.count_lines(conn, {("assistant", "used"): 5}, now / 1000 - 3600)  # the same day adds up
                rows = {(r[0], r[1]): r[2] for r in conn.execute(
                    "SELECT type, state, sum(n) FROM reader_days GROUP BY 1, 2")}
                self.assertEqual(rows, {("assistant", "used"): 45, ("mode", "skipped"): 90,
                                        ("assistant", "unusable"): 4, ("api-request", "skipped"): 6})
                self.assertEqual(conn.execute("SELECT count(DISTINCT day) FROM reader_days").fetchone()[0], 2)
                conn.close()


class EndToEndTest(unittest.TestCase):
    def test_ingest_fills_the_tables(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            proj = tmp / "projects" / "-repo"
            proj.mkdir(parents=True)
            now = datetime.now().astimezone()
            text = transcript(now - timedelta(minutes=30))
            (proj / "s1.jsonl").write_text(text)
            history = tmp / "history.jsonl"
            history.write_text(line(display="hello", timestamp=int(now.timestamp() * 1000) - 60_000,
                                    project=str(config.HOME / "src" / "org" / "repo"), sessionId="s1") + "\n")
            with mock.patch.object(config, "DATA_DIR", tmp / "data"), \
                    mock.patch.object(config, "DB_PATH", tmp / "data" / "d.db"), \
                    mock.patch.object(config, "projects_dirs", lambda: [tmp / "projects"]), \
                    mock.patch.object(config, "history_files", lambda: [history]), \
                    mock.patch.object(config, "account_dirs", lambda: []):
                conn = db.connect()
                self.assertEqual(transcripts.ingest_transcripts(conn), 1)
                self.assertEqual(transcripts.ingest_transcripts(conn), 0)  # nothing new
                # Appending a line reads only the new bytes.
                with open(proj / "s1.jsonl", "a") as f:
                    f.write(assistant("m9", now.isoformat(), []) + "\n")
                self.assertEqual(transcripts.ingest_transcripts(conn), 1)
                self.assertEqual(transcripts.ingest_history(conn), 1)
                one = lambda sql: tuple(conn.execute(sql).fetchone())
                self.assertEqual(one("SELECT count(*), max(title) FROM sessions"), (1, "Fix the thing"))
                self.assertEqual(one("SELECT count(*) FROM prompts WHERE kind = 'prompt'")[0], 1)
                self.assertEqual(one("SELECT count(*), sum(is_error) FROM tool_calls"), (2, 1))
                self.assertEqual(one("SELECT count(*) FROM artifact_publishes")[0], 1)
                self.assertEqual(one("SELECT count(*) FROM events WHERE kind = 'compaction'")[0], 1)
                # The hourly summary, which the Grafana board reads, holds the same cost as the raw rows.
                self.assertGreater(one("SELECT sum(cost) FROM messages")[0], 0)
                self.assertAlmostEqual(one("SELECT sum(cost) FROM message_hours")[0],
                                       one("SELECT sum(cost) FROM messages")[0])


if __name__ == "__main__":
    unittest.main()
