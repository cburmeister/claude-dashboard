"""Pull requests from GitHub, through the gh CLI's GraphQL API.

Three syncs:
  - the PRs I opened (role 'author') and the PRs I reviewed (role 'reviewer'):
    a month-by-month backfill once, then whatever was updated since the last run;
  - org-wide merged PRs per week, with and without the "Generated with Claude
    Code" line, when an org is configured. Only search counts are fetched.
"""
import json
import shutil
import subprocess
import time
from datetime import date, datetime, timedelta, timezone

from . import config
from .db import get_meta, set_meta

PR_FIELDS = """
... on PullRequest {
  id number title url isDraft state createdAt mergedAt closedAt updatedAt
  additions deletions changedFiles body
  author { login }
  repository { nameWithOwner }
  reviews(first: 30) { totalCount nodes { author { login } submittedAt } }
  mine: reviews(first: 1, author: $login) { nodes { submittedAt } }
  timelineItems(itemTypes: [READY_FOR_REVIEW_EVENT], first: 1) {
    nodes { ... on ReadyForReviewEvent { createdAt } }
  }
}"""

SEARCH = """
query($q: String!, $login: String!, $cursor: String) {
  search(query: $q, type: ISSUE, first: 25, after: $cursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { %s }
  }
  rateLimit { remaining resetAt }
}""" % PR_FIELDS


class GitHubError(Exception):
    pass


def gh(*args, timeout=120):
    tool = shutil.which("gh") or "/opt/homebrew/bin/gh"
    try:
        res = subprocess.run([tool, *args], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError) as e:
        raise GitHubError(str(e)) from e
    if res.returncode != 0:
        raise GitHubError(res.stderr.strip()[:300] or f"gh exited {res.returncode}")
    return res.stdout


TRANSIENT = ("HTTP 502", "HTTP 503", "HTTP 504", "timed out", "timeout")


def graphql(query, **variables):
    args = ["api", "graphql", "-f", f"query={query}"]
    for k, v in variables.items():
        if v is not None:
            args += ["-f", f"{k}={v}"]
    for attempt in range(4):
        try:
            data = json.loads(gh(*args))
            break
        except GitHubError as e:
            # GitHub answers a slow search page with a 502 now and then; the same page usually works next time.
            if attempt == 3 or not any(t in str(e) for t in TRANSIENT):
                raise
            time.sleep(5 * (attempt + 1))
    if data.get("errors"):
        raise GitHubError(data["errors"][0].get("message", "GraphQL error"))
    return data["data"]


def login(conn):
    name = get_meta(conn, "github_login")
    if not name:
        name = gh("api", "user", "--jq", ".login").strip()
        with conn:
            set_meta(conn, "github_login", name)
    return name


def _ms(iso):
    if not iso:
        return None
    return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000)


def _row(node, role, me):
    author = (node.get("author") or {}).get("login")
    reviews = (node.get("reviews") or {}).get("nodes") or []
    others = sorted(_ms(r["submittedAt"]) for r in reviews
                    if r.get("submittedAt") and (r.get("author") or {}).get("login") not in (author, None))
    mine = ((node.get("mine") or {}).get("nodes") or [{}])
    ready = ((node.get("timelineItems") or {}).get("nodes") or [{}])
    body = node.get("body") or ""
    claude = int("Claude Code" in body or "Co-Authored-By: Claude" in body)
    return (node["id"], role, node["repository"]["nameWithOwner"], node["number"], node["title"], node["url"],
            author, node["state"], int(node["isDraft"]), _ms(node["createdAt"]),
            _ms(ready[0].get("createdAt")) if ready and ready[0] else None,
            others[0] if others else None,
            _ms(mine[0].get("submittedAt")) if mine and mine[0] else None,
            _ms(node.get("mergedAt")), _ms(node.get("closedAt")), _ms(node.get("updatedAt")),
            node.get("additions"), node.get("deletions"), node.get("changedFiles"), claude,
            (node.get("reviews") or {}).get("totalCount"))


