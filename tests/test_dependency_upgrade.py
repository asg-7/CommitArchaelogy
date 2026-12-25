from __future__ import annotations

import json
import sqlite3

from commit_archaeology.verdicts.dependency_upgrade.engine import DependencyUpgradeEngine


def _make_sqlite_fixture() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.execute(
        """
        CREATE TABLE commits (
            repo_id TEXT,
            sha TEXT,
            message TEXT,
            date TEXT
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE file_changes (
            repo_id TEXT,
            sha TEXT,
            path TEXT,
            patch TEXT
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE commit_revert (
            repo_id TEXT,
            revert_sha TEXT,
            reverted_sha TEXT
        )
        """
    )
    return conn


def _pkg_json(deps: dict[str, str]) -> str:
    return json.dumps({"name": "demo", "dependencies": deps})


def test_two_successful_upgrades_are_safe_to_try() -> None:
    conn = _make_sqlite_fixture()
    conn.executemany(
        "INSERT INTO commits VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "chore: add axios", "2026-01-01T10:00:00Z"),
            ("r1", "bbb2222", "chore: bump axios to 1.5.0", "2026-02-01T10:00:00Z"),
            ("r1", "ccc3333", "chore: bump axios to 1.6.0", "2026-03-01T10:00:00Z"),
        ],
    )
    conn.executemany(
        "INSERT INTO file_changes VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "package.json", ""),
            ("r1", "bbb2222", "package.json", ""),
            ("r1", "ccc3333", "package.json", ""),
        ],
    )
    blobs = {
        ("aaa1111", "package.json"): _pkg_json({"axios": "1.4.0"}),
        ("bbb2222", "package.json"): _pkg_json({"axios": "1.5.0"}),
        ("ccc3333", "package.json"): _pkg_json({"axios": "1.6.0"}),
    }

    engine = DependencyUpgradeEngine(conn, blob_reader=lambda sha, path: blobs.get((sha, path)))
    verdict = engine.compute("r1", ["axios"], snapshot_sha="ccc3333")
    assert verdict.verdict == "SAFE_TO_TRY"
    assert verdict.extra["bumps_found"] == 2
    assert len(verdict.evidence) == 2


def test_reverted_upgrade_is_known_landmine() -> None:
    conn = _make_sqlite_fixture()
    conn.executemany(
        "INSERT INTO commits VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "add react", "2026-01-01T10:00:00Z"),
            ("r1", "bbb2222", "bump react to 19.0.0", "2026-02-01T10:00:00Z"),
            ("r1", "rrr9999", "Revert bump react to 19.0.0", "2026-02-02T10:00:00Z"),
        ],
    )
    conn.executemany(
        "INSERT INTO file_changes VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "package.json", ""),
            ("r1", "bbb2222", "package.json", ""),
        ],
    )
    conn.execute("INSERT INTO commit_revert VALUES (?, ?, ?)", ("r1", "rrr9999", "bbb2222"))
    blobs = {
        ("aaa1111", "package.json"): _pkg_json({"react": "18.3.0"}),
        ("bbb2222", "package.json"): _pkg_json({"react": "19.0.0"}),
    }

    engine = DependencyUpgradeEngine(conn, blob_reader=lambda sha, path: blobs.get((sha, path)))
    verdict = engine.compute("r1", ["react"], snapshot_sha="rrr9999")
    assert verdict.verdict == "KNOWN_LANDMINE"
    assert verdict.confidence == "high"
    assert verdict.evidence[0].state == "reverted"


def test_unrelated_fix_within_seven_days_does_not_mark_risky() -> None:
    conn = _make_sqlite_fixture()
    conn.executemany(
        "INSERT INTO commits VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "add axios", "2026-01-01T10:00:00Z"),
            ("r1", "bbb2222", "bump axios to 1.5.0", "2026-02-01T10:00:00Z"),
            ("r1", "fff3333", "fix: typo in footer copyright year", "2026-02-03T10:00:00Z"),
        ],
    )
    conn.executemany(
        "INSERT INTO file_changes VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "package.json", ""),
            ("r1", "bbb2222", "package.json", ""),
        ],
    )
    blobs = {
        ("aaa1111", "package.json"): _pkg_json({"axios": "1.4.0"}),
        ("bbb2222", "package.json"): _pkg_json({"axios": "1.5.0"}),
    }

    engine = DependencyUpgradeEngine(conn, blob_reader=lambda sha, path: blobs.get((sha, path)))
    verdict = engine.compute("r1", ["axios"], snapshot_sha="fff3333")
    assert verdict.verdict == "SAFE_TO_TRY"


