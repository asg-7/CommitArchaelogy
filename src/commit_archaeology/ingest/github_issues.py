"""GitHub Issue ingestion with rate limiting."""

from __future__ import annotations

import time
from typing import Any

import httpx
import psycopg

from commit_archaeology.git_ingest import resolve_and_verify_github_dns


def ingest_issues(
    conn: psycopg.Connection[Any],
    repo_id: str,
    owner: str,
    repo: str,
    github_token: str | None = None,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CommitArchaeology/0.1",
    }
    if github_token:
        headers["Authorization"] = f"Bearer {github_token}"

    issues_ingested = 0
    page = 1
    per_page = 100
    caveats: list[str] = []

    state_row = conn.execute(
        "SELECT issue_cursor FROM ingest_state WHERE repo_id = %s",
        (repo_id,),
    ).fetchone()
    stored_etag = state_row.get("issue_cursor") if state_row else None
    first_etag: str | None = None

    own_client = client is None
    if own_client:
        resolve_and_verify_github_dns("api.github.com")
    http = client or httpx.Client(timeout=10.0, follow_redirects=False, trust_env=False)

    try:
        while True:
            req_headers = dict(headers)
            if page == 1 and stored_etag and (stored_etag.startswith("W/") or stored_etag.startswith('"')):
                req_headers["If-None-Match"] = stored_etag

            url = (
                f"https://api.github.com/repos/{owner}/{repo}/issues"
                f"?state=all&sort=updated&direction=desc&page={page}&per_page={per_page}"
            )

            resp = None
            backoff = 0.5
            for attempt in range(4):
                try:
                    resp = http.get(url, headers=req_headers, follow_redirects=False)
                    if resp.status_code == 304:
                        return {"status": "not_modified", "ingested": 0, "caveats": caveats}
                    if 300 <= resp.status_code < 400:
                        caveats.append(f"GitHub API redirect rejected (status {resp.status_code}).")
                        return {"status": "error", "ingested": issues_ingested, "caveats": caveats}
                    if resp.status_code in (403, 429):
                        raw_retry = resp.headers.get("retry-after", "5")
                        retry_after = int(raw_retry) if raw_retry.isdigit() else 5
                        if retry_after > 10:
                            caveats.append(f"GitHub rate limit reached; retry_after {retry_after}s capped.")
                            retry_after = 10
                        time.sleep(min(retry_after, 10))
                        backoff *= 2
                        continue
                    break
                except Exception as exc:
                    if attempt == 3:
                        caveats.append(f"Network error fetching issues: {exc}")
                        break
                    time.sleep(backoff)
                    backoff *= 2

            if resp is None or resp.status_code != 200:
                break

            if page == 1 and resp.headers.get("etag"):
                first_etag = resp.headers["etag"]

            data = resp.json()
            if not isinstance(data, list) or not data:
                break

            for issue in data:
                # GitHub returns PRs in the issues endpoint too, need to ignore those
                if "pull_request" in issue:
                    continue

                num = issue.get("number")
                title = issue.get("title", "")
                body = issue.get("body")
                state = issue.get("state", "closed")
                author_login = (issue.get("user") or {}).get("login", "unknown")
                created_at = issue.get("created_at")
                closed_at = issue.get("closed_at")

                with conn.transaction():
                    conn.execute(
                        """
                        INSERT INTO issue (repo_id, number, title, body, state, author_login, created_at, closed_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (repo_id, number) DO UPDATE SET
                            title = EXCLUDED.title,
                            body = EXCLUDED.body,
                            state = EXCLUDED.state,
                            closed_at = EXCLUDED.closed_at
                        """,
                        (repo_id, num, title, body, state, author_login, created_at, closed_at),
                    )
                issues_ingested += 1

            if len(data) < per_page:
                break
            page += 1
            if page > 10:
                break

        cursor_value = first_etag or f"page:{page}"
        with conn.transaction():
            conn.execute(
                """
                INSERT INTO ingest_state (repo_id, issue_cursor, updated_at)
                VALUES (%s, %s, NOW())
                ON CONFLICT (repo_id) DO UPDATE SET
                    issue_cursor = EXCLUDED.issue_cursor,
                    updated_at = NOW()
                """,
                (repo_id, cursor_value),
            )

        return {"status": "success", "ingested": issues_ingested, "caveats": caveats}
    finally:
        if own_client:
            http.close()
