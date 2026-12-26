"""Deterministic local repository indexer (Stage 1 core)."""

from __future__ import annotations

import json
import posixpath
import tempfile
import time
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from commit_archaeology.config import (
    DEFAULT_PARSER_VERSION,
    MAX_COMMITS,
    MAX_FETCHED_BYTES,
    MAX_FILE_BYTES,
    MAX_PARSED_FILES,
    STAGE_TIMEOUT_SEC,
)
from commit_archaeology.db import connect_db, ensure_schema
from commit_archaeology.filtering import classify_tree_entry, is_binary_bytes
from commit_archaeology.git_ingest import (
    CommitRecord,
    list_tree_entries,
    read_blobs_batch,
    read_commit_history,
    read_head_metadata,
)
from commit_archaeology.graph_builder import (
    EdgeInput,
    FileRecordInput,
    SymbolRecordInput,
    SymbolRefInput,
    build_graph_artifacts,
    det_uuid,
    summarize_edges_by_class,
)
from commit_archaeology.parsers import parse_source
from commit_archaeology.parsers.models import ParseResult


@dataclass
class IndexReport:
    repository_id: uuid.UUID
    snapshot_id: uuid.UUID
    canonical_name: str
    commit_sha: str
    branch: str
    status: str
    partial_reason: str | None
    files_total: int
    files_parsed: int
    files_partial: int
    files_excluded: int
    exclusion_reasons: dict[str, int]
    symbols_count: int
    symbol_ids: list[str]
    edges_count: int
    edges_by_class: dict[str, int]
    commits_count: int
    stage_timings_ms: dict[str, int]
    parser_version: str
    reused: bool = False
    partial_files: list[dict[str, Any]] = field(default_factory=list)


StageCallback = Callable[[str, dict[str, Any], dict[str, int]], None]


