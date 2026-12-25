from __future__ import annotations

from typing import Any


def _is_psycopg_conn(conn: Any) -> bool:
    return hasattr(conn, "info") or type(conn).__module__.startswith("psycopg")


def _row_val(row: Any, key: str, idx: int) -> Any:
    if isinstance(row, dict):
        return row.get(key)
    return row[idx]


def get_manifest_commits(conn: Any, repo_id: Any, snapshot_id: Any = None) -> list[dict[str, Any]]:
    """Find commits that touched manifest files."""
    if _is_psycopg_conn(conn):
        if snapshot_id is not None:
            query = """
                SELECT c.sha, c.message, c.authored_at AS date, cf.path,
                       COALESCE(m.content_text, '') AS patch
                FROM commits c
                JOIN commit_files cf ON c.sha = cf.commit_sha AND c.snapshot_id = cf.snapshot_id
                LEFT JOIN snapshot_manifest_versions m
                  ON m.snapshot_id = c.snapshot_id AND m.commit_sha = c.sha AND m.path = cf.path
                WHERE c.snapshot_id = %s AND (
                    cf.path LIKE '%%package.json' OR
                    cf.path LIKE '%%pyproject.toml' OR
                    cf.path LIKE '%%requirements.txt' OR
                    cf.path LIKE '%%go.mod' OR
                    cf.path LIKE '%%Cargo.toml' OR
                    cf.path LIKE '%%pom.xml' OR
                    cf.path LIKE '%%build.gradle' OR
                    cf.path LIKE '%%lock' OR
                    cf.path LIKE '%%sum'
                )
                ORDER BY c.authored_at ASC
            """
            rows = conn.execute(query, (snapshot_id,)).fetchall()
        else:
            query = """
                SELECT md.commit_sha AS sha, COALESCE(c.message, '') AS message,
                       COALESCE(c.authored_at::text, '') AS date,
                       md.manifest_path AS path, '' AS patch,
                       md.dep_name, md.dep_version
                FROM manifest_dep md
                LEFT JOIN commits c ON c.sha = md.commit_sha
                ORDER BY c.authored_at ASC NULLS LAST
            """
            rows = conn.execute(query).fetchall()
        results: list[dict[str, Any]] = []
        for row in rows:
            dt = _row_val(row, "date", 2)
            date_str = dt.isoformat() if hasattr(dt, "isoformat") else str(dt or "")
            item: dict[str, Any] = {
                "sha": _row_val(row, "sha", 0),
                "message": _row_val(row, "message", 1),
                "date": date_str,
                "path": _row_val(row, "path", 3),
                "patch": _row_val(row, "patch", 4) or "",
            }
            if isinstance(row, dict) and "dep_name" in row:
                item["dep_name"] = row["dep_name"]
                item["dep_version"] = row["dep_version"]
            results.append(item)
        return results

    query = """
        SELECT c.sha, c.message, c.date, f.path, f.patch
        FROM commits c
        JOIN file_changes f ON c.sha = f.sha AND c.repo_id = f.repo_id
        WHERE c.repo_id = ? AND (
            f.path LIKE '%package.json' OR
            f.path LIKE '%pyproject.toml' OR
            f.path LIKE '%requirements.txt' OR
            f.path LIKE '%go.mod' OR
            f.path LIKE '%Cargo.toml' OR
            f.path LIKE '%pom.xml' OR
            f.path LIKE '%build.gradle' OR
            f.path LIKE '%lock' OR
            f.path LIKE '%sum'
        )
        ORDER BY c.date ASC
    """
    cursor = conn.cursor()
    cursor.execute(query, (repo_id,))
    rows = cursor.fetchall()
    return [
        {
            "sha": _row_val(row, "sha", 0),
            "message": _row_val(row, "message", 1),
            "date": _row_val(row, "date", 2),
            "path": _row_val(row, "path", 3),
            "patch": _row_val(row, "patch", 4),
        }
        for row in rows
    ]


def get_subsequent_commits(
    conn: Any, repo_id: Any, since_date: str, until_date: str, snapshot_id: Any = None
) -> list[dict[str, Any]]:
    if _is_psycopg_conn(conn):
        if snapshot_id is not None:
            query = """
                SELECT sha, message, authored_at AS date
                FROM commits
                WHERE snapshot_id = %s AND authored_at >= %s AND authored_at <= %s
                ORDER BY authored_at ASC
            """
            rows = conn.execute(query, (snapshot_id, since_date, until_date)).fetchall()
        else:
            query = """
                SELECT c.sha, c.message, c.authored_at AS date
                FROM commits c
                JOIN repository_snapshots rs ON rs.id = c.snapshot_id
                WHERE rs.repository_id = %s AND c.authored_at >= %s AND c.authored_at <= %s
                ORDER BY c.authored_at ASC
            """
            rows = conn.execute(query, (repo_id, since_date, until_date)).fetchall()
        return [
            {
                "sha": _row_val(r, "sha", 0),
                "message": _row_val(r, "message", 1),
                "date": r["date"].isoformat()
                if isinstance(r, dict) and hasattr(r.get("date"), "isoformat")
                else str(_row_val(r, "date", 2)),
            }
            for r in rows
        ]

    query = """
        SELECT sha, message, date
        FROM commits
        WHERE repo_id = ? AND date >= ? AND date <= ?
        ORDER BY date ASC
    """
    cursor = conn.cursor()
    cursor.execute(query, (repo_id, since_date, until_date))
    rows = cursor.fetchall()
    return [
        {"sha": _row_val(r, "sha", 0), "message": _row_val(r, "message", 1), "date": _row_val(r, "date", 2)}
        for r in rows
    ]


def get_reverts_for_repo(conn: Any, repo_id: Any) -> list[tuple[str, str]]:
    if _is_psycopg_conn(conn):
        query = "SELECT revert_sha, reverted_sha FROM commit_revert WHERE repo_id = %s"
        rows = conn.execute(query, (repo_id,)).fetchall()
        return [(_row_val(r, "revert_sha", 0), _row_val(r, "reverted_sha", 1)) for r in rows]

    query = "SELECT revert_sha, reverted_sha FROM commit_revert WHERE repo_id = ?"
    cursor = conn.cursor()
    try:
        cursor.execute(query, (repo_id,))
        rows = cursor.fetchall()
        return [(_row_val(r, "revert_sha", 0), _row_val(r, "reverted_sha", 1)) for r in rows]
    except Exception:
        return []
