"""SQLite storage for one local deployment. JSON fields are stored as text."""
from __future__ import annotations

import json
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS datasets (
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL, name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 0, description TEXT
);
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, filename TEXT NOT NULL, sha256 TEXT NOT NULL,
  metadata TEXT NOT NULL, eligibility TEXT NOT NULL DEFAULT 'unchecked', reason_codes TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '[]', image_path TEXT NOT NULL, created_at TEXT NOT NULL, seq INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_ds ON items(dataset_id, seq);
CREATE TABLE IF NOT EXISTS validations (
  id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, dataset_revision INTEGER NOT NULL, snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, dataset_revision INTEGER NOT NULL, validation_id TEXT NOT NULL,
  configuration TEXT NOT NULL, model_version TEXT NOT NULL, sample_item_id TEXT, counts TEXT NOT NULL,
  issue_counts TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plan_items (
  plan_id TEXT NOT NULL, item_id TEXT NOT NULL, seq INTEGER NOT NULL, action TEXT NOT NULL, reason TEXT,
  PRIMARY KEY (plan_id, item_id)
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL, plan_id TEXT NOT NULL, dataset_id TEXT NOT NULL, mode TEXT NOT NULL,
  status TEXT NOT NULL, model_version TEXT NOT NULL, replay INTEGER NOT NULL DEFAULT 0, retry_of TEXT,
  backend TEXT NOT NULL DEFAULT 'cpu', cancel_requested INTEGER NOT NULL DEFAULT 0, worker_id TEXT,
  heartbeat_at TEXT, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, error TEXT, client TEXT
);
CREATE INDEX IF NOT EXISTS jobs_ws ON jobs(workspace, created_at);
CREATE TABLE IF NOT EXISTS job_items (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, seq INTEGER NOT NULL, source_item_id TEXT NOT NULL, status TEXT NOT NULL,
  synthetic INTEGER NOT NULL DEFAULT 0, seed INTEGER, source TEXT NOT NULL, requested_target TEXT,
  reader_verdicts TEXT NOT NULL DEFAULT '[]', artefacts TEXT NOT NULL DEFAULT '[]', reason TEXT, metrics TEXT,
  replay INTEGER NOT NULL DEFAULT 0, started_at TEXT, finished_at TEXT, elapsed_s REAL
);
CREATE INDEX IF NOT EXISTS job_items_job ON job_items(job_id, seq);
CREATE TABLE IF NOT EXISTS exports (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL, status TEXT NOT NULL, options TEXT NOT NULL, byte_count INTEGER,
  sha256 TEXT, path TEXT, error TEXT, created_at TEXT NOT NULL, finished_at TEXT
);
CREATE TABLE IF NOT EXISTS idempotency (
  workspace TEXT NOT NULL, route TEXT NOT NULL, key TEXT NOT NULL, body_hash TEXT NOT NULL,
  status INTEGER NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace, route, key)
);
CREATE TABLE IF NOT EXISTS worker_status (
  worker_id TEXT PRIMARY KEY, heartbeat_at TEXT NOT NULL, backend TEXT, info TEXT
);
"""

JSON_FIELDS = {"metadata", "reason_codes", "notes", "snapshot", "configuration", "counts", "issue_counts",
               "source", "requested_target", "reader_verdicts", "artefacts", "metrics", "options", "response", "info"}


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(8)}"


def _row(r: sqlite3.Row | None) -> dict | None:
    if r is None:
        return None
    d = dict(r)
    for k in JSON_FIELDS & d.keys():
        if d[k] is not None:
            d[k] = json.loads(d[k])
    return d


def dumps(v) -> str:
    return json.dumps(v, separators=(",", ":"))


@contextmanager
def connect():
    con = sqlite3.connect(config.DB_PATH, timeout=30, isolation_level=None)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA busy_timeout=30000")
    try:
        yield con
    finally:
        con.close()


@contextmanager
def tx():
    """A write transaction (BEGIN IMMEDIATE) so claims and counters are atomic across processes."""
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        try:
            yield con
            con.execute("COMMIT")
        except BaseException:
            con.execute("ROLLBACK")
            raise


def one(con, sql: str, *args) -> dict | None:
    return _row(con.execute(sql, args).fetchone())


def all_(con, sql: str, *args) -> list[dict]:
    return [_row(r) for r in con.execute(sql, args).fetchall()]


def init() -> None:
    with connect() as con:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)
