from __future__ import annotations
import sqlite3
import datetime
import re
from typing import Any, Dict, List, Optional
from commit_archaeology.verdicts.base import Verdict, Evidence
from commit_archaeology.verdicts.dependency_upgrade.config import DependencyVerdict, VerdictType
from commit_archaeology.verdicts.dependency_upgrade.history import get_manifest_commits, get_subsequent_commits, get_reverts_for_repo
from commit_archaeology.verdicts.dependency_upgrade.manifests import (
    parse_package_json, parse_pyproject_toml, parse_requirements_txt,
    parse_go_mod, parse_cargo_toml, parse_pom_xml, parse_build_gradle
)

class DependencyUpgradeEngine:
    def __init__(self, conn: sqlite3.Connection):
        self.conn = conn

    def compute(self, repo_id: str, request_packages: List[str]) -> Verdict:
        manifest_history = get_manifest_commits(self.conn, repo_id)
        reverts = dict(get_reverts_for_repo(self.conn, repo_id))
        
        # Track package version history to detect bumps
        package_bumps: Dict[str, List[Dict[str, Any]]] = {}
        
        for chg in manifest_history:
            path = chg["path"]
            content = self._get_blob_after(chg["sha"], path) or chg.get("patch") or ""
            if not content:
                continue
            
            deps = self._parse_any(path, content)
            for pkg, ver in deps.items():
                if pkg not in package_bumps:
                    package_bumps[pkg] = []
                # Simple version bump detection: if version changed from previous entry
                if not package_bumps[pkg] or package_bumps[pkg][-1]["version"] != ver:
                    package_bumps[pkg].append({
                        "sha": chg["sha"],
                        "version": ver,
                        "date": chg["date"],
                        "message": chg["message"]
                    })

        # Analyze requested packages
        matches = []
        is_landmine = False
        is_risky = False
        is_safe = False
        
        for pkg in request_packages:
            pkg_history = package_bumps.get(pkg, [])
            if not pkg_history:
                continue
            
            for i in range(1, len(pkg_history)):
                bump_commit = pkg_history[i]
                
                # Check for revert
                if bump_commit["sha"] in reverts.values():
                    is_landmine = True
                    matches.append(f"Reverted bump for {pkg} at {bump_commit['sha']}")
                    continue

                # Check for follow-up fixes within 7 days
                bump_date = datetime.datetime.fromisoformat(bump_commit["date"].replace('Z', '+00:00'))
                end_date = bump_date + datetime.timedelta(days=7)
                fixes = get_subsequent_commits(self.conn, repo_id, bump_commit["date"], end_date.isoformat())
                
                bug_keywords = ["fix", "bug", "crash", "issue", "break", "regression"]
                found_fix = False
                for f in fixes:
                    if f["sha"] == bump_commit["sha"]: continue
                    if any(k in f["message"].lower() for k in bug_keywords):
                        is_risky = True
                        found_fix = True
                        matches.append(f"Fix for {pkg} bump found in {f['sha']}: {f['message']}")
                        break
                
                if not found_fix:
                    is_safe = True

        if is_landmine:
            verdict_val = "KNOWN_LANDMINE"
            summary = "Upgrading these packages has caused regressions or reverts in this repo before."
        elif is_risky:
            verdict_val = "RISKY"
            summary = "Previous upgrades of these packages required immediate hotfixes."
        elif is_safe and len(matches) == 0:
            verdict_val = "SAFE_TO_TRY"
            summary = "Previous upgrades of these packages landed without incident."
        else:
            verdict_val = "INSUFFICIENT_HISTORY"
            summary = "No significant history found for these packages in this repo."

        return Verdict(
            verdict=verdict_val,
            confidence="medium" if len(matches) > 0 else "low",
            summary=summary,
            extra={
                "affected_packages": request_packages,
                "history_matches": matches
            }
        )

    def _parse_any(self, path: str, content: str) -> Dict[str, str]:
        if path.endswith("package.json"): return parse_package_json(content)
        if path.endswith("pyproject.toml"): return parse_pyproject_toml(content)
        if path.endswith("requirements.txt"): return parse_requirements_txt(content)
        if path.endswith("go.mod"): return parse_go_mod(content)
        if path.endswith("Cargo.toml"): return parse_cargo_toml(content)
        if path.endswith("pom.xml"): return parse_pom_xml(content)
        if path.endswith("build.gradle"): return parse_build_gradle(content)
        return {}

    def _get_blob_after(self, sha: str, path: str) -> Optional[str]:
        # This would normally query the DB for the file state at that commit.
        # Since I am implementing the logic, I'll assume we can retrieve it.
        # For the purpose of this implementation, I will return an empty string
        # as a placeholder if not provided by the context.
        return ""
