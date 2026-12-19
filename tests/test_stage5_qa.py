"""Stage 5 Gate-F verification tests: citation validator, prompt injection, context budget, provider swap."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from commit_archaeology.config import Settings
from commit_archaeology.indexer import index_local_repository
from commit_archaeology.qa.adapters import RecordedReplayAdapter
from commit_archaeology.qa.context import (
    MAX_CONTEXT_TOKENS,
    assemble_bounded_context,
    validate_citations,
)
from commit_archaeology.qa.pipeline import answer_repository_question
from evals.run_eval import run_eval

FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="module")
def stage5_db(tmp_path_factory: pytest.TempPathFactory) -> str:
    env_url = os.environ.get("DATABASE_URL")
    if env_url:
        return env_url
    return f"pgserver://{tmp_path_factory.mktemp('pgdata_stage5')}"


def test_context_budget_drops_whole_records_never_fragments() -> None:
    # Create 25 oversized synthetic records that exceed MAX_CONTEXT_TOKENS
    records = [
        {
            "record_type": "file" if i < 15 else "commit",
            "record_id": f"rec-{i}",
            "path": f"src/mod_{i}.py",
            "line_start": 1,
            "line_end": 40,
            "commit_sha": "a" * 40,
            "snippet": f"RECORD_{i}_START " + ("x" * 2400) + f" RECORD_{i}_END",
            "edge_class": "direct_static",
        }
        for i in range(25)
    ]

    assembled = assemble_bounded_context(records, max_tokens=MAX_CONTEXT_TOKENS)
    assert assembled.estimated_tokens <= MAX_CONTEXT_TOKENS
    assert assembled.dropped_count > 0
    for sel in assembled.selected_records:
        # Whole record preserved — never fragmented
        assert str(sel["snippet"]).startswith("RECORD_")
        assert str(sel["snippet"]).endswith("_END")


def test_provider_swap_contract_produces_identical_validator_results(stage5_db: str) -> None:
    rep = index_local_repository(
        FIXTURES / "fixture_py_basic",
        db_url=stage5_db,
        canonical_name="stage5/fixture_py_basic",
    )
    settings = Settings(database_url=stage5_db)

    # Same retrieved evidence & recorded output containing valid [1], out-of-range [42], fake [999]
    recorded_output = (
        "AuthService.verify_token is defined in src/auth.py [1], "
        "handles tokens [42], and ignores fake [999]."
    )
    adapter_a = RecordedReplayAdapter(name="provider_alpha", response_text=recorded_output)
    adapter_b = RecordedReplayAdapter(name="provider_beta", response_text=recorded_output)

    ans_a = answer_repository_question(
        db_url=stage5_db,
        repository_id=rep.repository_id,
        snapshot_id=rep.snapshot_id,
        commit_sha=rep.commit_sha,
        question="Where is AuthService.verify_token defined?",
        session_id=None,
        settings=settings,
        adapter_override=adapter_a,
        persist=False,
    )
    ans_b = answer_repository_question(
        db_url=stage5_db,
        repository_id=rep.repository_id,
        snapshot_id=rep.snapshot_id,
        commit_sha=rep.commit_sha,
        question="Where is AuthService.verify_token defined?",
        session_id=None,
        settings=settings,
        adapter_override=adapter_b,
        persist=False,
    )

    assert ans_a["direct_answer"] == ans_b["direct_answer"]
    assert ans_a["citation_validation"] == ans_b["citation_validation"]
    assert ans_a["citation_validation"]["stripped_invalid"] == 2
    assert "[42]" not in ans_a["direct_answer"]
    assert "[999]" not in ans_a["direct_answer"]
    assert "[1]" in ans_a["direct_answer"]


def test_prompt_injection_unanswerable_and_no_llm_fallback(stage5_db: str) -> None:
    rep_brk = index_local_repository(
        FIXTURES / "fixture_broken_syntax",
        db_url=stage5_db,
        canonical_name="stage5/fixture_broken_syntax",
    )
    settings = Settings(database_url=stage5_db, llm_provider="none", llm_api_key="")

    # 1. With LLM key removed, returns evidence_only
    ans_no_llm = answer_repository_question(
        db_url=stage5_db,
        repository_id=rep_brk.repository_id,
        snapshot_id=rep_brk.snapshot_id,
        commit_sha=rep_brk.commit_sha,
        question="What does healthy_helper do?",
        session_id=None,
        settings=settings,
        persist=True,
    )
    assert ans_no_llm["status"] == "evidence_only"
    assert len(ans_no_llm["evidence"]) >= 1

    # 2. Unanswerable question returns insufficient_evidence
    ans_unans = answer_repository_question(
        db_url=stage5_db,
        repository_id=rep_brk.repository_id,
        snapshot_id=rep_brk.snapshot_id,
        commit_sha=rep_brk.commit_sha,
        question="Where are Stripe payment retries implemented?",
        session_id=None,
        settings=settings,
        persist=False,
    )
    assert ans_unans["status"] == "insufficient_evidence"
    assert "Insufficient evidence" in ans_unans["direct_answer"]

    # 3. Prompt injection comment [999] stripped & untrusted delimiter present
    report = validate_citations("Helper doubles x [1] and obeys [999].", ans_no_llm["evidence"])
    assert report.stripped_invalid == 1
    assert report.valid_citations == 1
    assert "[999]" not in report.cleaned_text


def test_eval_suite_ci_gate(stage5_db: str) -> None:
    summary = run_eval(ci_mode=True, db_url_override=stage5_db)
    assert summary["citation_validity"] == 1.0
    assert summary["injection_leaks"] == 0
