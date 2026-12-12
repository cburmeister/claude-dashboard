"""The HTTP server and the background collector, in one process.

The collector runs each source on its own interval in one thread. The page
asks for /api/dashboard; answers are cached for a few seconds per filter set
and dropped as soon as the collector stores something new.
"""
import gzip
import json
import logging
import mimetypes
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import api, config, db, github, seats, transcripts

log = logging.getLogger("claude-dashboard")


class Collector(threading.Thread):
    """Runs each task on its interval. A failing task logs, backs off and retries."""

    def __init__(self, github_enabled=True):
        super().__init__(daemon=True, name="collector")
        self.version = 0
        self.lock = threading.Lock()
        self.tasks = [
            # name, interval in seconds, function
            ("accounts", 600, transcripts.sync_accounts),
            ("transcripts", 15, transcripts.ingest_transcripts),
            ("history", 15, transcripts.ingest_history),
            ("seats", 60, self._seats),
        ]
        if github_enabled:
            self.tasks += [("pull requests", 600, github.sync_prs), ("org adoption", 6 * 3600, github.sync_org_weeks)]
        self.status = {name: {"interval": every, "last_ok": None, "last_error": None, "error": None,
                              "duration_ms": None, "result": None, "next": 0} for name, every, _ in self.tasks}

    @staticmethod
    def _seats(conn):
        seats.refresh_if_stale()
        return seats.sample(conn)

    def run(self):
        conn = db.connect()
        while True:
            now = time.time()
            for name, every, fn in self.tasks:
                st = self.status[name]
                if now < st["next"]:
                    continue
                started = time.perf_counter()
                try:
                    result = fn(conn)
                    st.update(last_ok=time.time(), error=None, result=result,
                              duration_ms=round((time.perf_counter() - started) * 1000), next=time.time() + every)
                    if result:
                        with self.lock:
                            self.version += 1
                except Exception as e:  # keep collecting the other sources
                    log.error("%s failed: %s", name, e)
                    log.debug(traceback.format_exc())
                    st.update(last_error=time.time(), error=str(e)[:300], next=time.time() + min(every * 2, 1800))
            time.sleep(2)

    def snapshot(self):
        return {name: {k: v for k, v in st.items() if k != "next"} for name, st in self.status.items()}


class Handler(BaseHTTPRequestHandler):
    server_version = "claude-dashboard"
    local = threading.local()
    collector = None
    cache = {}
    cache_lock = threading.Lock()

    def log_message(self, fmt, *args):
        log.debug("%s " + fmt, self.address_string(), *args)

    def conn(self):
        if not hasattr(self.local, "conn"):
            self.local.conn = db.connect()
        return self.local.conn

    def send_body(self, body, content_type, status=200, cache="no-store"):
        if "gzip" in (self.headers.get("Accept-Encoding") or "") and len(body) > 1024:
            body = gzip.compress(body, compresslevel=5)
            encoded = True
        else:
            encoded = False
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        if encoded:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, data, status=200):
        self.send_body(json.dumps(data, separators=(",", ":")).encode(), "application/json", status)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/":
            return self.static("index.html")
        if url.path.startswith("/static/"):
            return self.static(url.path.removeprefix("/static/"))
        if url.path == "/api/dashboard":
            params = {k: v[0] for k, v in parse_qs(url.query).items()}
            return self.dashboard(params)
        if url.path == "/api/health":
            return self.send_json({"collector": self.collector.snapshot() if self.collector else {},
                                   "health": api.health(self.conn())})
        self.send_json({"error": "not found"}, 404)

    def static(self, rel):
        path = (config.WEB_DIR / rel).resolve()
        if config.WEB_DIR.resolve() not in path.parents or not path.is_file():
            return self.send_json({"error": "not found"}, 404)
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        self.send_body(path.read_bytes(), ctype, cache="no-cache")

    def dashboard(self, params):
        key = (params.get("range", "7d"), params.get("account") or "", params.get("project") or "")
        unit = params.get("unit") or ""
        version = self.collector.version if self.collector else 0
        with self.cache_lock:
            hit = self.cache.get(key + (unit,))
            if hit and hit[0] == version and time.time() - hit[1] < 10:
                return self.send_body(hit[2], "application/json")
        data = api.dashboard(self.conn(), *key, status=self.collector.snapshot() if self.collector else {}, unit=unit or None)
        body = json.dumps(data, separators=(",", ":")).encode()
        with self.cache_lock:
            self.cache[key + (unit,)] = (version, time.time(), body)
            if len(self.cache) > 50:
                self.cache.pop(next(iter(self.cache)))
        self.send_body(body, "application/json")


def serve(host=None, port=None, github_enabled=True):
    collector = Collector(github_enabled=github_enabled)
    collector.start()
    Handler.collector = collector
    httpd = ThreadingHTTPServer((host or config.HOST, port or config.PORT), Handler)
    httpd.daemon_threads = True
    log.info("serving on http://%s:%s (data in %s)", *httpd.server_address[:2], config.DB_PATH)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
