"""Exercise historical manifest capture against a local Git repository and PostgreSQL."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from commit_archaeology.db import connect_db
from commit_archaeology.git_ingest import build_git_env
from commit_archaeology.indexer import index_local_repository
from commit_archaeology.verdicts.dependency_upgrade.engine import DependencyUpgradeEngine
from commit_archaeology.verdicts.dependency_upgrade.manifest_index import index_manifest_versions


def test_snapshot_manifest_versions_are_real(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    repo.mkdir()
    empty = tmp_path / "empty"
    empty.mkdir()

    def git(*args: str) -> None:
        subprocess.run(
            [
                "git",
                "-c",
                f"core.hooksPath={empty}",
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                *args,
            ],
            cwd=repo,
            env=build_git_env(empty),
            check=True,
            capture_output=True,
        )

    git("init")
    for version in ("1.0.0", "2.0.0"):
        (repo / "package.json").write_text(json.dumps({"dependencies": {"example": version}}), encoding="utf-8")
        git("add", "package.json")
        git("commit", "-m", f"Update example to {version}")

    db_url = f"pgserver://{tmp_path / 'pg'}"
    report = index_local_repository(repo, db_url, canonical_name="test/manifest")
    assert index_manifest_versions(db_url, report.snapshot_id, repo, empty) == 2
    with connect_db(db_url) as conn:
        rows = conn.execute(
            "SELECT content_text FROM snapshot_manifest_versions WHERE snapshot_id = %s", (report.snapshot_id,)
        ).fetchall()
        assert {json.loads(row["content_text"])["dependencies"]["example"] for row in rows} == {"1.0.0", "2.0.0"}
        verdict = DependencyUpgradeEngine(conn).compute(
            report.repository_id, ["example"], snapshot_id=report.snapshot_id
        )
        assert verdict.verdict == "SAFE_TO_TRY"
        assert verdict.extra["bumps_found"] == 1
