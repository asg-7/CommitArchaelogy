"""PostgreSQL connection, schema migration, and pgserver lifecycle helper."""

from __future__ import annotations

import atexit
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
SCHEMA_PATH = ROOT_DIR / "SCHEMA.sql"

_ACTIVE_PGSERVERS: dict[str, Any] = {}


def resolve_db_uri(db_url: str) -> str:
    """Resolve a PostgreSQL connection URI, starting embedded pgserver for `pgserver://` URLs."""
    if db_url.startswith("pgserver://"):
        import pgserver

        raw_path = db_url[len("pgserver://") :]
        data_dir = str((ROOT_DIR / raw_path).resolve()) if not Path(raw_path).is_absolute() else raw_path
        if data_dir not in _ACTIVE_PGSERVERS:
            srv = pgserver.get_server(data_dir)  # type: ignore[attr-defined]
            _ACTIVE_PGSERVERS[data_dir] = srv
            atexit.register(srv.cleanup)
        return str(_ACTIVE_PGSERVERS[data_dir].get_uri())
    return db_url


def connect_db(db_url: str) -> psycopg.Connection[dict[str, Any]]:
    uri = resolve_db_uri(db_url)
    return psycopg.connect(uri, row_factory=dict_row)


def ensure_schema(conn: psycopg.Connection[dict[str, Any]]) -> None:
    sql = SCHEMA_PATH.read_text(encoding="utf-8")
    with conn.cursor() as cur:
        cur.execute(sql)
    conn.commit()


def purge_stale_snapshots(db_url: str, retention_days: int = 30) -> int:
    """Delete non-demo repositories (and cascading snapshots) untouched past retention_days."""
    if retention_days < 0:
        raise ValueError("retention_days must be non-negative")
    with connect_db(db_url) as conn:
        ensure_schema(conn)
        with conn.transaction():
            rows = conn.execute(
                """
                DELETE FROM repositories
                WHERE is_demo = FALSE
                  AND last_accessed_at < NOW() - make_interval(days => %s)
                RETURNING id
                """,
                (retention_days,),
            ).fetchall()
            return len(rows)