def _search_all(conn, q, role, me):
    cursor, count = None, 0
    while True:
        data = graphql(SEARCH, q=q, login=me, cursor=cursor)
        nodes = [n for n in data["search"]["nodes"] if n and n.get("id")]
        with conn:
            conn.executemany("INSERT OR REPLACE INTO prs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                             [_row(n, role, me) for n in nodes])
        count += len(nodes)
        page = data["search"]["pageInfo"]
        if not page["hasNextPage"]:
            return count
        cursor = page["endCursor"]


def _months_back(n):
    today = date.today().replace(day=1)
    out = []
    for i in range(n, -1, -1):
        y, m = divmod(today.month - 1 - i, 12)
        start = date(today.year + y, m + 1, 1)
        end = (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
        out.append((start, end))
    return out


def sync_prs(conn):
    me = login(conn)
    queries = {"author": f"author:{me} is:pr", "reviewer": f"reviewed-by:{me} -author:{me} is:pr"}
    started = datetime.now(timezone.utc)
    total = 0
    for role, base in queries.items():
        key = f"github_{role}_synced"
        since = get_meta(conn, key)
        if since is None:
            # Month by month, remembering the last finished month, so a failure resumes there.
            done_key = f"github_{role}_backfilled_through"
            done = get_meta(conn, done_key, "")
            for start, end in _months_back(config.GITHUB_BACKFILL_MONTHS):
                if str(start) <= done:
                    continue
                total += _search_all(conn, f"{base} created:{start}..{end}", role, me)
                with conn:
                    set_meta(conn, done_key, str(start))
        else:
            # Ten minutes of overlap covers clock skew and search index lag.
            ts = datetime.fromisoformat(since) - timedelta(minutes=10)
            total += _search_all(conn, f"{base} updated:>={ts.strftime('%Y-%m-%dT%H:%M:%SZ')}", role, me)
        with conn:
            set_meta(conn, key, started.isoformat())
    return total


def _week_start(d):
    return d - timedelta(days=d.weekday())


def sync_org_weeks(conn, weeks=52, batch=8):
    """Merged PRs per week across the org, and the share with the Claude Code line."""
    org = config.GITHUB_ORG
    if not org:
        return 0
    today = date.today()
    this_week = _week_start(today)
    wanted = [this_week - timedelta(weeks=i) for i in range(weeks)]
    have = {r["week"]: r["fetched"] for r in conn.execute("SELECT week, fetched FROM org_weeks")}
    todo = []
    for w in wanted:
        key = int(datetime(w.year, w.month, w.day).timestamp() * 1000)
        fetched = have.get(key)
        # A week is final once it was fetched two days after it ended.
        final_after = int(datetime(w.year, w.month, w.day).timestamp() * 1000) + 9 * 86400_000
        if fetched is None or fetched < final_after:
            todo.append((w, key))
    done = 0
    for i in range(0, len(todo), batch):
        chunk = todo[i:i + batch]
        decl, fields, variables = [], [], {}
        for j, (w, _) in enumerate(chunk):
            rng = f"{w}..{w + timedelta(days=6)}"
            variables[f"a{j}"] = f"org:{org} is:pr is:merged merged:{rng}"
            variables[f"b{j}"] = f'org:{org} is:pr is:merged merged:{rng} "Generated with Claude Code" in:body'
            decl += [f"$a{j}: String!", f"$b{j}: String!"]
            fields += [f"a{j}: search(query: $a{j}, type: ISSUE, first: 1) {{ issueCount }}",
                       f"b{j}: search(query: $b{j}, type: ISSUE, first: 1) {{ issueCount }}"]
        query = f"query({', '.join(decl)}) {{ {' '.join(fields)} }}"
        data = graphql(query, **variables)
        now = int(time.time() * 1000)
        with conn:
            for j, (w, key) in enumerate(chunk):
                conn.execute("INSERT OR REPLACE INTO org_weeks VALUES (?,?,?,?)",
                             (key, data[f"a{j}"]["issueCount"], data[f"b{j}"]["issueCount"], now))
        done += len(chunk)
        time.sleep(2)  # stay clear of GitHub's secondary rate limit on search
    return done
