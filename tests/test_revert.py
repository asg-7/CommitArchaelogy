"""Tests for revert detection (VERDICTS.md §1.5 step 5)."""

from __future__ import annotations

import os
import subprocess
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from commit_archaeology.db import connect_db, ensure_schema
from commit_archaeology.verdicts.revert import (
    _line_range_overlap,
    _parse_file_ranges,
    detect_reverts,
)


@pytest.fixture(scope="module")
def pg_url(tmp_path_factory: pytest.TempPathFactory) -> str:
    env_url = os.environ.get("DATABASE_URL")
    if env_url:
        return env_url
    pg_dir = tmp_path_factory.mktemp("pgdata_revert")
    return f"pgserver://{pg_dir}"


def _seed_repo_and_snapshot(conn, canonical_name: str) -> tuple[uuid.UUID, uuid.UUID]:
    repo_id = uuid.uuid4()
    snap_id = uuid.uuid4()
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO repositories (id, canonical_name, owner, name, url, default_branch, latest_sha, is_demo)
            VALUES (%s, %s, %s, %s, %s, 'main', 'deadbeef', false)
            """,
            (repo_id, canonical_name, "test", canonical_name.split("/")[-1], f"https://github.com/{canonical_name}"),
        )
        cur.execute(
            """
            INSERT INTO repository_snapshots (id, repository_id, commit_sha, branch, status, parser_version)
            VALUES (%s, %s, 'deadbeef', 'main', 'ready', '1.0')
            """,
            (snap_id, repo_id),
        )
    conn.commit()
    return repo_id, snap_id


def _insert_commit(conn, snap_id: uuid.UUID, sha: str, message: str, authored_at: datetime) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO commits (
                id, snapshot_id, sha, parent_shas_json, author_name, author_email,
                authored_at, committer_name, committer_at, message
            ) VALUES (%s, %s, %s, '[]'::jsonb, 'dev', 'dev@example.com', %s, 'dev', %s, %s)
            """,
            (uuid.uuid4(), snap_id, sha, authored_at, authored_at, message),
        )
    conn.commit()


def test_parse_and_overlap_helpers() -> None:
    diff = """diff --git a/app.py b/app.py
--- a/app.py
+++ b/app.py
@@ -10,4 +10,2 @@
"""
    ranges = _parse_file_ranges(diff)
    assert "app.py" in ranges
    assert ranges["app.py"] == {10, 11, 12, 13}
    assert _line_range_overlap({10, 11, 12, 13}, {11, 12}) == 1.0
    assert _line_range_overlap({1, 2, 3, 4}, {10, 11}) == 0.0
    assert _line_range_overlap({1, 2, 3, 4}, {3, 4, 5, 6}) == 0.5


def test_detect_revert_from_commit_message(pg_url: str) -> None:
    with connect_db(pg_url) as conn:
        ensure_schema(conn)
        repo_id, snap_id = _seed_repo_and_snapshot(conn, "test/revert_msg")
        now = datetime.now(UTC)
        orig_sha = "1111111111111111111111111111111111111111"
        rev_sha = "2222222222222222222222222222222222222222"
        _insert_commit(conn, snap_id, orig_sha, "Add risky caching", now - timedelta(days=2))
        _insert_commit(
            conn,
            snap_id,
            rev_sha,
            f'Revert "Add risky caching"\n\nThis reverts commit {orig_sha[:10]}.',
            now,
        )

        links = detect_reverts(repo_id, conn)
        assert (rev_sha, orig_sha) in links

        rows = conn.execute(
            "SELECT revert_sha, reverted_sha FROM commit_revert WHERE repo_id = %s",
            (repo_id,),
        ).fetchall()
        assert {(r["revert_sha"], r["reverted_sha"]) for r in rows} == {(rev_sha, orig_sha)}


def test_detect_revert_from_git_grep_line_overlap(pg_url: str, tmp_path: Path) -> None:
    repo = tmp_path / "git_repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-b", "main"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "dev@example.com"], cwd=repo, check=True)
    subprocess.run(["git", "config", "user.name", "dev"], cwd=repo, check=True)

    f = repo / "app.py"
    f.write_text("line1\nline2\nline3\nline4\n", encoding="utf-8")
    subprocess.run(["git", "add", "app.py"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-m", "initial"], cwd=repo, check=True, capture_output=True)

    f.write_text("line1\nchanged2\nchanged3\nline4\n", encoding="utf-8")
    subprocess.run(["git", "add", "app.py"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-m", "feature change"], cwd=repo, check=True, capture_output=True)
    orig_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip().lower()

    f.write_text("line1\nline2\nline3\nline4\n", encoding="utf-8")
    subprocess.run(["git", "add", "app.py"], cwd=repo, check=True)
    subprocess.run(["git", "commit", "-m", "manual revert of feature"], cwd=repo, check=True, capture_output=True)
    rev_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip().lower()

    with connect_db(pg_url) as conn:
        ensure_schema(conn)
        repo_id, _ = _seed_repo_and_snapshot(conn, "test/revert_git")
        links = detect_reverts(repo_id, conn, repo_path=repo)
        assert (rev_sha, orig_sha) in links


def test_detect_revert_from_merged_pr_within_30_days(pg_url: str) -> None:
    with connect_db(pg_url) as conn:
        ensure_schema(conn)
        repo_id, _ = _seed_repo_and_snapshot(conn, "test/revert_pr")
        now = datetime.now(UTC)
        orig_sha = "aaaaaaa000000000000000000000000000000000"
        rev_sha = "bbbbbbb000000000000000000000000000000000"

        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO pull_request (repo_id, number, title, state, merged, merged_at, author_login, created_at)
                VALUES (%s, 1, 'Add cache layer', 'closed', TRUE, %s, 'alice', %s)
                RETURNING id
                """,
                (repo_id, now - timedelta(days=10), now - timedelta(days=12)),
            )
            pr1_id = cur.fetchone()["id"]
            cur.execute("INSERT INTO pr_commit (pr_id, commit_sha) VALUES (%s, %s)", (pr1_id, orig_sha))
            cur.execute(
                "INSERT INTO pr_file (pr_id, path, additions, deletions) VALUES (%s, 'src/cache.py', 20, 0)", (pr1_id,)
            )

            cur.execute(
                """
                INSERT INTO pull_request (repo_id, number, title, state, merged, merged_at, author_login, created_at)
                VALUES (%s, 2, 'Revert Add cache layer', 'closed', TRUE, %s, 'bob', %s)
                RETURNING id
                """,
                (repo_id, now, now - timedelta(days=1)),
            )
            pr2_id = cur.fetchone()["id"]
            cur.execute("INSERT INTO pr_commit (pr_id, commit_sha) VALUES (%s, %s)", (pr2_id, rev_sha))
            cur.execute(
                "INSERT INTO pr_file (pr_id, path, additions, deletions) VALUES (%s, 'src/cache.py', 0, 20)", (pr2_id,)
            )
        conn.commit()

        links = detect_reverts(repo_id, conn)
        assert (rev_sha, orig_sha) in links
