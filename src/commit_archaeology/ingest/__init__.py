"""GitHub PR, issue, and release ingestion package and DB helper functions."""

from __future__ import annotations

from typing import Any

import httpx
import psycopg

from commit_archaeology.ingest.github_issues import ingest_issues
from commit_archaeology.ingest.github_pull_requests import ingest_pull_requests
from commit_archaeology.ingest.github_releases import ingest_releases


def get_ingest_state(conn: psycopg.Connection[Any], repo_id: str) -> dict[str, Any] | None:
    """Return the ingest_state row for a repository, or None."""
    row = conn.execute(
        "SELECT repo_id, pr_cursor, issue_cursor, release_cursor, updated_at FROM ingest_state WHERE repo_id = %s",
        (repo_id,),
    ).fetchone()
    return dict(row) if row is not None else None


def update_ingest_cursor(
    conn: psycopg.Connection[Any],
    repo_id: str,
    *,
    pr_cursor: str | None = None,
    issue_cursor: str | None = None,
    release_cursor: str | None = None,
) -> None:
    """Upsert one or more cursor fields in ingest_state."""
    with conn.transaction():
        conn.execute(
            """
            INSERT INTO ingest_state (repo_id, pr_cursor, issue_cursor, release_cursor, updated_at)
            VALUES (%s, %s, %s, %s, NOW())
            ON CONFLICT (repo_id) DO UPDATE SET
                pr_cursor = COALESCE(EXCLUDED.pr_cursor, ingest_state.pr_cursor),
                issue_cursor = COALESCE(EXCLUDED.issue_cursor, ingest_state.issue_cursor),
                release_cursor = COALESCE(EXCLUDED.release_cursor, ingest_state.release_cursor),
                updated_at = NOW()
            """,
            (repo_id, pr_cursor, issue_cursor, release_cursor),
        )


def ingest_github_metadata(
    conn: psycopg.Connection[Any],
    repo_id: str,
    owner: str,
    repo: str,
    github_token: str | None = None,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Run PR, issue, and release ingestion for a repository and aggregate results."""
    pr_res = ingest_pull_requests(
        conn, repo_id, owner, repo, github_token=github_token, client=client
    )
    issue_res = ingest_issues(
        conn, repo_id, owner, repo, github_token=github_token, client=client
    )
    release_res = ingest_releases(
        conn, repo_id, owner, repo, github_token=github_token, client=client
    )
    caveats = [
        *pr_res.get("caveats", []),
        *issue_res.get("caveats", []),
        *release_res.get("caveats", []),
    ]
    return {
        "pull_requests": pr_res,
        "issues": issue_res,
        "releases": release_res,
        "caveats": caveats,
    }


__all__ = [
    "get_ingest_state",
    "ingest_github_metadata",
    "ingest_issues",
    "ingest_pull_requests",
    "ingest_releases",
    "update_ingest_cursor",
]
