from __future__ import annotations

import datetime
import re
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from commit_archaeology.filtering import is_secret_path, is_unsafe_repo_path
from commit_archaeology.git_ingest import run_hardened_git
from commit_archaeology.verdicts.base import Evidence, Verdict
from commit_archaeology.verdicts.dependency_upgrade.history import (
    get_manifest_commits,
    get_reverts_for_repo,
    get_subsequent_commits,
)
from commit_archaeology.verdicts.dependency_upgrade.manifests import (
    parse_build_gradle,
    parse_cargo_toml,
    parse_go_mod,
    parse_package_json,
    parse_pom_xml,
    parse_pyproject_toml,
    parse_requirements_txt,
)

BlobReader = Callable[[str, str], str | None]

_BUG_KEYWORDS = ("fix", "bug", "crash", "issue", "break", "regression", "hotfix", "revert")
_MAJOR_RE = re.compile(r"^[v^~>=<\s]*(\d+)")


def _extract_major(version: str | None) -> int | None:
    if not version:
        return None
    m = _MAJOR_RE.match(version.strip())
    return int(m.group(1)) if m else None


def _parse_iso_dt(raw: str) -> datetime.datetime | None:
    if not raw:
        return None
    try:
        dt = datetime.datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.UTC)
        return dt
    except ValueError:
        return None


def _normalize_pkg_name(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name.strip().lower())


def _is_related_followup(
    commit: dict[str, Any],
    pkg: str,
    manifest_path: str,
) -> tuple[bool, str]:
    """Require concrete evidence linking a follow-up fix commit to the dependency bump."""
    msg = (commit.get("message") or "").lower()
    if not any(kw in msg for kw in _BUG_KEYWORDS):
        return False, ""

    pkg_lower = pkg.strip().lower()
    pkg_norm = _normalize_pkg_name(pkg)
    msg_tokens = set(re.findall(r"[a-z0-9@/_.\-]+", msg))
    if pkg_lower in msg or pkg_norm in msg or pkg_lower in msg_tokens:
        return True, f"Follow-up fix commit message references '{pkg}'."

    changed_paths = commit.get("changed_paths") or []
    if manifest_path and manifest_path in changed_paths:
        return True, f"Follow-up fix commit also modified manifest '{manifest_path}'."

    return False, ""


