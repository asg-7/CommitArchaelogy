"""Background indexing worker with NFR-02 stage transitions, bounded backoff, and crash recovery."""

from __future__ import annotations

import json
import logging
import shutil
import tempfile
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import psycopg

from commit_archaeology.config import DEFAULT_PARSER_VERSION, STAGE_TIMEOUT_SEC
from commit_archaeology.db import connect_db, ensure_schema
from commit_archaeology.git_ingest import clone_repository
from commit_archaeology.graph_builder import det_uuid
from commit_archaeology.indexer import IndexReport, index_local_repository
from commit_archaeology.ingest import ingest_github_metadata

CloneFn = Callable[[str, Path, Path, int], None]


def enqueue_index_job(
    *,
    db_url: str,
    canonical_name: str,
    owner: str,
    repo_name: str,
    https_url: str,
    default_branch: str,
    commit_sha: str,
    is_demo: bool = False,
) -> dict[str, Any]:
    """Idempotently enqueue an indexing job for `(canonical_name, commit_sha)`."""
    repo_id = det_uuid("repo", canonical_name)
    snapshot_id = det_uuid("snapshot", canonical_name, commit_sha)

    with connect_db(db_url) as conn:
        ensure_schema(conn)
        with conn.transaction():
            conn.execute(
                """
                INSERT INTO repositories (id, canonical_name, owner, name, url, default_branch, latest_sha, is_demo)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (canonical_name) DO UPDATE SET
                    default_branch = EXCLUDED.default_branch,
                    latest_sha = EXCLUDED.latest_sha,
                    updated_at = NOW(),
                    last_accessed_at = NOW()
                """,
                (repo_id, canonical_name, owner, repo_name, https_url, default_branch, commit_sha, is_demo),
            )

            existing_snap = conn.execute(
                "SELECT * FROM repository_snapshots WHERE repository_id = %s AND commit_sha = %s",
                (repo_id, commit_sha),
            ).fetchone()

            if existing_snap is not None:
                status = str(existing_snap["status"])
                if status in ("ready", "partial"):
                    job_row = conn.execute(
                        "SELECT id FROM index_jobs WHERE snapshot_id = %s ORDER BY created_at DESC LIMIT 1",
                        (existing_snap["id"],),
                    ).fetchone()
                    return {
                        "repository_id": str(repo_id),
                        "snapshot_id": str(existing_snap["id"]),
                        "job_id": str(job_row["id"]) if job_row else str(uuid.uuid4()),
                        "canonical_name": canonical_name,
                        "commit_sha": commit_sha,
                        "branch": existing_snap["branch"],
                        "status": status,
                        "reused": True,
                        "in_progress": False,
                    }

                if status in ("queued", "fetching", "parsing", "graphing", "embedding"):
                    job_row = conn.execute(
                        "SELECT id FROM index_jobs WHERE snapshot_id = %s ORDER BY created_at DESC LIMIT 1",
                        (existing_snap["id"],),
                    ).fetchone()
                    return {
                        "repository_id": str(repo_id),
                        "snapshot_id": str(existing_snap["id"]),
                        "job_id": str(job_row["id"]) if job_row else str(uuid.uuid4()),
                        "canonical_name": canonical_name,
                        "commit_sha": commit_sha,
                        "branch": existing_snap["branch"],
                        "status": status,
                        "reused": True,
                        "in_progress": True,
                    }

                # Previous job failed -> clean up failed snapshot before re-queuing
                conn.execute("DELETE FROM repository_snapshots WHERE id = %s", (existing_snap["id"],))

            conn.execute(
                """
                INSERT INTO repository_snapshots (
                    id, repository_id, commit_sha, branch, status, parser_version
                )
                VALUES (%s, %s, %s, %s, 'queued', %s)
                """,
                (snapshot_id, repo_id, commit_sha, default_branch, DEFAULT_PARSER_VERSION),
            )

            job_id = uuid.uuid4()
            conn.execute(
                """
                INSERT INTO index_jobs (
                    id, repository_id, snapshot_id, commit_sha, status, current_stage
                )
                VALUES (%s, %s, %s, %s, 'queued', 'queued')
                """,
                (job_id, repo_id, snapshot_id, commit_sha),
            )

            return {
                "repository_id": str(repo_id),
                "snapshot_id": str(snapshot_id),
                "job_id": str(job_id),
                "canonical_name": canonical_name,
                "commit_sha": commit_sha,
                "branch": default_branch,
                "status": "queued",
                "reused": False,
                "in_progress": False,
            }


