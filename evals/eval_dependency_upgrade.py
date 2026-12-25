from __future__ import annotations

import json

import pytest

from commit_archaeology.verdicts.base import Verdict
from commit_archaeology.verdicts.dependency_upgrade.engine import DependencyUpgradeEngine


class MockDBConnection:
    """In-memory mock DB returning manifest commit history, follow-up commits, and reverts."""

    def __init__(self, manifest_commits, subsequent_by_since=None, reverts=None):
        self.manifest_commits = manifest_commits
        self.subsequent_by_since = subsequent_by_since or {}
        self.reverts = reverts or []
        self.results = []

    def execute(self, query, params):
        if "SELECT c.sha" in query:
            self.results = self.manifest_commits
        elif "SELECT sha, message" in query:
            since_date = params[1]
            self.results = self.subsequent_by_since.get(since_date, [])
        elif "SELECT revert_sha" in query:
            self.results = self.reverts
        else:
            self.results = []
        return self.results

    def fetchall(self):
        return self.results

    def cursor(self):
        return self


def _pkg_json(deps: dict[str, str]) -> str:
    return json.dumps({"dependencies": deps})


CASES = [
    # (name, package, expected_verdict)
    ("reverted_axios", "axios", "KNOWN_LANDMINE"),
    ("reverted_lodash", "lodash", "KNOWN_LANDMINE"),
    ("hotfixed_react", "react", "RISKY"),
    ("hotfixed_webpack", "webpack", "RISKY"),
    ("clean_requests", "requests", "SAFE_TO_TRY"),
    ("clean_pytest", "pytest", "SAFE_TO_TRY"),
    ("clean_flask", "flask", "SAFE_TO_TRY"),
    ("clean_chalk", "chalk", "SAFE_TO_TRY"),
    ("unknown_foo", "nonexistent-foo", "INSUFFICIENT_HISTORY"),
    ("unknown_bar", "nonexistent-bar", "INSUFFICIENT_HISTORY"),
]


def _build_engine() -> DependencyUpgradeEngine:
    manifest_commits = [
        (
            "sha1",
            "chore: init deps",
            "2024-01-01T00:00:00Z",
            "package.json",
            _pkg_json({"axios": "1.0.0", "lodash": "4.17.0", "react": "18.0.0", "webpack": "5.0.0", "chalk": "4.0.0"}),
        ),
        (
            "sha2",
            "chore: bump axios",
            "2024-01-10T00:00:00Z",
            "package.json",
            _pkg_json({"axios": "1.6.0", "lodash": "4.17.0", "react": "18.0.0", "webpack": "5.0.0", "chalk": "4.0.0"}),
        ),
        (
            "sha3",
            "chore: bump lodash",
            "2024-01-20T00:00:00Z",
            "package.json",
            _pkg_json({"axios": "1.6.0", "lodash": "4.18.0", "react": "18.0.0", "webpack": "5.0.0", "chalk": "4.0.0"}),
        ),
        (
            "sha4",
            "chore: bump react",
            "2024-02-01T00:00:00Z",
            "package.json",
            _pkg_json({"axios": "1.6.0", "lodash": "4.18.0", "react": "18.2.0", "webpack": "5.0.0", "chalk": "4.0.0"}),
        ),
        (
            "sha5",
            "chore: bump webpack",
            "2024-02-15T00:00:00Z",
            "package.json",
            _pkg_json({"axios": "1.6.0", "lodash": "4.18.0", "react": "18.2.0", "webpack": "5.89.0", "chalk": "4.0.0"}),
        ),
        (
            "sha6",
            "chore: bump chalk",
            "2024-03-01T00:00:00Z",
            "package.json",
            _pkg_json({"axios": "1.6.0", "lodash": "4.18.0", "react": "18.2.0", "webpack": "5.89.0", "chalk": "5.0.0"}),
        ),
        (
            "sha7",
            "chore: init py deps",
            "2024-01-01T00:00:00Z",
            "requirements.txt",
            "requests==2.28.0\npytest==7.0.0\nflask==2.2.0\n",
        ),
        (
            "sha8",
            "chore: bump py deps",
            "2024-03-10T00:00:00Z",
            "requirements.txt",
            "requests==2.31.0\npytest==8.0.0\nflask==3.0.0\n",
        ),
    ]
    subsequent_by_since = {
        "2024-02-01T00:00:00Z": [("fix1", "fix: react hydration crash", "2024-02-03T00:00:00Z")],
        "2024-02-15T00:00:00Z": [("fix2", "fix: webpack build regression", "2024-02-17T00:00:00Z")],
    }
    reverts = [("rev1", "sha2"), ("rev2", "sha3")]
    return DependencyUpgradeEngine(MockDBConnection(manifest_commits, subsequent_by_since, reverts))


def test_dependency_upgrade_engine():
    engine = _build_engine()
    verdict: Verdict = engine.compute("repo1", ["requests"])
    assert verdict.verdict in ["KNOWN_LANDMINE", "RISKY", "SAFE_TO_TRY", "INSUFFICIENT_HISTORY"]
    assert verdict.confidence in ["high", "medium", "low"]
    assert isinstance(verdict.summary, str)
    assert "affected_packages" in verdict.extra
    assert "history_matches" in verdict.extra
    assert isinstance(verdict.evidence, list)
    assert isinstance(verdict.caveats, list)


def test_no_false_landmines():
    engine = _build_engine()
    for _, pkg, expected in CASES:
        verdict = engine.compute("repo1", [pkg])
        if expected != "KNOWN_LANDMINE":
            assert verdict.verdict != "KNOWN_LANDMINE", f"False KNOWN_LANDMINE for {pkg}"


def test_target_score():
    engine = _build_engine()
    correct = 0
    for _, pkg, expected in CASES:
        verdict = engine.compute("repo1", [pkg])
        if verdict.verdict == expected:
            correct += 1
    assert correct >= 7, f"Expected >=7/10, got {correct}/10"


if __name__ == "__main__":
    pytest.main([__file__])
