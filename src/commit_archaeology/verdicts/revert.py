"""Revert detection shared by Feature 1 (Rejected Idea) and Feature 3 (Dep Fear).

Per VERDICTS.md §1.5 step 5, detects revert relationships via three signals:
1. Commit message starts with ``Revert`` and body/message contains the reverted commit SHA.
2. ``git log --grep=revert`` (when ``repo_path`` is provided) with line-range overlap >= 50%
   against an earlier commit touching the same file(s).
3. Merged PR titled ``Revert ...`` within 30 days of an earlier commit/PR touching the same file(s).

Links are stored in the ``commit_revert`` table.
"""

from __future__ import annotations

import re
import subprocess
import tempfile
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

import psycopg

from commit_archaeology.git_ingest import build_git_config_args, build_git_env

_SHA_IN_TEXT_RE = re.compile(
    r"(?:reverts\s+commit\s+|this\s+reverts\s+commit\s+)?\b([0-9a-f]{7,40})\b",
    re.IGNORECASE,
)
_REVERT_PREFIX_RE = re.compile(r"^\s*revert\b", re.IGNORECASE)
_HUNK_HEADER_RE = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def _extract_sha_candidates(message: str) -> list[str]:
    """Extract hex SHA candidates (7..40 chars) from a revert commit message."""
    out: list[str] = []
    # Prefer explicit "This reverts commit <sha>" matches first.
    explicit = re.findall(r"this\s+reverts\s+commit\s+([0-9a-f]{7,40})", message, re.IGNORECASE)
    for sha in explicit:
        out.append(sha.lower())
    for m in _SHA_IN_TEXT_RE.finditer(message):
        cand = m.group(1).lower()
        if cand not in out:
            out.append(cand)
    return out


def _resolve_sha(candidate: str, known_shas: list[str]) -> str | None:
    """Resolve a full or abbreviated SHA against known commits."""
    if candidate in known_shas:
        return candidate
    matches = [s for s in known_shas if s.startswith(candidate)]
    if len(matches) == 1:
        return matches[0]
    return None


def _detect_from_commit_messages(
    commits: list[dict[str, Any]],
) -> list[tuple[str, str]]:
    """Signal 1: Commit message starts with 'Revert' and contains reverted commit SHA."""
    known_shas = [c["sha"].lower() for c in commits]
    links: list[tuple[str, str]] = []
    for c in commits:
        msg = c.get("message") or ""
        if not _REVERT_PREFIX_RE.match(msg):
            continue
        revert_sha = c["sha"].lower()
        for cand in _extract_sha_candidates(msg):
            resolved = _resolve_sha(cand, known_shas)
            if resolved and resolved != revert_sha:
                links.append((revert_sha, resolved))
                break
    return links


def _parse_file_ranges(diff_text: str) -> dict[str, set[int]]:
    """Parse changed line numbers per file from a unified diff."""
    ranges: dict[str, set[int]] = {}
    current_file: str | None = None
    for line in diff_text.splitlines():
        if line.startswith("+++ b/"):
            current_file = line[6:].strip()
            ranges.setdefault(current_file, set())
        elif line.startswith("--- a/") and current_file is None:
            current_file = line[6:].strip()
            ranges.setdefault(current_file, set())
        elif current_file is not None:
            m = _HUNK_HEADER_RE.match(line)
            if m:
                old_start = int(m.group(1))
                old_count = int(m.group(2)) if m.group(2) is not None else 1
                new_start = int(m.group(3))
                new_count = int(m.group(4)) if m.group(4) is not None else 1
                s = ranges.setdefault(current_file, set())
                for ln in range(old_start, old_start + max(old_count, 1)):
                    s.add(ln)
                for ln in range(new_start, new_start + max(new_count, 1)):
                    s.add(ln)
    return ranges


def _line_range_overlap(a: set[int], b: set[int]) -> float:
    """Return overlap ratio relative to the smaller line set."""
    if not a or not b:
        return 0.0
    return len(a & b) / min(len(a), len(b))


