"""Paths, settings and the price table.

Settings come from ~/.config/claude-dashboard/config.json when it exists, then
from the environment. Every value has a default, so the file is optional.
"""
import hashlib
import json
import os
import re
from pathlib import Path

HOME = Path.home()
XDG_DATA = Path(os.environ.get("XDG_DATA_HOME") or HOME / ".local" / "share")
XDG_CONFIG = Path(os.environ.get("XDG_CONFIG_HOME") or HOME / ".config")
ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"


def _settings():
    path = XDG_CONFIG / "claude-dashboard" / "config.json"
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


_file = _settings()


def setting(name, default):
    env = os.environ.get("CLAUDE_DASHBOARD_" + name.upper())
    if env is not None:
        return type(default)(env) if default is not None else env
    return _file.get(name, default)


DATA_DIR = Path(setting("data_dir", str(XDG_DATA / "claude-dashboard")))
DB_PATH = DATA_DIR / "dashboard.db"
HOST = setting("host", "127.0.0.1")
PORT = int(setting("port", 7878))
# A GitHub organization to chart org-wide Claude Code adoption for. Empty: skip it.
GITHUB_ORG = setting("github_org", "")
# How far back the first GitHub sync reaches, in months.
GITHUB_BACKFILL_MONTHS = int(setting("github_backfill_months", 24))


def account_dirs():
    """Every Claude Code login on this machine: (number, config dir, .claude.json).

    Account 1 is the home login in ~/.claude; accounts 2, 3, ... live in
    ~/.claude-2, ~/.claude-3, ... as set up by claude-account-failover.
    """
    found = [(1, HOME / ".claude", HOME / ".claude.json")]
    for d in sorted(HOME.glob(".claude-[0-9]*")):
        n = d.name.removeprefix(".claude-")
        if n.isdigit() and int(n) >= 2 and (d / ".claude.json").exists():
            found.append((int(n), d, d / ".claude.json"))
    return sorted(found)


def _unique(paths):
    seen, out = set(), []
    for p in paths:
        try:
            real = p.resolve(strict=True)
        except OSError:
            continue
        if real not in seen:
            seen.add(real)
            out.append(real)
    return out


def projects_dirs():
    """Transcript folders. Secondary accounts usually link to the home one."""
    return _unique([d / "projects" for _, d, _ in account_dirs()])


def history_files():
    return _unique([d / "history.jsonl" for _, d, _ in account_dirs()])


def user_temp_dir():
    """Where the status line and claude-usage keep their quota cache."""
    tmp = os.environ.get("TMPDIR")
    if tmp:
        return Path(tmp)
    try:
        import subprocess
        out = subprocess.run(["getconf", "DARWIN_USER_TEMP_DIR"], capture_output=True, text=True, timeout=5)
        if out.returncode == 0 and out.stdout.strip():
            return Path(out.stdout.strip())
    except OSError:
        pass
    return Path("/tmp")


# API list prices in dollars per million tokens: input, output, cache read.
# A 5-minute cache write costs 1.25x input and a 1-hour one 2x input. Fast mode
# doubles every rate. Source: the claude-api skill's model table (cached
# 2026-11-03). That table has no cache-read price for Fable 5.1; $0.25 is fitted
# from Claude Code's own per-session cost records (cost-state), where it brings
# the median ratio to 0.99. Values marked "assumed" use the usual 0.1x-input
# cache read. On a subscription these are what the same tokens would cost on
# the API, not what was billed.
PRICES = {
    "claude-fable-5-2": (8.00, 40.00, 0.20),
    "claude-mythos-5-2": (8.00, 40.00, 0.20),
    "claude-fable-5-1": (10.00, 50.00, 0.25),
    "claude-fable-5": (10.00, 50.00, 0.25),  # cache read assumed equal to 5.1
    "claude-opus-5-5": (4.00, 20.00, 0.20),
    "claude-opus-5": (5.00, 25.00, 0.50),
    "claude-opus-4-8": (5.00, 25.00, 0.50),
    "claude-opus-4-7": (5.00, 25.00, 0.50),
    "claude-opus-4-6": (5.00, 25.00, 0.50),
    "claude-sonnet-5-5": (2.00, 10.00, 0.10),
    "claude-sonnet-5": (2.00, 10.00, 0.20),  # cache read assumed
    "claude-sonnet-4-6": (3.00, 15.00, 0.30),
    "claude-haiku-5-5": (0.10, 0.50, 0.01),  # cache read assumed
    "claude-haiku-4-5": (1.00, 5.00, 0.10),
}


# Bump when cost() changes how it turns tokens into dollars.
COST_FORMULA = 1


def prices_version():
    """Changes when the price table or the formula does, so the stored costs are recomputed (db.reprice)."""
    return hashlib.sha256(repr((sorted(PRICES.items()), COST_FORMULA)).encode()).hexdigest()[:12]


def model_key(model):
    """claude-opus-5-5[1m] and claude-haiku-4-5-20251001 price as their base model."""
    m = (model or "").split("[")[0]
    if m in PRICES:
        return m
    for key in sorted(PRICES, key=len, reverse=True):
        if m.startswith(key):
            return key
    return None


DATED = re.compile(r"-\d{8}$")


def assumed_price(model):
    """The table entry a model borrows its price from when the table does not list it, else None.

    claude-opus-5-6 is priced as claude-opus-5 until the table has it. A dated id (claude-haiku-4-5-20251001)
    is its base model and borrows nothing.
    """
    m = (model or "").split("[")[0]
    key = model_key(model)
    return key if key is not None and key not in (m, DATED.sub("", m)) else None


def cost(model, inp, out, cache_read, cache_5m, cache_1h, fast=False):
    """Dollars at list price. A model the table lacks costs 0 here, and one it only matches by prefix gets
    that entry's price; api.unpriced() reports both."""
    key = model_key(model)
    if key is None:
        return 0.0
    p_in, p_out, p_read = PRICES[key]
    # Haiku 5.5 charges 5x for prompts over 100K tokens.
    if key == "claude-haiku-5-5" and inp + cache_read + cache_5m + cache_1h > 100_000:
        p_in, p_out, p_read = p_in * 5, p_out * 5, p_read * 5
    total = (inp * p_in + out * p_out + cache_read * p_read
             + cache_5m * p_in * 1.25 + cache_1h * p_in * 2.0) / 1_000_000
    return total * (2 if fast else 1)
