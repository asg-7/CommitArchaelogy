"""GitHub Pull Request ingestion with If-None-Match ETag support, rate limit backoff, and cursor state."""

from __future__ import annotations

import logging
import time
from typing import Any

import httpx
import psycopg

from commit_archaeology.git_ingest import resolve_and_verify_github_dns

logger = logging.getLogger("commit_archaeology.ingest.github_pull_requests")

def ingest_pull_requests(
    conn: psycopg.Connection[Any],
    repo_id: str,
    owner: str,
    repo: str,
    github_token: str | None = None,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Ingest GitHub pull requests (and files/commits) incrementally using ETags and cursors."""
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CommitArchaeology/0.1",
    }
    if github_token:
        headers["Authorization"] = f"Bearer {github_token}"

    # Get stored cursor / ETag from ingest_state
    state_row = conn.execute(
        "SELECT pr_cursor FROM ingest_state WHERE repo_id = %s",
        (repo_id,),
    ).fetchone()
    
    stored_etag = state_row.get("pr_cursor") if state_row else None
    first_etag: str | None = None

    caveats: list[str] = []
    prs_ingested = 0
    page = 1
    per_page = 100

    own_client = client is None
    if own_client:
        resolve_and_verify_github_dns("api.github.com")
    http = client or httpx.Client(timeout=10.0, follow_redirects=False, trust_env=False)
    try:
        while True:
            req_headers = dict(headers)
            if page == 1 and stored_etag and (stored_etag.startswith("W/") or stored_etag.startswith('"')):
                req_headers["If-None-Match"] = stored_etag

            url = f"https://api.github.com/repos/{owner}/{repo}/pulls?state=all&sort=updated&direction=desc&page={page}&per_page={per_page}"
            
            # Rate limit backoff loop
            resp = None
            backoff = 0.5
            for attempt in range(4):
                try:
                    resp = http.get(url, headers=req_headers, follow_redirects=False)
                    if resp.status_code == 304:
                        # Not modified via ETag
                        return {"status": "not_modified", "ingested": 0, "caveats": caveats}
                    if 300 <= resp.status_code < 400:
                        caveats.append(f"GitHub API redirect rejected (status {resp.status_code}).")
                        return {"status": "error", "ingested": prs_ingested, "caveats": caveats}
                    if resp.status_code in (403, 429):
                        raw_retry = resp.headers.get("retry-after", "5")
                        retry_after = int(raw_retry) if raw_retry.isdigit() else 5
                        if retry_after > 10:
                            caveats.append(f"GitHub rate limit reached; retry_after {retry_after}s capped to 10s.")
                            retry_after = 10
                        time.sleep(min(retry_after, 10))
                        backoff *= 2
                        continue
                    break
                except Exception as exc:
                    if attempt == 3:
                        caveats.append(f"Network error fetching PRs: {exc}")
                        break
                    time.sleep(backoff)
                    backoff *= 2

            if resp is None or resp.status_code != 200:
                if resp is not None and resp.status_code == 404:
                    caveats.append("Pull requests endpoint returned 404 (repository private or not found).")
                break

            if page == 1 and resp.headers.get("etag"):
                first_etag = resp.headers["etag"]

            data = resp.json()
            if not isinstance(data, list) or not data:
                break

            for pr in data:
                pr_num = pr.get("number")
                title = pr.get("title", "")
                body = pr.get("body")
                state = pr.get("state", "closed")
                merged = pr.get("merged", False) or (pr.get("merged_at") is not None)
                merged_at = pr.get("merged_at")
                closed_at = pr.get("closed_at")
                user_obj = pr.get("user") or {}
                author_login = user_obj.get("login", "unknown")
                author_association = pr.get("author_association")
                created_at = pr.get("created_at")

                with conn.transaction():
                    conn.execute(
                        """
                        INSERT INTO pull_request (
                            repo_id, number, title, body, state, merged, merged_at, closed_at,
                            author_login, author_association, created_at
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (repo_id, number) DO UPDATE SET
                            title = EXCLUDED.title,
                            body = EXCLUDED.body,
                            state = EXCLUDED.state,
                            merged = EXCLUDED.merged,
                            merged_at = EXCLUDED.merged_at,
                            closed_at = EXCLUDED.closed_at,
                            author_association = EXCLUDED.author_association
                        """,
                        (
                            repo_id, pr_num, title, body, state, merged, merged_at, closed_at,
                            author_login, author_association, created_at
                        ),
                    )
                prs_ingested += 1

            if len(data) < per_page:
                break
            page += 1
            if page > 10:  # safety cap for massive repos in MVP
                break

        # Update ingest_state cursor
        cursor_value = first_etag or f"page:{page}"
        with conn.transaction():
            conn.execute(
                """
                INSERT INTO ingest_state (repo_id, pr_cursor, updated_at)
                VALUES (%s, %s, NOW())
                ON CONFLICT (repo_id) DO UPDATE SET
                    pr_cursor = EXCLUDED.pr_cursor,
                    updated_at = NOW()
                """,
                (repo_id, cursor_value),
            )

        return {"status": "success", "ingested": prs_ingested, "caveats": caveats}
    finally:
        if own_client:
            http.close()
