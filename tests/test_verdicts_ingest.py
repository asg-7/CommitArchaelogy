"""Tests for GitHub PR, issue, and release ingestion with ETags, cursors, and rate limits."""

from __future__ import annotations

import uuid
from typing import Any
from unittest.mock import MagicMock

import httpx

from commit_archaeology.ingest import (
    get_ingest_state,
    ingest_github_metadata,
    ingest_issues,
    ingest_pull_requests,
    ingest_releases,
    update_ingest_cursor,
)


def _make_mock_conn(initial_cursor: dict[str, Any] | None = None) -> MagicMock:
    conn = MagicMock()
    cursor_result = MagicMock()
    cursor_result.fetchone.return_value = initial_cursor
    conn.execute.return_value = cursor_result
    conn.transaction.return_value.__enter__ = MagicMock(return_value=None)
    conn.transaction.return_value.__exit__ = MagicMock(return_value=False)
    return conn


def _make_mock_client(responses: list[httpx.Response]) -> httpx.Client:
    transport = httpx.MockTransport(lambda req: responses.pop(0))
    return httpx.Client(transport=transport)


def test_ingest_pull_requests_success_and_etag_cursor() -> None:
    repo_id = str(uuid.uuid4())
    conn = _make_mock_conn(None)
    payload = [
        {
            "number": 42,
            "title": "Add auth middleware",
            "body": "Implements JWT check",
            "state": "closed",
            "merged": True,
            "merged_at": "2026-10-01T12:00:00Z",
            "closed_at": "2026-10-01T12:00:00Z",
            "user": {"login": "alice"},
            "author_association": "MEMBER",
            "created_at": "2026-09-30T10:00:00Z",
        }
    ]
    client = _make_mock_client(
        [httpx.Response(200, json=payload, headers={"etag": 'W/"abc123"'})]
    )
    res = ingest_pull_requests(conn, repo_id, "owner", "repo", client=client)
    assert res["status"] == "success"
    assert res["ingested"] == 1
    assert res["caveats"] == []


def test_ingest_pull_requests_304_not_modified() -> None:
    repo_id = str(uuid.uuid4())
    conn = _make_mock_conn({"pr_cursor": 'W/"abc123"'})
    captured_headers: dict[str, str] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        captured_headers.update(dict(req.headers))
        return httpx.Response(304)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    res = ingest_pull_requests(conn, repo_id, "owner", "repo", client=client)
    assert res["status"] == "not_modified"
    assert res["ingested"] == 0
    assert captured_headers.get("if-none-match") == 'W/"abc123"'


def test_ingest_issues_filters_out_pull_requests() -> None:
    repo_id = str(uuid.uuid4())
    conn = _make_mock_conn(None)
    payload = [
        {
            "number": 1,
            "title": "Real bug",
            "body": "Something broke",
            "state": "open",
            "user": {"login": "bob"},
            "created_at": "2026-10-01T00:00:00Z",
            "closed_at": None,
        },
        {
            "number": 2,
            "title": "A PR appearing in issues",
            "pull_request": {"url": "https://api.github.com/repos/owner/repo/pulls/2"},
            "state": "open",
            "user": {"login": "carol"},
            "created_at": "2026-10-02T00:00:00Z",
        },
    ]
    client = _make_mock_client(
        [httpx.Response(200, json=payload, headers={"etag": 'W/"iss1"'})]
    )
    res = ingest_issues(conn, repo_id, "owner", "repo", client=client)
    assert res["status"] == "success"
    assert res["ingested"] == 1


def test_ingest_releases_success_and_304() -> None:
    repo_id = str(uuid.uuid4())
    conn = _make_mock_conn(None)
    payload = [
        {"tag_name": "v1.0.0", "published_at": "2026-09-01T00:00:00Z"},
        {"tag_name": "v1.1.0", "published_at": "2026-10-01T00:00:00Z"},
    ]
    client = _make_mock_client(
        [httpx.Response(200, json=payload, headers={"etag": '"rel-etag"'})]
    )
    res = ingest_releases(conn, repo_id, "owner", "repo", client=client)
    assert res["status"] == "success"
    assert res["ingested"] == 2

    conn_304 = _make_mock_conn({"release_cursor": '"rel-etag"'})
    client_304 = _make_mock_client([httpx.Response(304)])
    res_304 = ingest_releases(conn_304, repo_id, "owner", "repo", client=client_304)
    assert res_304["status"] == "not_modified"
    assert res_304["ingested"] == 0


def test_ingest_helpers_and_aggregate() -> None:
    repo_id = str(uuid.uuid4())
    conn = _make_mock_conn({"repo_id": repo_id, "pr_cursor": "p1", "issue_cursor": None, "release_cursor": None, "updated_at": None})
    state = get_ingest_state(conn, repo_id)
    assert state is not None
    assert state["pr_cursor"] == "p1"

    update_ingest_cursor(conn, repo_id, pr_cursor="p2", issue_cursor="i1", release_cursor="r1")
    assert conn.execute.called

    client = _make_mock_client(
        [
            httpx.Response(200, json=[]),
            httpx.Response(200, json=[]),
            httpx.Response(200, json=[]),
        ]
    )
    agg = ingest_github_metadata(conn, repo_id, "owner", "repo", client=client)
    assert agg["pull_requests"]["status"] == "success"
    assert agg["issues"]["status"] == "success"
    assert agg["releases"]["status"] == "success"
    assert agg["caveats"] == []
