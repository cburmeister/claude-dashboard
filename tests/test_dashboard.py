import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from claude_dashboard import api, config, db, seats, supervisor, transcripts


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


class ApiHelpersTest(unittest.TestCase):
    def test_buckets_align_to_local_days(self):
        starts, end, unit, step = api.buckets("30d", now=datetime(2026, 12, 11, 15, 30))
        self.assertEqual((len(starts), unit), (30, "day"))
        self.assertEqual(datetime.fromtimestamp(starts[-1] / 1000), datetime(2026, 12, 11))
        self.assertEqual(datetime.fromtimestamp(end / 1000), datetime(2026, 12, 12))
        starts, _, unit, _ = api.buckets("7d", now=datetime(2026, 12, 11, 16, 5))
        self.assertEqual((len(starts), unit), (7, "day"))
        self.assertEqual(datetime.fromtimestamp(starts[-1] / 1000), datetime(2026, 12, 11))
        starts, _, _, _ = api.buckets("24h", now=datetime(2026, 12, 11, 16, 5))
        self.assertEqual(datetime.fromtimestamp(starts[-1] / 1000), datetime(2026, 12, 11, 16))
        starts, _, unit, step = api.buckets("7d", now=datetime(2026, 12, 11, 16, 5), unit="hour")
        self.assertEqual((len(starts), unit, step), (168, "hour", 1))
        starts, _, unit, _ = api.buckets("30d", now=datetime(2026, 12, 11, 16, 5), unit="week")
        self.assertEqual((len(starts), unit), (5, "week"))
        _, _, unit, _ = api.buckets("1y", unit="hour")  # not offered for a year: the default
        self.assertEqual(unit, "week")

    def test_histogram_and_names(self):
        self.assertEqual([b["n"] for b in api.histogram([0.5, 2, 30, 200])], [1, 1, 0, 1, 0, 1])
        self.assertEqual(api.model_name("claude-opus-5-5[1m]"), "Opus 5.5")
        self.assertEqual(api.model_name("claude-haiku-4-5-20251001"), "Haiku 4.5")

    def test_downsample_keeps_peaks(self):
        pts = [(i * 1000, float(i % 7)) for i in range(2000)]
        out = api.downsample(pts, 70_000)
        self.assertLessEqual(len(out), 400)
        self.assertTrue(all(v == 6.0 for _, v in out[:-1]))


class HourlyTest(unittest.TestCase):
    def test_responses_match_raw_rows_for_any_window(self):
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
        windows = [(base + 13 * 60_000, base + 5 * db.HOUR_MS + 1), (base, base + 2 * db.HOUR_MS),
                   (base + 61_000, base + 1_000_000), (base, base + 12 * db.HOUR_MS)]
        for a, b in windows:
            r, ra = api.responses(api.Q(), a, b)
            got = conn.execute(f"SELECT sum(n), sum(cost), count(DISTINCT session_id), max(context) FROM ({r})",
                               ra).fetchone()
            want = conn.execute("""SELECT count(*), sum(cost), count(DISTINCT session_id), max(context)
                FROM messages WHERE ts >= ? AND ts < ?""", [a, b]).fetchone()
            self.assertEqual(got, want, (a - base, b - base))