def _safe_git(args: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
    with tempfile.TemporaryDirectory(prefix="ca-git-") as tmp:
        empty = Path(tmp)
        return subprocess.run(
            ["git", *build_git_config_args(empty), "--literal-pathspecs", *args[1:]],
            env=build_git_env(empty),
            timeout=120,
            **kwargs,
        )


def _detect_from_git_grep(
    repo_path: Path,
    already_found: set[tuple[str, str]],
    overlap_threshold: float = 0.5,
) -> list[tuple[str, str]]:
    """Signal 2: git log --grep=revert with line-range overlap >= 50%."""
    if not (repo_path / ".git").exists():
        return []

    res = _safe_git(
        [
            "git",
            "-C",
            str(repo_path),
            "log",
            "--no-textconv",
            "--no-ext-diff",
            "-n",
            "5000",
            "--grep=revert",
            "-i",
            "--format=%H",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode != 0:
        return []

    revert_shas = [ln.strip().lower() for ln in res.stdout.splitlines() if ln.strip()]
    links: list[tuple[str, str]] = []
    known_reverts = {r for r, _ in already_found}

    for r_sha in revert_shas:
        if r_sha in known_reverts:
            continue
        diff_res = _safe_git(
            ["git", "-C", str(repo_path), "show", "--no-textconv", "--no-ext-diff", "--unified=0", "--format=", r_sha],
            capture_output=True,
            text=True,
            check=False,
        )
        if diff_res.returncode != 0:
            continue
        r_ranges = _parse_file_ranges(diff_res.stdout)
        if not r_ranges:
            continue

        # Look at earlier commits touching the same files.
        hist_res = _safe_git(
            [
                "git",
                "-C",
                str(repo_path),
                "log",
                "--no-textconv",
                "--no-ext-diff",
                "-n",
                "5000",
                f"{r_sha}^",
                "-n",
                "20",
                "--format=%H",
                "--",
                *r_ranges.keys(),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if hist_res.returncode != 0:
            continue

        for cand_sha in [ln.strip().lower() for ln in hist_res.stdout.splitlines() if ln.strip()]:
            if cand_sha == r_sha:
                continue
            cand_diff = _safe_git(
                [
                    "git",
                    "-C",
                    str(repo_path),
                    "show",
                    "--no-textconv",
                    "--no-ext-diff",
                    "--unified=0",
                    "--format=",
                    cand_sha,
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            if cand_diff.returncode != 0:
                continue
            c_ranges = _parse_file_ranges(cand_diff.stdout)
            shared_files = set(r_ranges.keys()) & set(c_ranges.keys())
            if not shared_files:
                continue
            best_overlap = max(_line_range_overlap(r_ranges[f], c_ranges[f]) for f in shared_files)
            if best_overlap >= overlap_threshold:
                links.append((r_sha, cand_sha))
                break

    return links


def _detect_from_merged_prs(
    repo_id: uuid.UUID,
    conn: psycopg.Connection[dict[str, Any]],
    commits: list[dict[str, Any]],
) -> list[tuple[str, str]]:
    """Signal 3: Merged PR titled 'Revert ...' within 30 days of a commit/PR touching same files."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT pr.id, pr.title, pr.merged_at
            FROM pull_request pr
            WHERE pr.repo_id = %s
              AND pr.merged = TRUE
              AND pr.merged_at IS NOT NULL
              AND pr.title ~* '^\\s*revert\\y'
            ORDER BY pr.merged_at DESC
            """,
            (repo_id,),
        )
        revert_prs = cur.fetchall()

    if not revert_prs:
        return []

    links: list[tuple[str, str]] = []
    for pr in revert_prs:
        pr_id = pr["id"]
        merged_at = pr["merged_at"]
        window_start = merged_at - timedelta(days=30)

        with conn.cursor() as cur:
            cur.execute(
                "SELECT commit_sha FROM pr_commit WHERE pr_id = %s",
                (pr_id,),
            )
            revert_commit_rows = cur.fetchall()
            cur.execute(
                "SELECT path FROM pr_file WHERE pr_id = %s",
                (pr_id,),
            )
            pr_paths = {r["path"] for r in cur.fetchall()}

        if not revert_commit_rows:
            continue
        revert_sha = revert_commit_rows[0]["commit_sha"].lower()

        # First, check if the PR title itself mentions a commit SHA.
        title_cands = _extract_sha_candidates(pr["title"] or "")
        known_shas = [c["sha"].lower() for c in commits]
        matched: str | None = None
        for cand in title_cands:
            resolved = _resolve_sha(cand, known_shas)
            if resolved and resolved != revert_sha:
                matched = resolved
                break

        if matched:
            links.append((revert_sha, matched))
            continue

        # Otherwise match an earlier PR in the 30-day window overlapping on file paths.
        if not pr_paths:
            continue
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT DISTINCT pc.commit_sha, p2.merged_at
                FROM pull_request p2
                JOIN pr_commit pc ON pc.pr_id = p2.id
                JOIN pr_file pf ON pf.pr_id = p2.id
                WHERE p2.repo_id = %s
                  AND p2.id <> %s
                  AND p2.merged = TRUE
                  AND p2.merged_at IS NOT NULL
                  AND p2.merged_at >= %s
                  AND p2.merged_at < %s
                  AND pf.path = ANY(%s)
                ORDER BY p2.merged_at DESC
                LIMIT 1
                """,
                (repo_id, pr_id, window_start, merged_at, list(pr_paths)),
            )
            earlier = cur.fetchone()
        if earlier:
            reverted_sha = earlier["commit_sha"].lower()
            if reverted_sha != revert_sha:
                links.append((revert_sha, reverted_sha))

    return links


def store_reverts(
    conn: psycopg.Connection[dict[str, Any]],
    repo_id: uuid.UUID,
    reverts: list[tuple[str, str]],
) -> None:
    """Persist ``(revert_sha, reverted_sha)`` links in the ``commit_revert`` table."""
    if not reverts:
        return
    with conn.cursor() as cur:
        for revert_sha, reverted_sha in reverts:
            cur.execute(
                """
                INSERT INTO commit_revert (revert_sha, reverted_sha, repo_id)
                VALUES (%s, %s, %s)
                ON CONFLICT (revert_sha, reverted_sha) DO NOTHING
                """,
                (revert_sha, reverted_sha, repo_id),
            )
    conn.commit()


def detect_reverts(
    repo_id: uuid.UUID,
    conn: psycopg.Connection[dict[str, Any]],
    repo_path: Path | None = None,
) -> list[tuple[str, str]]:
    """Detect revert commits for ``repo_id``, store them in ``commit_revert``, and return links."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT c.sha, c.message, c.authored_at
            FROM commits c
            JOIN repository_snapshots s ON s.id = c.snapshot_id
            WHERE s.repository_id = %s
            ORDER BY c.authored_at DESC
            """,
            (repo_id,),
        )
        commits = cur.fetchall()

    results: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()

    def _add(pairs: list[tuple[str, str]]) -> None:
        for pair in pairs:
            if pair not in seen and pair[0] != pair[1]:
                seen.add(pair)
                results.append(pair)

    # Signal 1: commit messages starting with "Revert" and containing reverted SHA.
    _add(_detect_from_commit_messages(commits))

    # Signal 2: git log --grep=revert with line-range overlap >= 50%.
    if repo_path is not None:
        _add(_detect_from_git_grep(Path(repo_path), seen))

    # Signal 3: merged PR titled "Revert ..." within 30 days.
    _add(_detect_from_merged_prs(repo_id, conn, commits))

    store_reverts(conn, repo_id, results)
    return results