class DependencyUpgradeEngine:
    """Reconstructs real historical dependency bumps and evaluates prior upgrade incidents.

    Works with either psycopg (PostgreSQL) or sqlite3 connections.
    Historical manifest content is read via an explicit `blob_reader(sha, path)` or
    `git show <sha>:<path>` when `repo_path` is provided — never from an empty placeholder
    or from today's snapshot file text.
    """

    def __init__(
        self,
        conn: Any,
        *,
        repo_path: str | Path | None = None,
        blob_reader: BlobReader | None = None,
    ) -> None:
        self.conn = conn
        self.repo_path = Path(repo_path) if repo_path is not None else None
        self._blob_reader = blob_reader

    def compute(
        self,
        repo_id: Any,
        request_packages: list[str],
        *,
        snapshot_id: Any = None,
        snapshot_sha: str = "",
        target_version: str | None = None,
        repo_url: str = "",
    ) -> Verdict:
        manifest_history = get_manifest_commits(self.conn, repo_id, snapshot_id=snapshot_id)
        reverts = dict(get_reverts_for_repo(self.conn, repo_id))
        reverted_shas = set(reverts.values())

        # Track per-(package, manifest_path) version timeline in chronological order
        package_timeline: dict[str, list[dict[str, Any]]] = {}
        manifest_reads_attempted = 0
        manifest_reads_succeeded = 0
        parse_failures: list[str] = []

        for chg in manifest_history:
            path = str(chg.get("path") or "")
            sha = str(chg.get("sha") or "")
            if not path or not sha:
                continue

            # Support pre-parsed rows from manifest_dep table
            if chg.get("dep_name") and chg.get("dep_version"):
                manifest_reads_attempted += 1
                manifest_reads_succeeded += 1
                pkg_key = _normalize_pkg_name(str(chg["dep_name"]))
                ver = str(chg["dep_version"])
                self._append_version(package_timeline, pkg_key, sha, path, ver, chg)
                continue

            manifest_reads_attempted += 1
            content = self._get_blob_at_commit(sha, path) or (chg.get("patch") or "")
            if not content:
                continue
            manifest_reads_succeeded += 1

            try:
                deps = self._parse_any(path, content)
            except Exception as exc:
                parse_failures.append(f"{path}@{sha[:7]}: {exc}")
                continue

            for pkg, ver in deps.items():
                pkg_key = _normalize_pkg_name(pkg)
                self._append_version(package_timeline, pkg_key, sha, path, ver, chg)

        # Analyze each requested package
        matches: list[str] = []
        evidence: list[Evidence] = []
        caveats: list[str] = []
        bumps_found = 0
        is_landmine = False
        is_risky = False
        is_safe = False

        if manifest_reads_attempted > 0 and manifest_reads_succeeded == 0:
            caveats.append(
                "Historical manifest contents could not be retrieved for this snapshot; "
                "cannot distinguish version upgrades from additions."
            )
        if parse_failures:
            caveats.append(f"Skipped {len(parse_failures)} manifest revision(s) that failed to parse.")

        for raw_pkg in request_packages:
            pkg_key = _normalize_pkg_name(raw_pkg)
            timeline = sorted(
                package_timeline.get(pkg_key, []), key=lambda item: (item["path"], item["date"], item["sha"])
            )
            if len(timeline) < 2:
                # First observation alone is a dependency addition/baseline, not an upgrade bump
                if len(timeline) == 1:
                    caveats.append(
                        f"Only one version of '{raw_pkg}' ({timeline[0]['version']}) appears in indexed history; "
                        "a single appearance is not counted as an upgrade."
                    )
                continue

            current_ver = timeline[-1]["version"]
            cur_major = _extract_major(current_ver)
            tgt_major = _extract_major(target_version)
            if tgt_major is not None and cur_major is not None and tgt_major > cur_major:
                caveats.append(
                    f"Target version {target_version} is a major upgrade from {current_ver}. "
                    "Earlier minor or patch bumps do not predict a major migration."
                )

            # Keep independent manifests separate. A dependency appearing in another
            # manifest is an addition there, never a version bump of this manifest.
            for i in range(1, len(timeline)):
                prev_entry = timeline[i - 1]
                bump = timeline[i]
                if prev_entry["path"] != bump["path"]:
                    continue
                bumps_found += 1
                bump_sha = bump["sha"]
                bump_url = f"{repo_url.rstrip('/')}/commit/{bump_sha}" if repo_url else ""
                transition = f"{prev_entry['version']} → {bump['version']}"

                # 1. Revert check (direct link from commit_revert)
                if bump_sha in reverted_shas:
                    is_landmine = True
                    revert_sha = next((rv for rv, tgt in reverts.items() if tgt == bump_sha), "")
                    reason = f"Upgrade of {raw_pkg} ({transition}) was reverted" + (
                        f" by commit {revert_sha[:7]}." if revert_sha else "."
                    )
                    matches.append(reason)
                    evidence.append(
                        Evidence(
                            type="commit",
                            url=bump_url,
                            title=f"{raw_pkg} {transition} (reverted)",
                            date=bump["date"],
                            state="reverted",
                            snippet=bump["message"][:280],
                            snippet_source=bump["path"],
                            match_reason=reason,
                        )
                    )
                    continue

                # 2. Follow-up fix check within 7-day window — must be concretely linked
                bump_dt = _parse_iso_dt(bump["date"])
                found_fix = False
                if bump_dt is not None:
                    end_dt = bump_dt + datetime.timedelta(days=7)
                    fixes = get_subsequent_commits(
                        self.conn,
                        repo_id,
                        bump_dt.isoformat(),
                        end_dt.isoformat(),
                        snapshot_id=snapshot_id,
                    )
                    for fx in fixes:
                        fx_sha = str(fx.get("sha") or "")
                        if fx_sha == bump_sha:
                            continue
                        related, match_reason = _is_related_followup(fx, raw_pkg, bump["path"])
                        if related:
                            is_risky = True
                            found_fix = True
                            fx_url = f"{repo_url.rstrip('/')}/commit/{fx_sha}" if repo_url else ""
                            matches.append(
                                f"Follow-up fix for {raw_pkg} ({transition}) in {fx_sha[:7]}: {fx.get('message', '')}"
                            )
                            evidence.append(
                                Evidence(
                                    type="commit",
                                    url=fx_url,
                                    title=f"Follow-up fix after {raw_pkg} {transition}",
                                    date=str(fx.get("date") or ""),
                                    state="follow_up_fix",
                                    snippet=str(fx.get("message") or "")[:280],
                                    snippet_source=bump["path"],
                                    match_reason=match_reason,
                                )
                            )
                            break

                if not found_fix:
                    is_safe = True
                    evidence.append(
                        Evidence(
                            type="commit",
                            url=bump_url,
                            title=f"{raw_pkg} {transition}",
                            date=bump["date"],
                            state="no_incident_observed",
                            snippet=bump["message"][:280],
                            snippet_source=bump["path"],
                            match_reason="Version changed in manifest with no revert or linked follow-up fix observed.",
                        )
                    )

        if manifest_reads_succeeded < manifest_reads_attempted or parse_failures:
            is_safe = False
            if not is_landmine and not is_risky:
                caveats.append("Historical manifest coverage is incomplete.")
        if is_landmine:
            verdict_val = "KNOWN_LANDMINE"
            confidence: str = "high"
            summary = "A previous upgrade of this dependency was reverted in repository history."
        elif is_risky:
            verdict_val = "RISKY"
            confidence = "medium"
            summary = "At least one previous upgrade was followed by a linked fix commit within 7 days."
        elif is_safe and bumps_found >= 1:
            verdict_val = "SAFE_TO_TRY"
            confidence = "medium" if bumps_found >= 2 else "low"
            summary = (
                f"Observed {bumps_found} previous upgrade(s) without a linked revert or follow-up fix. "
                "This does not guarantee compatibility with a new version."
            )
        else:
            verdict_val = "INSUFFICIENT_HISTORY"
            confidence = "low"
            summary = "Not enough historical version bumps were found to evaluate prior upgrade outcomes."

        return Verdict(
            verdict=verdict_val,
            confidence=confidence,  # type: ignore[arg-type]
            summary=summary,
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=datetime.datetime.now(datetime.UTC).isoformat(),
            extra={
                "affected_packages": request_packages,
                "bumps_found": bumps_found,
                "history_matches": matches,
            },
        )

    def _append_version(
        self,
        timeline: dict[str, list[dict[str, Any]]],
        pkg_key: str,
        sha: str,
        path: str,
        ver: str,
        chg: dict[str, Any],
    ) -> None:
        entries = timeline.setdefault(pkg_key, [])
        previous = next((entry for entry in reversed(entries) if entry["path"] == path), None)
        if previous is None or previous["version"] != ver:
            entries.append(
                {
                    "sha": sha,
                    "path": path,
                    "version": ver,
                    "date": str(chg.get("date") or ""),
                    "message": str(chg.get("message") or ""),
                }
            )

    def _parse_any(self, path: str, content: str) -> dict[str, str]:
        if path.endswith("package.json"):
            return parse_package_json(content)
        if path.endswith("pyproject.toml"):
            return parse_pyproject_toml(content)
        if path.endswith("requirements.txt"):
            return parse_requirements_txt(content)
        if path.endswith("go.mod"):
            return parse_go_mod(content)
        if path.endswith("Cargo.toml"):
            return parse_cargo_toml(content)
        if path.endswith("pom.xml"):
            return parse_pom_xml(content)
        if path.endswith("build.gradle"):
            return parse_build_gradle(content)
        return {}

    def _get_blob_at_commit(self, sha: str, path: str) -> str | None:
        """Retrieve actual manifest content at a specific commit SHA."""
        if self._blob_reader is not None:
            return self._blob_reader(sha, path)

        if self.repo_path is not None and self.repo_path.exists():
            # Validate sha and path lightly before invoking git show with list argv (no shell)
            if not re.fullmatch(r"[0-9a-fA-F]{7,40}", sha):
                return None
            if path.startswith("/") or ".." in Path(path).parts:
                return None
            if is_unsafe_repo_path(path) or is_secret_path(path):
                return None
            try:
                with tempfile.TemporaryDirectory(prefix="ca-git-") as tmp:
                    empty = Path(tmp)
                    size = run_hardened_git(self.repo_path, ["cat-file", "-s", f"{sha}:{path}"], empty, timeout=5)
                    if int(str(size.stdout).strip()) > 1_000_000:
                        return None
                    proc = run_hardened_git(
                        self.repo_path, ["cat-file", "blob", f"{sha}:{path}"], empty, timeout=5, text=False
                    )
                    return proc.stdout.decode("utf-8") if isinstance(proc.stdout, bytes) else None
            except (OSError, ValueError, UnicodeDecodeError, subprocess.SubprocessError):
                return None

        return None
