"""Human-readable summaries for Rejected Idea Check verdicts."""

from __future__ import annotations

from commit_archaeology.verdicts.base import Evidence


def build_summary(verdict: str, idea: str, evidence: list[Evidence]) -> str:
    """Generate a concise deterministic summary for the given verdict."""
    idea_preview = idea.strip().replace("\n", " ")
    if len(idea_preview) > 80:
        idea_preview = idea_preview[:77] + "..."

    count = len(evidence)
    if verdict == "REJECTED_BEFORE":
        top = evidence[0]
        return (
            f'Found {count} prior item(s) indicating "{idea_preview}" was rejected before. '
            f'Top match: {top.type} "{top.title}" ({top.state}).'
        )
    if verdict == "TRIED_AND_REVERTED":
        top = evidence[0]
        return (
            f'Found {count} prior item(s) indicating "{idea_preview}" was tried and reverted. '
            f'Top match: {top.type} "{top.title}" ({top.state}).'
        )
    if verdict == "PARTIAL_OVERLAP":
        top = evidence[0]
        return (
            f'Found {count} partially overlapping item(s) for "{idea_preview}". '
            f'Top match: {top.type} "{top.title}" ({top.state}).'
        )
    if verdict == "NO_EVIDENCE":
        return f'No prior rejections, reverts, or matching history found for "{idea_preview}".'
    if verdict == "INSUFFICIENT_DATA":
        return (
            f'Insufficient indexed PR, issue, or commit history to evaluate "{idea_preview}". '
            "Ingest pull requests, issues, and commit history first."
        )
    return f'Evaluated "{idea_preview}" with verdict {verdict}.'
