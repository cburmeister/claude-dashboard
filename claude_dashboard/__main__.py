"""claude-dashboard: serve the dashboard, or run one collection pass.

usage: python3 -m claude_dashboard [serve] [--port N] [--no-github]
       python3 -m claude_dashboard ingest [--no-github]
"""
import argparse
import logging
import time

from . import config, db, github, seats, transcripts


def ingest(github_enabled):
    conn = db.connect()
    steps = [("accounts", transcripts.sync_accounts), ("transcripts", transcripts.ingest_transcripts),
             ("history", transcripts.ingest_history), ("seats", seats.sample)]
    if github_enabled:
        steps += [("pull requests", github.sync_prs), ("org adoption", github.sync_org_weeks)]
    for name, fn in steps:
        started = time.perf_counter()
        try:
            result = fn(conn)
            print(f"{name:14} {result!s:>8}  {time.perf_counter() - started:6.1f}s")
        except Exception as e:
            print(f"{name:14} failed: {e}")


def main():
    parser = argparse.ArgumentParser(prog="claude-dashboard")
    parser.add_argument("command", nargs="?", default="serve", choices=["serve", "ingest"])
    parser.add_argument("--host", default=config.HOST)
    parser.add_argument("--port", type=int, default=config.PORT)
    parser.add_argument("--no-github", action="store_true", help="skip the GitHub syncs")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    if args.command == "ingest":
        ingest(not args.no_github)
    else:
        from .server import serve
        serve(args.host, args.port, github_enabled=not args.no_github)


if __name__ == "__main__":
    main()
