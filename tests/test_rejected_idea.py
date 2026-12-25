"""Unit tests for Rejected Idea Check verdict engine."""

from __future__ import annotations

from commit_archaeology.verdicts.rejected_idea import (
    RejectedIdeaEngine,
    RejectedIdeaRequest,
    classify_commit,
    classify_issue,
    classify_pr,
    score_candidate,
    tokenize,
)


def test_tokenize_filters_stopwords_and_splits_identifiers() -> None:
    tokens = tokenize("Add the custom_plugin-DSL parser for API")
    assert "custom" in tokens
    assert "plugin" in tokens
    assert "dsl" in tokens
    assert "parser" in tokens
    assert "api" in tokens
    assert "the" not in tokens
    assert "for" not in tokens


def test_score_candidate_with_and_without_paths() -> None:
    m_with_path = score_candidate(
        "Add GraphQL endpoint",
        ["src/api/graphql.py"],
        "Add GraphQL endpoint",
        "Implements schema.",
        ["src/api/graphql.py"],
    )
    assert m_with_path.path_overlap == 1.0
    assert m_with_path.combined_score >= 0.7

    m_no_path = score_candidate(
        "Add GraphQL endpoint",
        [],
        "Fix typo in README",
        "Doc change.",
        [],
    )
    assert m_no_path.combined_score == 0.0


def test_classify_pr_states() -> None:
    assert classify_pr(title="Revert caching", body="", state="closed", merged=True).is_reverted
    assert classify_pr(title="New API", body="Out of scope", state="closed", merged=False).is_rejected
    assert not classify_pr(title="New API", body="Looks good", state="closed", merged=True).is_rejected
    assert not classify_pr(title="WIP API", body="", state="open", merged=False).is_rejected


def test_classify_issue_and_commit() -> None:
    assert classify_issue(title="Windows support", body="Marked wontfix", state="closed").is_rejected
    assert not classify_issue(title="Bug report", body="Fixed", state="closed").is_rejected
    assert classify_commit(message="Revert foo", is_in_revert_table=False).is_reverted
    assert classify_commit(message="Add foo", is_in_revert_table=True).is_reverted
    assert not classify_commit(message="Add foo", is_in_revert_table=False).is_reverted


def test_engine_verdicts() -> None:
    engine = RejectedIdeaEngine()

    # INSUFFICIENT_DATA
    v_empty = engine.compute({}, RejectedIdeaRequest(idea="GraphQL API"))
    assert v_empty.verdict == "INSUFFICIENT_DATA"

    # NO_EVIDENCE
    v_none = engine.compute(
        {"pull_requests": [{"number": 1, "title": "Fix typo", "body": "", "state": "closed", "merged": True}]},
        RejectedIdeaRequest(idea="Quantum scheduler"),
    )
    assert v_none.verdict == "NO_EVIDENCE"

    # REJECTED_BEFORE
    v_rej = engine.compute(
        {
            "pull_requests": [
                {
                    "number": 2,
                    "title": "Add GraphQL API",
                    "body": "Declined: out of scope.",
                    "state": "closed",
                    "merged": False,
                    "files": ["src/graphql.py"],
                }
            ]
        },
        RejectedIdeaRequest(idea="Add GraphQL API", paths=["src/graphql.py"]),
    )
    assert v_rej.verdict == "REJECTED_BEFORE"
    assert len(v_rej.evidence) == 1

    # TRIED_AND_REVERTED
    v_rev = engine.compute(
        {
            "commits": [
                {"sha": "abc123", "message": "Add async cache layer", "files": ["src/cache.py"]},
            ],
            "reverted_shas": {"abc123"},
        },
        RejectedIdeaRequest(idea="Async cache layer", paths=["src/cache.py"]),
    )
    assert v_rev.verdict == "TRIED_AND_REVERTED"
    assert v_rev.evidence[0].type == "commit"
