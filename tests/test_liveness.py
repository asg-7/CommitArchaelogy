"""Tests and 20-case eval suite for Repo Liveness verdict (Feature 2)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from commit_archaeology.verdicts.liveness import (
    LivenessEngine,
    extract_signals,
    is_bot_author,
    is_bot_login,
)

NOW = datetime(2026, 6, 1, 12, 0, 0, tzinfo=UTC)


def _days_ago(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


# --- Unit tests: bot detection ---


@pytest.mark.parametrize(
    "login",
    [
        "dependabot[bot]",
        "renovate[bot]",
        "github-actions[bot]",
        "dependabot",
        "renovate-bot",
        "snyk-bot",
        "pre-commit-ci[bot]",
        "custom-tool-bot",
        "codecov",
    ],
)
def test_bot_logins_detected(login: str) -> None:
    assert is_bot_login(login) is True


@pytest.mark.parametrize(
    "login",
    [
        "octocat",
        "anubhav-sg",
        "torvalds",
        "gvanrossum",
        "",
        None,
    ],
)
def test_human_logins_not_bots(login: str | None) -> None:
    assert is_bot_login(login) is False


def test_bot_author_checks_email_and_name() -> None:
    assert is_bot_author(name="Dependabot", email="49699333+dependabot[bot]@users.noreply.github.com")
    assert is_bot_author(name="GitHub Actions", email="actions@github.com", login="github-actions[bot]")
    assert is_bot_author(name="release-please[bot]", email="noreply@example.com")
    assert not is_bot_author(name="Alice Dev", email="alice@example.com", login="alicedev")


# --- Unit tests: signal extraction ---


def test_extract_signals_all_fields() -> None:
    sig = extract_signals(
        commits=[
            {"author_login": "dependabot[bot]", "committed_at": _days_ago(1)},
            {"author_login": "alice", "committed_at": _days_ago(5)},
            {"author_login": "bob", "committed_at": _days_ago(20)},
            {"author_login": "carol", "committed_at": _days_ago(250)},
        ],
        pull_requests=[
            {"number": 1, "state": "open", "merged": False, "author_login": "dave", "created_at": _days_ago(10)},
            {
                "number": 2,
                "state": "closed",
                "merged": True,
                "merged_at": _days_ago(12),
                "author_login": "alice",
                "created_at": _days_ago(15),
            },
        ],
        issues=[
            {"number": 10, "state": "open", "author_login": "eve", "created_at": _days_ago(14)},
            {"number": 11, "state": "closed", "author_login": "frank", "created_at": _days_ago(20)},
        ],
        releases=[{"tag": "v1.2.0", "published_at": _days_ago(40)}],
        comments=[
            # Bot comment should be ignored
            {"parent_type": "issue", "parent_number": 10, "author_login": "stale[bot]", "created_at": _days_ago(13)},
            # Author self-comment should be ignored
            {"parent_type": "issue", "parent_number": 10, "author_login": "eve", "created_at": _days_ago(13)},
            # First real human response: 2 days after issue 10 created
            {"parent_type": "issue", "parent_number": 10, "author_login": "alice", "created_at": _days_ago(12)},
            # First real human response: 4 days after issue 11 created
            {"parent_type": "issue", "parent_number": 11, "author_login": "bob", "created_at": _days_ago(16)},
        ],
        archived=False,
        now=NOW,
    )
    assert sig.last_human_commit_days == 5.0
    assert sig.last_merged_pr_days == 12.0
    assert sig.last_release_days == 40.0
    assert sig.open_issues == 1
    assert sig.open_prs == 1
    assert sig.median_first_response_days == 3.0
    assert sig.distinct_contributors_180d == 2  # alice & bob (carol > 180d, dependabot filtered)
    assert sig.archived is False
    assert sig.bot_commits_filtered == 1
    assert sig.total_commits_seen == 4


# --- 20-case Eval Suite (target >= 16/20) ---


EVAL_CASES: list[tuple[str, dict, str]] = [
    (
        "01_archived_recent_commits",
        {"archived": True, "commits": [{"author_login": "a", "committed_at": _days_ago(1)}]},
        "DEAD",
    ),
    ("02_archived_no_data", {"archived": True}, "DEAD"),
    ("03_empty_repo", {}, "INSUFFICIENT_DATA"),
    (
        "04_only_bot_commits",
        {"commits": [{"author_login": "dependabot[bot]", "committed_at": _days_ago(2)}]},
        "INSUFFICIENT_DATA",
    ),
    (
        "05_active_daily_commits",
        {
            "commits": [
                {"author_login": "a", "committed_at": _days_ago(1)},
                {"author_login": "b", "committed_at": _days_ago(3)},
            ]
        },
        "ACTIVE",
    ),
    ("06_active_commit_30d_edge", {"commits": [{"author_login": "a", "committed_at": _days_ago(30)}]}, "ACTIVE"),
    (
        "07_active_merged_pr_only",
        {
            "pull_requests": [
                {"number": 1, "state": "closed", "merged": True, "merged_at": _days_ago(20), "author_login": "a"}
            ]
        },
        "ACTIVE",
    ),
    (
        "08_active_despite_bot_noise",
        {
            "commits": [
                {"author_login": "renovate[bot]", "committed_at": _days_ago(1)},
                {"author_login": "alice", "committed_at": _days_ago(14)},
            ]
        },
        "ACTIVE",
    ),
    ("09_slowing_45d_commit", {"commits": [{"author_login": "a", "committed_at": _days_ago(45)}]}, "SLOWING"),
    ("10_slowing_89d_commit", {"commits": [{"author_login": "a", "committed_at": _days_ago(89)}]}, "SLOWING"),
    (
        "11_slowing_merged_pr_100d",
        {
            "pull_requests": [
                {"number": 1, "state": "closed", "merged": True, "merged_at": _days_ago(100), "author_login": "a"}
            ]
        },
        "SLOWING",
    ),
    (
        "12_slowing_recent_bot_old_human",
        {
            "commits": [
                {"author_login": "github-actions[bot]", "committed_at": _days_ago(1)},
                {"author_login": "human", "committed_at": _days_ago(60)},
            ]
        },
        "SLOWING",
    ),
    ("13_stale_150d_commit", {"commits": [{"author_login": "a", "committed_at": _days_ago(150)}]}, "STALE"),
    ("14_stale_300d_commit", {"commits": [{"author_login": "a", "committed_at": _days_ago(300)}]}, "STALE"),
    ("15_stale_365d_edge", {"commits": [{"author_login": "a", "committed_at": _days_ago(365)}]}, "STALE"),
    ("16_stale_release_only_200d", {"releases": [{"tag": "v1.0", "published_at": _days_ago(200)}]}, "STALE"),
    ("17_dead_400d_commit", {"commits": [{"author_login": "a", "committed_at": _days_ago(400)}]}, "DEAD"),
    (
        "18_dead_800d_commit_bot_today",
        {
            "commits": [
                {"author_login": "snyk-bot", "committed_at": _days_ago(0)},
                {"author_login": "a", "committed_at": _days_ago(800)},
            ]
        },
        "DEAD",
    ),
    (
        "19_dead_old_pr_only",
        {
            "pull_requests": [
                {"number": 1, "state": "closed", "merged": True, "merged_at": _days_ago(500), "author_login": "a"}
            ]
        },
        "DEAD",
    ),
    (
        "20_open_issues_only_no_activity",
        {"issues": [{"number": 1, "state": "open", "author_login": "a", "created_at": _days_ago(10)}]},
        "INSUFFICIENT_DATA",
    ),
]


def test_liveness_eval_suite_meets_target() -> None:
    engine = LivenessEngine()
    passed = 0
    failures: list[str] = []
    for name, payload, expected in EVAL_CASES:
        verdict = engine.compute(payload, request={"now": NOW})
        if verdict.verdict == expected:
            passed += 1
        else:
            failures.append(f"{name}: expected {expected}, got {verdict.verdict}")
    assert passed >= 16, f"Eval score {passed}/{len(EVAL_CASES)} below target 16/20. Failures: {failures}"


# --- API endpoint tests ---


def test_repo_liveness_api_endpoints(tmp_path) -> None:
    fastapi_testclient = pytest.importorskip("fastapi.testclient")
    app_mod = pytest.importorskip("commit_archaeology.api.app")
    cfg_mod = pytest.importorskip("commit_archaeology.config")

    app = app_mod.create_app(
        settings=cfg_mod.Settings(database_url=f"pgserver://{tmp_path / 'pgdata_liveness'}"),
        sync_worker=True,
    )
    client = fastapi_testclient.TestClient(app)

    payload = {
        "repo_url": "https://github.com/example/demo",
        "snapshot_sha": "abc123",
        "archived": False,
        "commits": [
            {"author_login": "alice", "committed_at": datetime.now(UTC).isoformat()},
        ],
    }

    for path in ("/v1/verdicts/repo-liveness", "/api/verdicts/repo-liveness"):
        resp = client.post(path, json=payload)
        assert resp.status_code == 200, (path, resp.text)
        body = resp.json()
        assert body["verdict"] == "ACTIVE"
        assert body["snapshot_sha"] == "abc123"
        assert "signals" in body["extra"]
        assert body["extra"]["signals"]["distinct_contributors_180d"] == 1