def test_linked_followup_fix_marks_risky() -> None:
    conn = _make_sqlite_fixture()
    conn.executemany(
        "INSERT INTO commits VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "add axios", "2026-01-01T10:00:00Z"),
            ("r1", "bbb2222", "bump axios to 1.5.0", "2026-02-01T10:00:00Z"),
            ("r1", "fff4444", "fix: handle axios timeout regression", "2026-02-04T10:00:00Z"),
        ],
    )
    conn.executemany(
        "INSERT INTO file_changes VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "package.json", ""),
            ("r1", "bbb2222", "package.json", ""),
        ],
    )
    blobs = {
        ("aaa1111", "package.json"): _pkg_json({"axios": "1.4.0"}),
        ("bbb2222", "package.json"): _pkg_json({"axios": "1.5.0"}),
    }

    engine = DependencyUpgradeEngine(conn, blob_reader=lambda sha, path: blobs.get((sha, path)))
    verdict = engine.compute("r1", ["axios"], snapshot_sha="fff4444")
    assert verdict.verdict == "RISKY"
    assert verdict.evidence[0].state == "follow_up_fix"


def test_new_dependency_addition_is_insufficient_history() -> None:
    conn = _make_sqlite_fixture()
    conn.execute("INSERT INTO commits VALUES (?, ?, ?, ?)", ("r1", "aaa1111", "add zod", "2026-01-01T10:00:00Z"))
    conn.execute("INSERT INTO file_changes VALUES (?, ?, ?, ?)", ("r1", "aaa1111", "package.json", ""))
    blobs = {("aaa1111", "package.json"): _pkg_json({"zod": "3.22.0"})}

    engine = DependencyUpgradeEngine(conn, blob_reader=lambda sha, path: blobs.get((sha, path)))
    verdict = engine.compute("r1", ["zod"], snapshot_sha="aaa1111")
    assert verdict.verdict == "INSUFFICIENT_HISTORY"
    assert any("single appearance" in c for c in verdict.caveats)


def test_major_version_target_emits_caveat() -> None:
    conn = _make_sqlite_fixture()
    conn.executemany(
        "INSERT INTO commits VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "add react", "2026-01-01T10:00:00Z"),
            ("r1", "bbb2222", "bump react to 18.3.0", "2026-02-01T10:00:00Z"),
        ],
    )
    conn.executemany(
        "INSERT INTO file_changes VALUES (?, ?, ?, ?)",
        [
            ("r1", "aaa1111", "package.json", ""),
            ("r1", "bbb2222", "package.json", ""),
        ],
    )
    blobs = {
        ("aaa1111", "package.json"): _pkg_json({"react": "18.2.0"}),
        ("bbb2222", "package.json"): _pkg_json({"react": "18.3.0"}),
    }

    engine = DependencyUpgradeEngine(conn, blob_reader=lambda sha, path: blobs.get((sha, path)))
    verdict = engine.compute("r1", ["react"], target_version="19.0.0", snapshot_sha="bbb2222")
    assert any("major upgrade" in c.lower() for c in verdict.caveats)


def test_missing_historical_blobs_reports_insufficient_history() -> None:
    conn = _make_sqlite_fixture()
    conn.execute("INSERT INTO commits VALUES (?, ?, ?, ?)", ("r1", "aaa1111", "bump axios", "2026-01-01T10:00:00Z"))
    conn.execute("INSERT INTO file_changes VALUES (?, ?, ?, ?)", ("r1", "aaa1111", "package.json", ""))

    engine = DependencyUpgradeEngine(conn)  # no blob_reader, no repo_path
    verdict = engine.compute("r1", ["axios"], snapshot_sha="aaa1111")
    assert verdict.verdict == "INSUFFICIENT_HISTORY"
    assert any("could not be retrieved" in c.lower() for c in verdict.caveats)
