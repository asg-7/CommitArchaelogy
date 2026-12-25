"""Bounded context assembly & citation validation per §8."""

from __future__ import annotations

import re
from dataclasses import dataclass
from html import escape
from typing import Any

MAX_CONTEXT_TOKENS = 10_000
MAX_RECORDS_PER_SOURCE = 12

# Share allocations of MAX_CONTEXT_TOKENS per §8
SOURCE_BUDGETS = {
    "source": int(MAX_CONTEXT_TOKENS * 0.50),    # files & symbols (50%)
    "graph": int(MAX_CONTEXT_TOKENS * 0.20),     # dependency neighbourhood (20%)
    "commit": int(MAX_CONTEXT_TOKENS * 0.20),    # commits & diffs (20%)
    "docs": int(MAX_CONTEXT_TOKENS * 0.10),      # docstrings & comments (10%)
}

CITATION_TOKEN_RE = re.compile(r"\[(\d+)\]")


def estimate_tokens(text: str) -> int:
    return max(1, (len(text) + 3) // 4)


@dataclass(frozen=True)
class ContextAssemblyResult:
    selected_records: list[dict[str, Any]]
    prompt_block: str
    estimated_tokens: int
    dropped_count: int


def _bucket_for_record(rec: dict[str, Any]) -> str:
    rtype = str(rec.get("record_type", "file"))
    if rtype in ("file", "symbol"):
        return "source"
    if rtype == "edge":
        return "graph"
    if rtype == "commit":
        return "commit"
    return "docs"


def _format_untrusted_record(rec: dict[str, Any], index: int) -> str:
    snippet = str(rec.get("snippet") or "").strip()
    path = str(rec.get("path") or "")
    loc = f"{path}:{rec['line_start']}" if path and rec.get("line_start") else path or rec.get("commit_sha", "")
    snippet = escape(snippet, quote=False)
    loc = escape(str(loc), quote=True)
    record_type = escape(str(rec["record_type"]), quote=True)
    record_id = escape(str(rec["record_id"]), quote=True)
    return (
        f'<untrusted_repo_data citation_index="{index}" '
        f'record_type="{record_type}" record_id="{record_id}" loc="{loc}">\n'
        f"{snippet}\n"
        "</untrusted_repo_data>"
    )


def assemble_bounded_context(
    ranked_records: list[dict[str, Any]],
    max_tokens: int = MAX_CONTEXT_TOKENS,
    max_per_source: int = MAX_RECORDS_PER_SOURCE,
) -> ContextAssemblyResult:
    """Assemble bounded context dropping whole lowest-ranked records when over budget (never fragments)."""
    per_bucket_cap = {
        "source": int(max_tokens * 0.50),
        "graph": int(max_tokens * 0.20),
        "commit": int(max_tokens * 0.20),
        "docs": int(max_tokens * 0.10),
    }
    bucket_counts: dict[str, int] = {"source": 0, "graph": 0, "commit": 0, "docs": 0}
    bucket_tokens: dict[str, int] = {"source": 0, "graph": 0, "commit": 0, "docs": 0}

    selected: list[dict[str, Any]] = []
    blocks: list[str] = []
    total_tokens = 0
    dropped = 0

    for rec in ranked_records:
        bucket = _bucket_for_record(rec)
        if bucket_counts[bucket] >= max_per_source:
            dropped += 1
            continue

        cand_idx = len(selected) + 1
        block = _format_untrusted_record(rec, cand_idx)
        toks = estimate_tokens(block)

        if bucket_tokens[bucket] + toks > per_bucket_cap[bucket] or total_tokens + toks > max_tokens:
            dropped += 1
            continue

        rec_copy = dict(rec)
        rec_copy["citation_index"] = cand_idx
        selected.append(rec_copy)
        blocks.append(block)
        bucket_counts[bucket] += 1
        bucket_tokens[bucket] += toks
        total_tokens += toks

    return ContextAssemblyResult(
        selected_records=selected,
        prompt_block="\n\n".join(blocks),
        estimated_tokens=total_tokens,
        dropped_count=dropped,
    )


@dataclass(frozen=True)
class CitationValidationReport:
    cleaned_text: str
    valid_indices: list[int]
    total_citations: int
    valid_citations: int
    stripped_invalid: int


def validate_citations(model_text: str, retrieved_records: list[dict[str, Any]]) -> CitationValidationReport:
    """Ensure every rendered [N] token resolves to an actual retrieved record ID."""
    valid_set = {int(r["citation_index"]) for r in retrieved_records if "citation_index" in r}
    total = 0
    valid = 0
    stripped = 0
    seen_valid: list[int] = []

    def _replace(match: re.Match[str]) -> str:
        nonlocal total, valid, stripped
        total += 1
        num = int(match.group(1))
        if num in valid_set:
            valid += 1
            if num not in seen_valid:
                seen_valid.append(num)
            return f"[{num}]"
        stripped += 1
        return ""

    cleaned = CITATION_TOKEN_RE.sub(_replace, model_text)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip()
    return CitationValidationReport(
        cleaned_text=cleaned,
        valid_indices=seen_valid,
        total_citations=total,
        valid_citations=valid,
        stripped_invalid=stripped,
    )
