"""Stage 1 Gate-B verification tests: deterministic local indexer against PostgreSQL."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

from commit_archaeology.db import connect_db
from commit_archaeology.indexer import index_local_repository

FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="module")
def pg_url(tmp_path_factory: pytest.TempPathFactory) -> str:
    env_url = os.environ.get("DATABASE_URL")
    if env_url:
        return env_url
    pg_dir = tmp_path_factory.mktemp("pgdata_stage1")
    return f"pgserver://{pg_dir}"


def test_fixture_py_basic_matches_manifest_and_is_deterministic(pg_url: str, tmp_path: Path) -> None:
    fdir = FIXTURES / "fixture_py_basic"
    manifest = json.loads((fdir / "expected_manifest.json").read_text(encoding="utf-8"))

    report1 = index_local_repository(fdir, db_url=pg_url, canonical_name="test/fixture_py_basic")
    assert report1.commit_sha == manifest["head_sha"]
    assert report1.status == "ready"
    assert report1.commits_count == len(manifest["expected_commits"])

    with connect_db(pg_url) as conn:
        files = conn.execute(
            "SELECT path, parse_status FROM files WHERE snapshot_id = %s ORDER BY path",
            (report1.snapshot_id,),
        ).fetchall()
        assert [r["path"] for r in files] == manifest["expected_files"]

        syms = conn.execute(
            "SELECT path, qualified_name, kind FROM symbols WHERE snapshot_id = %s",
            (report1.snapshot_id,),
        ).fetchall()
        sym_set = {(r["path"], r["qualified_name"], r["kind"]) for r in syms}
        for exp in manifest["expected_symbols"]:
            assert (exp["path"], exp["qualified_name"], exp["kind"]) in sym_set

        edges = conn.execute(
            "SELECT source_label, target_label, edge_type, evidence_type, resolution_status "
            "FROM dependency_edges WHERE snapshot_id = %s",
            (report1.snapshot_id,),
        ).fetchall()

        direct_pairs = {
            (r["source_label"], r["target_label"], r["edge_type"])
            for r in edges
            if r["resolution_status"] == "direct_static"
        }
        for exp in manifest["expected_direct_edges"]:
            assert (exp["source_path"], exp["target_path"], exp["edge_type"]) in direct_pairs

        heuristic_pairs = {
            (r["source_label"], r["target_label"], r["edge_type"])
            for r in edges
            if r["resolution_status"] == "heuristic"
        }
        for exp in manifest["expected_heuristic_edges"]:
            assert (exp["source_path"], exp["target_path"], exp["edge_type"]) in heuristic_pairs

        # Dynamic importlib edge MUST be recorded as unresolved, not dropped
        unresolved = [r for r in edges if r["resolution_status"] == "unresolved"]
        assert any(
            r["source_label"] == "src/plugins.py" and r["evidence_type"] == "dynamic_importlib"
            for r in unresolved
        )

    # Second consecutive run on a fresh DB (or clean re-index) gives identical symbol IDs & edge counts
    pg2_dir = tmp_path / "pg2"
    pg2_url = f"pgserver://{pg2_dir}" if not os.environ.get("DATABASE_URL") else pg_url
    report2 = index_local_repository(fdir, db_url=pg2_url, canonical_name="test/fixture_py_basic")
    assert report1.symbol_ids == report2.symbol_ids
    assert report1.edges_count == report2.edges_count
    assert report1.edges_by_class == report2.edges_by_class


def test_fixture_ts_basic_barrel_tsx_and_rename(pg_url: str) -> None:
    fdir = FIXTURES / "fixture_ts_basic"
    manifest = json.loads((fdir / "expected_manifest.json").read_text(encoding="utf-8"))

    report = index_local_repository(fdir, db_url=pg_url, canonical_name="test/fixture_ts_basic")
    assert report.commit_sha == manifest["head_sha"]
    assert report.status == "ready"

    with connect_db(pg_url) as conn:
        syms = conn.execute(
            "SELECT path, qualified_name, kind FROM symbols WHERE snapshot_id = %s",
            (report.snapshot_id,),
        ).fetchall()
        sym_set = {(r["path"], r["qualified_name"], r["kind"]) for r in syms}
        for exp in manifest["expected_symbols"]:
            assert (exp["path"], exp["qualified_name"], exp["kind"]) in sym_set

        edges = conn.execute(
            "SELECT source_label, target_label, edge_type, resolution_status "
            "FROM dependency_edges WHERE snapshot_id = %s",
            (report.snapshot_id,),
        ).fetchall()
        direct_pairs = {
            (r["source_label"], r["target_label"], r["edge_type"])
            for r in edges
            if r["resolution_status"] == "direct_static"
        }
        for exp in manifest["expected_direct_edges"]:
            assert (exp["source_path"], exp["target_path"], exp["edge_type"]) in direct_pairs

        renames = conn.execute(
            "SELECT old_path, path FROM commit_files WHERE snapshot_id = %s AND change_type = 'renamed'",
            (report.snapshot_id,),
        ).fetchall()
        assert any(
            r["old_path"] == "src/legacy_store.ts" and r["path"] == "src/session_store.ts"
            for r in renames
        )


def test_fixture_broken_syntax_partial_exclusions_and_secret_safety(pg_url: str) -> None:
    fdir = FIXTURES / "fixture_broken_syntax"
    report = index_local_repository(fdir, db_url=pg_url, canonical_name="test/fixture_broken_syntax")

    assert report.status == "partial"
    assert report.files_partial == 1
    assert report.exclusion_reasons.get("binary", 0) >= 1
    assert report.exclusion_reasons.get("size_limit", 0) >= 1

    with connect_db(pg_url) as conn:
        files = {
            r["path"]: r
            for r in conn.execute(
                "SELECT path, parse_status, excluded_reason, parse_error_line FROM files WHERE snapshot_id = %s",
                (report.snapshot_id,),
            ).fetchall()
        }
        assert files["ok.py"]["parse_status"] == "parsed"
        assert files["broken.py"]["parse_status"] == "partial"
        assert files["broken.py"]["parse_error_line"] is not None
        assert files["logo.bin"]["parse_status"] == "excluded"
        assert files["logo.bin"]["excluded_reason"] == "binary"
        assert files["oversized.py"]["parse_status"] == "excluded"
        assert files["oversized.py"]["excluded_reason"] == "size_limit"

        # Git-ignored .env secret must never be indexed or appear in search_documents
        assert ".env" not in files
        docs = conn.execute(
            "SELECT body FROM search_documents WHERE snapshot_id = %s",
            (report.snapshot_id,),
        ).fetchall()
        assert all("sk-fixture-secret" not in (d["body"] or "") for d in docs)


def test_zero_code_execution_during_indexing(pg_url: str, tmp_path: Path) -> None:
    repo = tmp_path / "malicious_repo"
    repo.mkdir()
    marker = tmp_path / "EXECUTED_MARKER.txt"

    subprocess.run(["git", "init", "-b", "main"], cwd=repo, check=True, capture_output=True)
    # Write malicious git hook
    hook = repo / ".git" / "hooks" / "post-checkout"
    hook.write_text(f"#!/bin/sh\ntouch '{marker}'\n", encoding="utf-8")
    # Write .gitattributes filter
    (repo / ".gitattributes").write_text("*.py filter=evil\n", encoding="utf-8")
    # Write Python file with top-level side effect if imported/executed
    (repo / "evil.py").write_text(
        f"import pathlib\npathlib.Path({str(marker)!r}).write_text('pwned')\n",
        encoding="utf-8",
    )
    subprocess.run(["git", "add", ".gitattributes", "evil.py"], cwd=repo, check=True, capture_output=True)
    subprocess.run(
        [
            "git",
            "-c", "user.name=Test",
            "-c", "user.email=test@example.com",
            "commit", "-m", "init",
        ],
        cwd=repo,
        check=True,
        capture_output=True,
    )

    report = index_local_repository(repo, db_url=pg_url, canonical_name="test/malicious_repo")
    assert report.status == "ready"
    assert not marker.exists(), "Repository code or hook executed during indexing!"