def index_local_repository(
    repo_path: str | Path,
    db_url: str,
    canonical_name: str | None = None,
    repo_url: str | None = None,
    is_demo: bool = False,
    max_parsed_files: int = MAX_PARSED_FILES,
    max_fetched_bytes: int = MAX_FETCHED_BYTES,
    max_file_bytes: int = MAX_FILE_BYTES,
    max_commits: int = MAX_COMMITS,
    stage_timeout_sec: float = STAGE_TIMEOUT_SEC,
    stage_callback: StageCallback | None = None,
    reuse_existing: bool = False,
) -> IndexReport:
    """Index a local Git repository into PostgreSQL without executing repository code."""
    repo_dir = Path(repo_path).resolve()
    if not (repo_dir / ".git").exists():
        raise ValueError(f"Not a Git repository: {repo_dir}")

    canon = canonical_name or f"local/{repo_dir.name}"
    owner, _, name = canon.partition("/")
    if canon.startswith("github.com/"):
        parts = canon.split("/")
        owner, name = parts[1], parts[2]
    url_val = repo_url or f"https://{canon}"

    with tempfile.TemporaryDirectory() as empty_tmp:
        empty_dir = Path(empty_tmp)
        stage_timings: dict[str, int] = {}

        # Stage: fetching (reading git metadata & tree)
        t0 = time.perf_counter()
        if stage_callback:
            stage_callback("fetching", {}, stage_timings)

        commit_sha, branch = read_head_metadata(repo_dir, empty_dir)
        repo_id = det_uuid("repo", canon)
        snapshot_id = det_uuid("snapshot", canon, commit_sha)

        with connect_db(db_url) as conn:
            ensure_schema(conn)
            if reuse_existing:
                row = conn.execute(
                    "SELECT * FROM repository_snapshots WHERE repository_id = %s AND commit_sha = %s",
                    (repo_id, commit_sha),
                ).fetchone()
                if row and row["status"] in ("ready", "partial"):
                    sym_rows = conn.execute(
                        "SELECT id FROM symbols WHERE snapshot_id = %s ORDER BY id",
                        (row["id"],),
                    ).fetchall()
                    edge_rows = conn.execute(
                        "SELECT resolution_status FROM dependency_edges WHERE snapshot_id = %s",
                        (row["id"],),
                    ).fetchall()
                    ebc = {"direct_static": 0, "heuristic": 0, "unresolved": 0}
                    for er in edge_rows:
                        rs = str(er["resolution_status"])
                        ebc[rs] = ebc.get(rs, 0) + 1
                    return IndexReport(
                        repository_id=repo_id,
                        snapshot_id=row["id"],
                        canonical_name=canon,
                        commit_sha=commit_sha,
                        branch=row["branch"],
                        status=row["status"],
                        partial_reason=row["partial_reason"],
                        files_total=row["files_total"],
                        files_parsed=row["files_parsed"],
                        files_partial=row["files_partial"],
                        files_excluded=row["files_excluded"],
                        exclusion_reasons=row["exclusion_reasons_json"],
                        symbols_count=row["symbols_count"],
                        symbol_ids=[str(s["id"]) for s in sym_rows],
                        edges_count=row["edges_count"],
                        edges_by_class=ebc,
                        commits_count=row["commits_count"],
                        stage_timings_ms=row["stage_timings_json"],
                        parser_version=row["parser_version"],
                        reused=True,
                    )

        tree_entries = list_tree_entries(repo_dir, commit_sha, empty_dir)
        commits, commits_truncated = read_commit_history(
            repo_dir, commit_sha, empty_dir, max_commits=max_commits
        )
        stage_timings["fetching_ms"] = int((time.perf_counter() - t0) * 1000)

        # Stage: parsing
        t1 = time.perf_counter()
        if stage_callback:
            stage_callback(
                "parsing",
                {"files_total": len(tree_entries), "commits_read": len(commits)},
                stage_timings,
            )

        file_records: list[FileRecordInput] = []
        parse_results: dict[str, ParseResult] = {}
        exclusion_counts: Counter[str] = Counter()
        partial_reasons: list[str] = []
        partial_files_meta: list[dict[str, Any]] = []

        parsed_count = 0
        partial_count = 0
        excluded_count = 0
        total_fetched_bytes = 0
        tsconfig_text: str | None = None

        if commits_truncated:
            partial_reasons.append(f"Commit history truncated at {max_commits} commits")

        # Pre-filter tree entries and batch-fetch eligible blobs in one promisor roundtrip
        sorted_entries = [e for e in sorted(tree_entries, key=lambda e: e.path) if e.obj_type in ("blob", "commit")]
        eligible_oids: list[str] = []
        planned_bytes = 0
        for entry in sorted_entries:
            dec = classify_tree_entry(entry.path, entry.mode)
            if dec.excluded_reason is not None:
                continue
            sz = entry.size_bytes or 0
            if sz > max_file_bytes:
                continue
            if planned_bytes + sz > max_fetched_bytes:
                continue
            planned_bytes += sz
            eligible_oids.append(entry.oid)

        blob_cache = read_blobs_batch(repo_dir, eligible_oids, empty_dir)

        for idx, entry in enumerate(sorted_entries):
            if (time.perf_counter() - t1) > stage_timeout_sec:
                partial_reasons.append(f"Parsing stage wall-clock budget ({stage_timeout_sec}s) exceeded")
                for rem_entry in sorted_entries[idx:]:
                    rem_decision = classify_tree_entry(rem_entry.path, rem_entry.mode)
                    rem_file_id = det_uuid(snapshot_id, "file", rem_entry.path)
                    if rem_decision.excluded_reason is not None:
                        excluded_count += 1
                        exclusion_counts[rem_decision.excluded_reason] += 1
                        file_records.append(
                            FileRecordInput(
                                file_id=rem_file_id,
                                path=rem_entry.path,
                                language=None,
                                size_bytes=rem_entry.size_bytes or 0,
                                line_count=0,
                                is_test=False,
                                is_binary=rem_decision.excluded_reason == "binary",
                                excluded_reason=rem_decision.excluded_reason,
                                parse_status="excluded",
                                parse_error=None,
                                parse_error_line=None,
                                parser_version=DEFAULT_PARSER_VERSION,
                                blob_sha=rem_entry.oid,
                                content_text=None,
                            )
                        )
                    else:
                        excluded_count += 1
                        exclusion_counts["stage_timeout"] += 1
                        file_records.append(
                            FileRecordInput(
                                file_id=rem_file_id,
                                path=rem_entry.path,
                                language=rem_decision.language,
                                size_bytes=rem_entry.size_bytes or 0,
                                line_count=0,
                                is_test=rem_decision.is_test,
                                is_binary=False,
                                excluded_reason="stage_timeout",
                                parse_status="excluded",
                                parse_error=None,
                                parse_error_line=None,
                                parser_version=DEFAULT_PARSER_VERSION,
                                blob_sha=rem_entry.oid,
                                content_text=None,
                            )
                        )
                break
            decision = classify_tree_entry(entry.path, entry.mode)
            file_id = det_uuid(snapshot_id, "file", entry.path)

            if decision.excluded_reason is not None:
                excluded_count += 1
                exclusion_counts[decision.excluded_reason] += 1
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=None,
                        size_bytes=entry.size_bytes or 0,
                        line_count=0,
                        is_test=False,
                        is_binary=decision.excluded_reason == "binary",
                        excluded_reason=decision.excluded_reason,
                        parse_status="excluded",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=None,
                    )
                )
                continue

            if entry.size_bytes is not None and entry.size_bytes > max_file_bytes:
                excluded_count += 1
                exclusion_counts["size_limit"] += 1
                partial_reasons.append(f"File size limit ({max_file_bytes} B) exceeded on {entry.path}")
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=decision.language,
                        size_bytes=entry.size_bytes,
                        line_count=0,
                        is_test=decision.is_test,
                        is_binary=False,
                        excluded_reason="size_limit",
                        parse_status="excluded",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=None,
                    )
                )
                continue

            if total_fetched_bytes >= max_fetched_bytes:
                excluded_count += 1
                exclusion_counts["repo_size_limit"] += 1
                if "Repository fetched byte limit reached" not in partial_reasons:
                    partial_reasons.append(f"Repository fetched byte limit ({max_fetched_bytes} B) reached")
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=decision.language,
                        size_bytes=entry.size_bytes or 0,
                        line_count=0,
                        is_test=decision.is_test,
                        is_binary=False,
                        excluded_reason="repo_size_limit",
                        parse_status="excluded",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=None,
                    )
                )
                continue

            raw_bytes = blob_cache.get(entry.oid, b"")
            actual_size = len(raw_bytes)
            if actual_size > max_file_bytes:
                excluded_count += 1
                exclusion_counts["size_limit"] += 1
                partial_reasons.append(f"File size limit ({max_file_bytes} B) exceeded on {entry.path}")
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=decision.language,
                        size_bytes=actual_size,
                        line_count=0,
                        is_test=decision.is_test,
                        is_binary=False,
                        excluded_reason="size_limit",
                        parse_status="excluded",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=None,
                    )
                )
                continue

            if is_binary_bytes(raw_bytes):
                excluded_count += 1
                exclusion_counts["binary"] += 1
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=None,
                        size_bytes=actual_size,
                        line_count=0,
                        is_test=False,
                        is_binary=True,
                        excluded_reason="binary",
                        parse_status="excluded",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=None,
                    )
                )
                continue

            total_fetched_bytes += actual_size
            text_content = raw_bytes.decode("utf-8", errors="replace")
            line_count = len(text_content.splitlines()) or (1 if text_content else 0)

            if entry.path == "tsconfig.json":
                tsconfig_text = text_content

            if decision.language is None:
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=None,
                        size_bytes=actual_size,
                        line_count=line_count,
                        is_test=decision.is_test,
                        is_binary=False,
                        excluded_reason=None,
                        parse_status="unsupported",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=text_content,
                    )
                )
                continue

            if parsed_count + partial_count >= max_parsed_files:
                excluded_count += 1
                exclusion_counts["file_count_limit"] += 1
                if "Parsed file limit reached" not in " ".join(partial_reasons):
                    partial_reasons.append(f"Parsed file limit ({max_parsed_files} files) reached")
                file_records.append(
                    FileRecordInput(
                        file_id=file_id,
                        path=entry.path,
                        language=decision.language,
                        size_bytes=actual_size,
                        line_count=line_count,
                        is_test=decision.is_test,
                        is_binary=False,
                        excluded_reason="file_count_limit",
                        parse_status="excluded",
                        parse_error=None,
                        parse_error_line=None,
                        parser_version=DEFAULT_PARSER_VERSION,
                        blob_sha=entry.oid,
                        content_text=None,
                    )
                )
                continue

            pr = parse_source(
                entry.path,
                decision.language,
                raw_bytes,
                is_test_file=decision.is_test,
            )
            parse_results[entry.path] = pr
            if pr.parse_status == "partial":
                partial_count += 1
                partial_files_meta.append(
                    {
                        "path": entry.path,
                        "line": pr.parse_error_line,
                        "error": pr.parse_error,
                    }
                )
                partial_reasons.append(
                    f"Syntax error in {entry.path} (line {pr.parse_error_line or 1})"
                )
            else:
                parsed_count += 1

            file_records.append(
                FileRecordInput(
                    file_id=file_id,
                    path=entry.path,
                    language=decision.language,
                    size_bytes=actual_size,
                    line_count=line_count,
                    is_test=decision.is_test,
                    is_binary=False,
                    excluded_reason=None,
                    parse_status=pr.parse_status,
                    parse_error=pr.parse_error,
                    parse_error_line=pr.parse_error_line,
                    parser_version=DEFAULT_PARSER_VERSION,
                    blob_sha=entry.oid,
                    content_text=text_content,
                )
            )

        stage_timings["parsing_ms"] = int((time.perf_counter() - t1) * 1000)

        # Stage: graphing
        t2 = time.perf_counter()
        if stage_callback:
            stage_callback(
                "graphing",
                {
                    "files_total": len(file_records),
                    "files_parsed": parsed_count,
                    "files_partial": partial_count,
                    "files_excluded": excluded_count,
                },
                stage_timings,
            )

        symbols, sym_refs, edges = build_graph_artifacts(
            canonical_name=canon,
            snapshot_id=snapshot_id,
            file_records=file_records,
            parse_results=parse_results,
            parser_version=DEFAULT_PARSER_VERSION,
            tsconfig_text=tsconfig_text,
        )
        edges_by_class = summarize_edges_by_class(edges)
        stage_timings["graphing_ms"] = int((time.perf_counter() - t2) * 1000)
        if (time.perf_counter() - t2) > stage_timeout_sec:
            partial_reasons.append(f"Graphing stage wall-clock budget ({stage_timeout_sec}s) exceeded")

        final_status = "partial" if partial_reasons else "ready"
        partial_reason_text = "; ".join(partial_reasons) if partial_reasons else None

        _persist_snapshot(
            db_url=db_url,
            repo_id=repo_id,
            snapshot_id=snapshot_id,
            canon=canon,
            owner=owner,
            name=name,
            url_val=url_val,
            branch=branch,
            commit_sha=commit_sha,
            is_demo=is_demo,
            final_status=final_status,
            partial_reason_text=partial_reason_text,
            file_records=file_records,
            symbols=symbols,
            sym_refs=sym_refs,
            edges=edges,
            commits=commits,
            parse_results=parse_results,
            parsed_count=parsed_count,
            partial_count=partial_count,
            excluded_count=excluded_count,
            exclusion_counts=dict(exclusion_counts),
            stage_timings=stage_timings,
        )

        return IndexReport(
            repository_id=repo_id,
            snapshot_id=snapshot_id,
            canonical_name=canon,
            commit_sha=commit_sha,
            branch=branch,
            status=final_status,
            partial_reason=partial_reason_text,
            files_total=len(file_records),
            files_parsed=parsed_count,
            files_partial=partial_count,
            files_excluded=excluded_count,
            exclusion_reasons=dict(exclusion_counts),
            symbols_count=len(symbols),
            symbol_ids=sorted(str(s.symbol_id) for s in symbols),
            edges_count=len(edges),
            edges_by_class=edges_by_class,
            commits_count=len(commits),
            stage_timings_ms=stage_timings,
            parser_version=DEFAULT_PARSER_VERSION,
            reused=False,
            partial_files=partial_files_meta,
        )