def _update_stage(
    db_url: str,
    job_id: uuid.UUID,
    snapshot_id: uuid.UUID,
    stage: str,
    counters: dict[str, Any],
    timings: dict[str, int],
) -> None:
    with connect_db(db_url) as conn:
        with conn.transaction():
            conn.execute(
                """
                UPDATE index_jobs
                SET status = %s,
                    current_stage = %s,
                    started_at = COALESCE(started_at, NOW()),
                    counters_json = %s::jsonb,
                    stage_timings_json = %s::jsonb
                WHERE id = %s
                """,
                (stage, stage, json.dumps(counters), json.dumps(timings), job_id),
            )
            conn.execute(
                """
                UPDATE repository_snapshots
                SET status = %s,
                    stage_timings_json = %s::jsonb
                WHERE id = %s AND status NOT IN ('ready', 'partial')
                """,
                (stage, json.dumps(timings), snapshot_id),
            )


def run_index_job(
    *,
    job_id: uuid.UUID,
    snapshot_id: uuid.UUID,
    repository_id: uuid.UUID,
    canonical_name: str,
    clone_url: str,
    https_url: str,
    db_url: str,
    clone_fn: CloneFn = clone_repository,
    max_attempts: int = 2,
    backoff_base_sec: float = 0.5,
) -> IndexReport | None:
    """Execute an indexing job with stage tracking, bounded backoff, and clean failure state."""
    current_stage = "fetching"
    for attempt in range(1, max_attempts + 1):
        scratch_root = Path(tempfile.mkdtemp(prefix="ca_worker_"))
        empty_dir = scratch_root / "empty"
        empty_dir.mkdir(parents=True, exist_ok=True)
        dest_dir = scratch_root / "repo"
        try:
            with connect_db(db_url) as conn:
                conn.execute(
                    "UPDATE index_jobs SET attempts = %s, started_at = COALESCE(started_at, NOW()) WHERE id = %s",
                    (attempt, job_id),
                )
                conn.commit()

            current_stage = "fetching"
            t_clone0 = time.perf_counter()
            _update_stage(db_url, job_id, snapshot_id, "fetching", {}, {})
            clone_fn(clone_url, dest_dir, empty_dir, STAGE_TIMEOUT_SEC)
            clone_ms = int((time.perf_counter() - t_clone0) * 1000)

            # Best-effort GitHub PR/issue/release ingestion for github.com repos
            if canonical_name.startswith("github.com/"):
                parts = canonical_name.split("/")
                if len(parts) == 3:
                    _, gh_owner, gh_repo = parts
                    try:
                        with connect_db(db_url) as gh_conn:
                            ingest_github_metadata(gh_conn, str(repository_id), gh_owner, gh_repo)
                    except Exception:
                        pass

            def on_stage(
                stage: str,
                counters: dict[str, Any],
                timings: dict[str, int],
                added_clone_ms: int = clone_ms,
            ) -> None:
                nonlocal current_stage
                current_stage = stage
                merged = dict(timings)
                if "fetching_ms" in merged:
                    merged["fetching_ms"] += added_clone_ms
                else:
                    merged["fetching_ms"] = added_clone_ms
                _update_stage(db_url, job_id, snapshot_id, stage, counters, merged)

            report = index_local_repository(
                repo_path=dest_dir,
                db_url=db_url,
                canonical_name=canonical_name,
                repo_url=https_url,
                stage_callback=on_stage,
            )

            # Historical evidence is optional and never blocks the source graph on failure.
            from commit_archaeology.verdicts.dependency_upgrade.manifest_index import index_manifest_versions
            try:
                index_manifest_versions(db_url, report.snapshot_id, dest_dir, empty_dir)
            except (OSError, RuntimeError, psycopg.Error):
                logging.getLogger(__name__).warning("Historical manifest capture failed")

            with connect_db(db_url) as conn:
                with conn.transaction():
                    conn.execute(
                        """
                        UPDATE index_jobs
                        SET status = %s,
                            current_stage = %s,
                            stage_timings_json = %s::jsonb,
                            counters_json = %s::jsonb,
                            finished_at = NOW()
                        WHERE id = %s
                        """,
                        (
                            report.status,
                            report.status,
                            json.dumps(report.stage_timings_ms),
                            json.dumps(
                                {
                                    "files_total": report.files_total,
                                    "files_parsed": report.files_parsed,
                                    "files_partial": report.files_partial,
                                    "files_excluded": report.files_excluded,
                                    "symbols_count": report.symbols_count,
                                    "edges_count": report.edges_count,
                                    "commits_count": report.commits_count,
                                }
                            ),
                            job_id,
                        ),
                    )
                    conn.execute(
                        """
                        INSERT INTO usage_events (id, repository_id, snapshot_id, event_type, metadata_json)
                        VALUES (%s, %s, %s, 'index_completed', %s::jsonb)
                        """,
                        (
                            uuid.uuid4(),
                            repository_id,
                            report.snapshot_id,
                            json.dumps({"status": report.status}),
                        ),
                    )
            return report
        except Exception as exc:
            err_msg = f"Indexing failed ({type(exc).__name__})."
            if attempt < max_attempts:
                delay = min(4.0, backoff_base_sec * (2 ** (attempt - 1)))
                time.sleep(delay)
                continue

            with connect_db(db_url) as conn:
                with conn.transaction():
                    conn.execute(
                        """
                        UPDATE index_jobs
                        SET status = 'failed',
                            error_code = 'index_failed',
                            error_stage = %s,
                            error_message = %s,
                            finished_at = NOW()
                        WHERE id = %s
                        """,
                        (current_stage, err_msg, job_id),
                    )
                    conn.execute(
                        """
                        UPDATE repository_snapshots
                        SET status = 'failed',
                            error_code = 'index_failed',
                            error_stage = %s,
                            error_message = %s,
                            completed_at = NOW()
                        WHERE id = %s AND status NOT IN ('ready', 'partial')
                        """,
                        (current_stage, err_msg, snapshot_id),
                    )
                    conn.execute(
                        """
                        INSERT INTO usage_events (id, repository_id, snapshot_id, event_type, metadata_json)
                        VALUES (%s, %s, %s, 'index_failed', %s::jsonb)
                        """,
                        (
                            uuid.uuid4(),
                            repository_id,
                            snapshot_id,
                            json.dumps({"stage": current_stage}),
                        ),
                    )
            return None
        finally:
            shutil.rmtree(scratch_root, ignore_errors=True)
    return None


