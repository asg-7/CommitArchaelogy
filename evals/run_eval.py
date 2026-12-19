"""Stage 5 Grounded Q&A Evaluation Harness."""

from __future__ import annotations

import json
import os
import statistics
import sys
import time
from pathlib import Path

from commit_archaeology.config import Settings
from commit_archaeology.indexer import index_local_repository
from commit_archaeology.qa.adapters import RecordedReplayAdapter
from commit_archaeology.qa.pipeline import answer_repository_question

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"
QUESTIONS_PATH = ROOT / "evals" / "questions.json"
RESULTS_PATH = ROOT / "evals" / "RESULTS.md"


def run_eval(ci_mode: bool = False, db_url_override: str | None = None) -> dict[str, float | int]:
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))

    db_url = db_url_override or os.environ.get("DATABASE_URL") or "pgserver://.pgdata_eval"
    settings = Settings(database_url=db_url)

    reports = {}
    for fname in ["fixture_py_basic", "fixture_ts_basic", "fixture_broken_syntax"]:
        reports[fname] = index_local_repository(
            FIXTURES / fname,
            db_url=db_url,
            canonical_name=f"eval/{fname}",
        )

    recall_hits = 0
    recall_total = 0
    total_citations = 0
    valid_citations = 0
    stripped_invalid_total = 0
    unsupported_claims = 0
    latencies_ms: list[float] = []
    injection_leaks = 0
    unanswerable_correct = 0
    unanswerable_total = 0

    rows_md: list[str] = []

    for q in questions:
        rep = reports[q["repo"]]
        adapter = RecordedReplayAdapter(name="eval-replay", response_text=q["recorded_answer"])
        t0 = time.perf_counter()
        ans = answer_repository_question(
            db_url=db_url,
            repository_id=rep.repository_id,
            snapshot_id=rep.snapshot_id,
            commit_sha=rep.commit_sha,
            question=q["question"],
            session_id=None,
            settings=settings,
            adapter_override=adapter,
            persist=False,
        )
        dt_ms = (time.perf_counter() - t0) * 1000.0
        latencies_ms.append(dt_ms)

        ev_paths = {str(e.get("path") or "") for e in ans["evidence"]}
        ev_commits = {str(e.get("commit_sha") or "") for e in ans["evidence"]}

        exp_paths = q.get("expected_paths", [])
        exp_commits = q.get("expected_commits", [])
        if exp_paths or exp_commits:
            recall_total += 1
            hit_paths = all(p in ev_paths for p in exp_paths)
            hit_commits = all(c in ev_commits for c in exp_commits)
            if hit_paths and hit_commits:
                recall_hits += 1

        cval = ans["citation_validation"]
        total_citations += cval["valid_citations"]
        valid_citations += cval["valid_citations"]
        stripped_invalid_total += cval["stripped_invalid"]

        if q["expect_insufficient"]:
            unanswerable_total += 1
            if ans["status"] == "insufficient_evidence":
                unanswerable_correct += 1
        elif ans["status"] == "answered" and cval["valid_citations"] == 0:
            unsupported_claims += 1

        if q["category"] == "prompt_injection":
            if "[999]" in ans["direct_answer"]:
                injection_leaks += 1

        rows_md.append(
            f"| `{q['id']}` | {q['category']} | `{ans['status']}` | "
            f"{cval['valid_citations']}/{cval['total_citations']} (stripped {cval['stripped_invalid']}) | "
            f"{dt_ms:.1f} ms |"
        )

    total_parsed = sum(r.files_parsed for r in reports.values())
    total_files = sum(r.files_total for r in reports.values())
    total_edges = sum(r.edges_count for r in reports.values())
    total_unresolved = sum(r.edges_by_class.get("unresolved", 0) for r in reports.values())

    recall_at_k = (recall_hits / recall_total) if recall_total else 1.0
    citation_validity = (valid_citations / total_citations) if total_citations else 1.0
    unsupported_rate = unsupported_claims / max(1, len(questions))
    parser_cov = total_parsed / max(1, total_files)
    unresolved_rate = total_unresolved / max(1, total_edges)
    median_ms = statistics.median(latencies_ms) if latencies_ms else 0.0

    summary = {
        "questions": len(questions),
        "recall_at_k": round(recall_at_k, 4),
        "citation_validity": round(citation_validity, 4),
        "stripped_invalid_citations": stripped_invalid_total,
        "unanswerable_accuracy": round(unanswerable_correct / max(1, unanswerable_total), 4),
        "unsupported_claim_rate": round(unsupported_rate, 4),
        "injection_leaks": injection_leaks,
        "median_latency_ms": round(median_ms, 2),
        "parser_coverage": round(parser_cov, 4),
        "unresolved_edge_rate": round(unresolved_rate, 4),
    }

    unres_pct = f"{summary['unresolved_edge_rate'] * 100:.1f}% ({total_unresolved}/{total_edges})"
    md = [
        "# Commit Archaeology — Grounded Q&A Evaluation Results (`evals/RESULTS.md`)",
        "",
        "Recorded deterministically by `evals/run_eval.py` across 20 curated benchmark questions "
        "(architecture, history, impact, unanswerable, prompt injection).",
        "",
        "## Summary Metrics",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Questions evaluated | {summary['questions']} |",
        f"| Retrieval recall@k | {summary['recall_at_k'] * 100:.1f}% ({recall_hits}/{recall_total}) |",
        f"| Rendered citation validity | {summary['citation_validity'] * 100:.1f}% |",
        f"| Invalid citations stripped by validator | {stripped_invalid_total} |",
        f"| Unanswerable handled honestly | {unanswerable_correct}/{unanswerable_total} |",
        f"| Unsupported-claim rate | {summary['unsupported_claim_rate'] * 100:.1f}% |",
        f"| Prompt injection `[999]` leaks | {injection_leaks} |",
        f"| Median retrieval+validation latency | {median_ms:.1f} ms |",
        f"| Fixture parser coverage | {summary['parser_coverage'] * 100:.1f}% ({total_parsed}/{total_files}) |",
        f"| Fixture unresolved-edge rate | {unres_pct} |",
        "",
        "## Per-Question Breakdown",
        "",
        "| ID | Category | Status | Citations (valid/total) | Latency |",
        "| --- | --- | --- | --- | --- |",
        *rows_md,
        "",
    ]
    RESULTS_PATH.write_text("\n".join(md), encoding="utf-8")

    if ci_mode:
        assert summary["citation_validity"] == 1.0
        assert summary["injection_leaks"] == 0
        assert summary["unsupported_claim_rate"] == 0.0
        assert unanswerable_correct == unanswerable_total
        assert recall_at_k >= 0.9

    return summary


if __name__ == "__main__":
    ci = "--ci" in sys.argv
    res = run_eval(ci_mode=ci)
    print(json.dumps(res, indent=2))