def _persist_snapshot(
    *,
    db_url: str,
    repo_id: uuid.UUID,
    snapshot_id: uuid.UUID,
    canon: str,
    owner: str,
    name: str,
    url_val: str,
    branch: str,
    commit_sha: str,
    is_demo: bool,
    final_status: str,
    partial_reason_text: str | None,
    file_records: list[FileRecordInput],
    symbols: list[SymbolRecordInput],
    sym_refs: list[SymbolRefInput],
    edges: list[EdgeInput],
    commits: list[CommitRecord],
    parse_results: dict[str, ParseResult],
    parsed_count: int,
    partial_count: int,
    excluded_count: int,
    exclusion_counts: dict[str, int],
    stage_timings: dict[str, int],
) -> None:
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
                    is_demo = repositories.is_demo OR EXCLUDED.is_demo,
                    updated_at = NOW(),
                    last_accessed_at = NOW()
                """,
                (repo_id, canon, owner, name, url_val, branch, commit_sha, is_demo),
            )

            # Remove any incomplete/queued snapshot for this exact (repo_id, commit_sha) before inserting
            existing = conn.execute(
                "SELECT id, status FROM repository_snapshots WHERE repository_id = %s AND commit_sha = %s",
                (repo_id, commit_sha),
            ).fetchone()
            if existing is not None:
                if existing["status"] in ("ready", "partial"):
                    # Snapshot is immutable; return without mutating finalized rows
                    return
                conn.execute("DELETE FROM repository_snapshots WHERE id = %s", (existing["id"],))

            conn.execute(
                """
                INSERT INTO repository_snapshots (
                    id, repository_id, commit_sha, branch, status, partial_reason,
                    files_total, files_parsed, files_partial, files_excluded,
                    symbols_count, edges_count, commits_count,
                    stage_timings_json, exclusion_reasons_json, parser_version, completed_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s, NOW())
                """,
                (
                    snapshot_id,
                    repo_id,
                    commit_sha,
                    branch,
                    final_status,
                    partial_reason_text,
                    len(file_records),
                    parsed_count,
                    partial_count,
                    excluded_count,
                    len(symbols),
                    len(edges),
                    len(commits),
                    json.dumps(stage_timings),
                    json.dumps(exclusion_counts),
                    DEFAULT_PARSER_VERSION,
                ),
            )

            with conn.cursor() as cur:
                cur.executemany(
                    """
                    INSERT INTO files (
                        id, snapshot_id, path, language, size_bytes, line_count,
                        is_test, is_binary, excluded_reason, parse_status,
                        parse_error, parse_error_line, parser_version, blob_sha, content_text
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            f.file_id,
                            snapshot_id,
                            f.path,
                            f.language,
                            f.size_bytes,
                            f.line_count,
                            f.is_test,
                            f.is_binary,
                            f.excluded_reason,
                            f.parse_status,
                            f.parse_error,
                            f.parse_error_line,
                            f.parser_version,
                            f.blob_sha,
                            f.content_text,
                        )
                        for f in file_records
                    ],
                )

                cur.executemany(
                    """
                    INSERT INTO symbols (
                        id, snapshot_id, file_id, stable_symbol_key, path, qualified_name,
                        name, kind, line_start, line_end, col_start, col_end,
                        signature, docstring, is_exported, is_test, parser_version
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            s.symbol_id,
                            snapshot_id,
                            s.file_id,
                            s.stable_symbol_key,
                            s.path,
                            s.qualified_name,
                            s.name,
                            s.kind,
                            s.line_start,
                            s.line_end,
                            s.col_start,
                            s.col_end,
                            s.signature,
                            s.docstring,
                            s.is_exported,
                            s.is_test,
                            s.parser_version,
                        )
                        for s in symbols
                    ],
                )

                cur.executemany(
                    """
                    INSERT INTO symbol_references (
                        id, snapshot_id, source_file_id, source_symbol_id, target_name,
                        target_symbol_id, line_start, line_end, col_start, col_end,
                        ref_kind, resolution_status, reason, parser_version
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            r.ref_id,
                            snapshot_id,
                            r.source_file_id,
                            r.source_symbol_id,
                            r.target_name,
                            r.target_symbol_id,
                            r.line_start,
                            r.line_end,
                            r.col_start,
                            r.col_end,
                            r.ref_kind,
                            r.resolution_status,
                            r.reason,
                            r.parser_version,
                        )
                        for r in sym_refs
                    ],
                )

                cur.executemany(
                    """
                    INSERT INTO dependency_edges (
                        id, snapshot_id, source_node_type, source_node_id, source_label,
                        target_node_type, target_node_id, target_label, edge_type,
                        evidence_type, source_path, source_line_start, source_line_end,
                        resolution_status, confidence, unresolved_reason, parser_version
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (
                            e.edge_id,
                            snapshot_id,
                            e.source_node_type,
                            e.source_node_id,
                            e.source_label,
                            e.target_node_type,
                            e.target_node_id,
                            e.target_label,
                            e.edge_type,
                            e.evidence_type,
                            e.source_path,
                            e.source_line_start,
                            e.source_line_end,
                            e.resolution_status,
                            e.confidence,
                            e.unresolved_reason,
                            e.parser_version,
                        )
                        for e in edges
                    ],
                )

                commit_rows: list[tuple[Any, ...]] = []
                commit_file_rows: list[tuple[Any, ...]] = []
                seen_cf_ids: set[uuid.UUID] = set()
                for c in commits:
                    cid = det_uuid(snapshot_id, "commit", c.sha)
                    ins_total = sum(cf.insertions for cf in c.files)
                    del_total = sum(cf.deletions for cf in c.files)
                    commit_rows.append(
                        (
                            cid,
                            snapshot_id,
                            c.sha,
                            json.dumps(c.parent_shas),
                            c.author_name,
                            c.author_email,
                            c.authored_at,
                            c.committer_name,
                            c.committer_at,
                            c.message,
                            len(c.files),
                            ins_total,
                            del_total,
                        )
                    )
                    for cf in c.files:
                        cf_id = det_uuid(snapshot_id, "commit_file", c.sha, cf.path, cf.change_type)
                        if cf_id in seen_cf_ids:
                            continue
                        seen_cf_ids.add(cf_id)
                        commit_file_rows.append(
                            (
                                cf_id,
                                snapshot_id,
                                cid,
                                c.sha,
                                cf.path,
                                cf.old_path,
                                cf.change_type,
                                cf.insertions,
                                cf.deletions,
                                cf.is_binary,
                            )
                        )

                cur.executemany(
                    """
                    INSERT INTO commits (
                        id, snapshot_id, sha, parent_shas_json, author_name, author_email,
                        authored_at, committer_name, committer_at, message,
                        files_changed_count, insertions, deletions
                    )
                    VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    commit_rows,
                )
                cur.executemany(
                    """
                    INSERT INTO commit_files (
                        id, snapshot_id, commit_id, commit_sha, path, old_path,
                        change_type, insertions, deletions, is_binary
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    commit_file_rows,
                )

                # Search documents
                search_rows: list[tuple[Any, ...]] = []
                for f in file_records:
                    if f.parse_status in ("parsed", "partial", "unsupported") and f.content_text is not None:
                        pr = parse_results.get(f.path)
                        comments = pr.comments_text if pr else ""
                        body_txt = f"{f.content_text[:20000]}\n{comments}"
                        search_rows.append(
                            (
                                det_uuid(snapshot_id, "search_file", f.file_id),
                                snapshot_id,
                                "file",
                                str(f.file_id),
                                f.path,
                                posixpath.basename(f.path),
                                body_txt,
                            )
                        )
                for s in symbols:
                    search_rows.append(
                        (
                            det_uuid(snapshot_id, "search_sym", s.symbol_id),
                            snapshot_id,
                            "symbol",
                            str(s.symbol_id),
                            s.path,
                            s.qualified_name,
                            f"{s.signature or ''} {s.docstring or ''}",
                        )
                    )
                for c in commits:
                    search_rows.append(
                        (
                            det_uuid(snapshot_id, "search_commit", c.sha),
                            snapshot_id,
                            "commit",
                            c.sha,
                            "",
                            c.sha[:8],
                            f"{c.author_name} {c.message}",
                        )
                    )
                cur.executemany(
                    """
                    INSERT INTO search_documents (id, snapshot_id, doc_type, ref_id, path, title, body)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    search_rows,
                )
