"""claude-dashboard: keep collecting, or run one collection pass.

usage: python3 -m claude_dashboard [collect] [--no-github]
       python3 -m claude_dashboard ingest [--no-github]
"""
import argparse
import logging
import time

from . import collector, db, seats


def ingest(github_enabled):
    conn = db.connect()
    for name, _, fn in collector.tasks(github_enabled):
        if name == "seats":
            fn = seats.sample  # one pass reads the caches as they are
        started = time.perf_counter()
        try:
            result = fn(conn)
            print(f"{name:14} {result!s:>8}  {time.perf_counter() - started:6.1f}s")
        except Exception as e:
            print(f"{name:14} failed: {e}")


def main():
    parser = argparse.ArgumentParser(prog="claude-dashboard")
    parser.add_argument("command", nargs="?", default="collect", choices=["collect", "ingest"])
    parser.add_argument("--no-github", action="store_true", help="skip the GitHub syncs")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    if args.command == "ingest":
        ingest(not args.no_github)
    else:
        collector.collect(github_enabled=not args.no_github)


if __name__ == "__main__":
    main()