def launch_job_async(**kwargs: Any) -> threading.Thread:
    """Run `run_index_job` in a daemon worker thread."""
    t = threading.Thread(target=run_index_job, kwargs=kwargs, daemon=True)
    t.start()
    return t


def recover_stalled_jobs(db_url: str) -> int:
    """Mark any in-flight jobs interrupted by worker crash as failed (never ready)."""
    with connect_db(db_url) as conn:
        ensure_schema(conn)
        with conn.transaction():
            res = conn.execute(
                """
                UPDATE index_jobs
                SET status = 'failed',
                    error_code = 'index_failed',
                    error_stage = current_stage,
                    error_message = 'Worker process stopped before completing indexing.',
                    finished_at = NOW()
                WHERE status IN ('queued', 'fetching', 'parsing', 'graphing', 'embedding')
                RETURNING snapshot_id, current_stage
                """
            ).fetchall()
            for row in res:
                conn.execute(
                    """
                    UPDATE repository_snapshots
                    SET status = 'failed',
                        error_code = 'index_failed',
                        error_stage = %s,
                        error_message = 'Worker process stopped before completing indexing.',
                        completed_at = NOW()
                    WHERE id = %s AND status NOT IN ('ready', 'partial')
                    """,
                    (row["current_stage"], row["snapshot_id"]),
                )
            return len(res)
