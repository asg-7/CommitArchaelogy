"""Capture bounded, snapshot-scoped manifest versions while the Git clone exists."""
from __future__ import annotations

import subprocess
import time
import uuid
from pathlib import Path

from commit_archaeology.db import connect_db
from commit_archaeology.filtering import is_secret_path, is_unsafe_repo_path
from commit_archaeology.git_ingest import run_hardened_git

MANIFEST_NAMES = frozenset({"package.json", "pyproject.toml", "requirements.txt", "go.mod",
                            "Cargo.toml", "pom.xml", "build.gradle"})


def index_manifest_versions(db_url: str, snapshot_id: uuid.UUID, repo_dir: Path, empty_dir: Path) -> int:
    deadline = time.monotonic() + 30
    with connect_db(db_url) as conn:
        rows = conn.execute(
            """SELECT c.sha, cf.path FROM commits c
               JOIN commit_files cf ON cf.snapshot_id = c.snapshot_id AND cf.commit_sha = c.sha
               WHERE c.snapshot_id = %s ORDER BY c.authored_at DESC LIMIT 10000""",
            (snapshot_id,),
        ).fetchall()
    stored = 0
    versions: list[tuple[uuid.UUID, str, str, str]] = []
    for row in rows:
        sha, path = str(row["sha"]), str(row["path"])
        if path.rsplit("/", 1)[-1] not in MANIFEST_NAMES or is_unsafe_repo_path(path) or is_secret_path(path):
            continue
        if len(versions) >= 200 or time.monotonic() >= deadline:
            break
        if len(sha) != 40 or any(c not in "0123456789abcdef" for c in sha.lower()):
            continue
        try:
            remaining = max(1, int(deadline - time.monotonic()))
            size = run_hardened_git(repo_dir, ["cat-file", "-s", f"{sha}:{path}"], empty_dir, timeout=remaining)
            if int(str(size.stdout).strip()) > 1_000_000:
                continue
            result = run_hardened_git(repo_dir, ["cat-file", "blob", f"{sha}:{path}"], empty_dir,
                                      timeout=remaining, text=False)
            if not isinstance(result.stdout, bytes):
                continue
            content = result.stdout.decode("utf-8")
            versions.append((snapshot_id, sha, path, content))
        except (OSError, ValueError, UnicodeDecodeError, subprocess.SubprocessError):
            continue
    if versions:
        with connect_db(db_url) as conn:
            with conn.cursor() as cur:
                cur.executemany(
                    """INSERT INTO snapshot_manifest_versions(snapshot_id, commit_sha, path, content_text)
                       VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING""", versions,
                )
                stored = len(versions)
            conn.commit()
    return stored