class SupervisorTest(unittest.TestCase):
    def test_fanout_from_runs_and_present_replies(self):
        t = 1_000_000_000
        ps = [(t, t + 30_000, t + 90_000)] * 3 + [(t, t + 30_000, t + 630_000)]
        s = supervisor.summarize(ps)
        self.assertEqual((s["nt"], s["it"], s["fanout"]), (30, 60, 1.5))
        self.assertEqual(s["away_share"], 0.25)
        self.assertAlmostEqual(s["waiting_share"], 780 / 900)
        self.assertEqual((s["long_runs"], s["long_work"]), (0, 0))
        self.assertIsNone(supervisor.summarize([(t, t + 30_000, t + 630_000)]))

    def test_busy_merges_overlaps_and_keeps_weekday_hours(self):
        at = lambda *a: int(datetime(2026, 12, 7, *a).timestamp() * 1000)
        sat = int(datetime(2026, 12, 12, 10).timestamp() * 1000)
        ps = [(0, at(10, 0, 0), at(10, 1, 0)), (0, at(10, 0, 30), at(10, 2, 0)), (0, sat, sat + 60_000)]
        b = supervisor.busy(ps)
        self.assertEqual(b["hours"], 1)
        self.assertAlmostEqual(b["median"], 120 / 3600)
        self.assertEqual(b["bins"][0], 1)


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
                current = api.seat_section(conn, mock.Mock(account=None), 0, 2**62)["current"]
                self.assertEqual([s.get("same_as") for s in current], [None, 1, None])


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
                d = api.dashboard(conn, "24h")
                self.assertAlmostEqual(d["kpis"]["cost"], priced + guessed)  # the unknown model counts as $0
                self.assertEqual([(m["id"], m["priced_as"], m["responses"]) for m in d["unpriced"]],
                                 [("claude-next-9", None, 2), ("claude-opus-5-6", "claude-opus-5", 1)])
                self.assertEqual([round(m["cost"], 6) for m in d["unpriced"]], [0, round(guessed, 6)])
                # Outside the range there is nothing to report.
                self.assertIsNone(api.unpriced(conn, api.Q(), 0, 1000))
                conn.close()
                # The table gains the model: stored costs are recomputed on the next connect.
                with mock.patch.dict(config.PRICES, {"claude-next-9": (1.0, 5.0, 0.1), "claude-opus-5-6": (3.0, 15.0, 0.3)}):
                    conn = db.connect()
                    d = api.dashboard(conn, "24h")
                    self.assertIsNone(d["unpriced"])
                    self.assertAlmostEqual(d["kpis"]["cost"],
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

    def test_report_names_unusable_records_and_new_types(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            with mock.patch.object(config, "DATA_DIR", tmp), mock.patch.object(config, "DB_PATH", tmp / "d.db"):
                conn = db.connect()
                self.assertIsNone(api.reader(conn, 0))
                day = 86_400_000
                now = 100 * day
                with conn:
                    db.count_lines(conn, {("assistant", "used"): 30, ("mode", "skipped"): 70}, (now - 40 * day) / 1000)
                    db.count_lines(conn, {("assistant", "used"): 10, ("mode", "skipped"): 20,
                                          ("assistant", "unusable"): 4, ("api-request", "skipped"): 6}, now / 1000 - 3600)
                r = api.reader(conn, now)
                self.assertEqual((r["week"]["lines"], r["week"]["used"], r["week"]["unusable"]), (40, 10, 4))
                self.assertEqual(r["unusable"], [{"type": "assistant", "n": 4}])
                self.assertEqual([(t["type"], t["n"]) for t in r["new_types"]], [("api-request", 6)])
                conn.close()


class EndToEndTest(unittest.TestCase):
    def test_ingest_then_dashboard(self):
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
                d = api.dashboard(conn, "24h")
                k = d["kpis"]
                self.assertEqual((k["sessions"], k["prompts"], k["tool_calls"], k["artifacts"], k["compactions"]),
                                 (1, 1, 2, 1, 1))
                self.assertAlmostEqual(k["tool_error_rate"], 0.5)
                self.assertEqual(d["tables"]["sessions"][0]["title"], "Fix the thing")
                self.assertEqual(sum(sum(v) for v in d["series"]["cost_by_model"].values()), k["cost"])
                self.assertAlmostEqual(sum(sum(v) for v in d["series"]["cost_by_project"].values()), k["cost"])
                self.assertEqual(len(d["previous_series"]["cost"]), len(d["x"]))
                deep = d["deep"]
                (s,) = deep["timeline"]["sessions"]
                self.assertEqual((s["session_id"], s["live"], deep["timeline"]["live"]), ("s1", True, ["s1"]))
                self.assertTrue(s["spans"] and all(a < b for a, b in s["spans"]))
                self.assertAlmostEqual((s["busy"] or 0) / 3_600_000, k["busy_hours"])
                self.assertAlmostEqual(sum(deep["calendar"]["cost"]), k["cost"], delta=0.01)
                self.assertEqual(sum(deep["calendar"]["prompts"]), 1)
                self.assertEqual(datetime.fromtimestamp(deep["calendar"]["days"][0] / 1000).weekday(), 0)
                self.assertEqual(len(deep["pr_weeks"]["weeks"]), 104)
                self.assertEqual(deep["trouble"]["compactions"], 1)
                self.assertEqual((d["supervisor"]["pairs"], d["supervisor"]["busy"]["hours"]), (0, 0))
                self.assertIsNone(d["unpriced"])
                self.assertEqual((d["reader"]["week"]["unusable"], d["reader"]["new_types"]), (0, []))
                self.assertGreater(d["reader"]["week"]["used"], 0)
                json.dumps(d)  # the payload serializes


if __name__ == "__main__":
    unittest.main()
