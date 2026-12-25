"""Rejection classification for closed PRs, issues, and comments."""

from __future__ import annotations

import re
from dataclasses import dataclass

_REJECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("wontfix", re.compile(r"\bwon'?t\s*fix\b|\bnot\s+planned\b|\bwill\s+not\s+fix\b", re.IGNORECASE)),
    ("rejected", re.compile(r"\breject(?:ed|ing)?\b|\bdecline(?:d|s)?\b|\bnack\b", re.IGNORECASE)),
    ("out_of_scope", re.compile(r"\bout\s+of\s+scope\b|\bnot\s+a\s+goal\b|\bnon-?goal\b", re.IGNORECASE)),
    ("too_complex", re.compile(r"\btoo\s+complex\b|\bmaintenance\s+burden\b|\bnot\s+worth\b", re.IGNORECASE)),
    ("superseded", re.compile(r"\bsuperseded\b|\breplaced\s+by\b|\bduplicate\s+of\b", re.IGNORECASE)),
    (
        "closed_unmerged",
        re.compile(r"\bclosing\s+without\s+merg|\bclosing\s+this\b|\bcannot\s+accept\b", re.IGNORECASE),
    ),
)

_REVERT_PATTERN = re.compile(r"\brevert(?:ed|s|ing)?\b|\broll(?:ed)?\s*back\b", re.IGNORECASE)


@dataclass(frozen=True)
class RejectionClassification:
    """Result of classifying whether an item represents a rejection or revert."""

    is_rejected: bool
    is_reverted: bool
    reason: str
    snippet: str
    snippet_source: str


def extract_snippet(text: str, pattern: re.Pattern[str], max_len: int = 220) -> str:
    """Extract a concise snippet around the first regex match."""
    cleaned = " ".join(text.split())
    match = pattern.search(cleaned)
    if not match:
        return cleaned[:max_len]
    start = max(0, match.start() - 60)
    end = min(len(cleaned), match.end() + 120)
    snippet = cleaned[start:end]
    if start > 0:
        snippet = "..." + snippet
    if end < len(cleaned):
        snippet = snippet + "..."
    return snippet


def classify_pr(
    *,
    title: str,
    body: str | None,
    state: str,
    merged: bool,
    closed_reason: str | None = None,
    comments: list[str] | None = None,
    is_in_revert_table: bool = False,
) -> RejectionClassification:
    """Classify a pull request as rejected, reverted, or neither."""
    if is_in_revert_table or _REVERT_PATTERN.search(title):
        source = "title" if _REVERT_PATTERN.search(title) else "commit_revert"
        return RejectionClassification(
            is_rejected=False,
            is_reverted=True,
            reason="reverted",
            snippet=extract_snippet(title, _REVERT_PATTERN) if source == "title" else title[:220],
            snippet_source=source,
        )

    if merged:
        return RejectionClassification(
            is_rejected=False,
            is_reverted=False,
            reason="merged",
            snippet=(body or title)[:220],
            snippet_source="title",
        )

    if state.lower() != "closed":
        return RejectionClassification(
            is_rejected=False,
            is_reverted=False,
            reason="open",
            snippet=(body or title)[:220],
            snippet_source="title",
        )

    # Check closed_reason explicitly
    if closed_reason and closed_reason.lower() in {"not_planned", "wontfix", "rejected"}:
        return RejectionClassification(
            is_rejected=True,
            is_reverted=False,
            reason=closed_reason.lower(),
            snippet=f"Closed with reason: {closed_reason}",
            snippet_source="closed_reason",
        )

    # Check title, body, and comments for rejection signals
    sources: list[tuple[str, str]] = [("title", title)]
    if body:
        sources.append(("body", body))
    for comment in comments or []:
        if comment:
            sources.append(("comment", comment))

    for source_name, text in sources:
        for reason, pattern in _REJECTION_PATTERNS:
            if pattern.search(text):
                return RejectionClassification(
                    is_rejected=True,
                    is_reverted=False,
                    reason=reason,
                    snippet=extract_snippet(text, pattern),
                    snippet_source=source_name,
                )

    # Closed and unmerged PR without explicit text is a weak rejection signal
    return RejectionClassification(
        is_rejected=True,
        is_reverted=False,
        reason="closed_unmerged",
        snippet=(body or title)[:220],
        snippet_source="state",
    )


def classify_issue(
    *,
    title: str,
    body: str | None,
    state: str,
    comments: list[str] | None = None,
) -> RejectionClassification:
    """Classify an issue as rejected (e.g. wontfix/out of scope) or not."""
    if state.lower() != "closed":
        return RejectionClassification(
            is_rejected=False,
            is_reverted=False,
            reason="open",
            snippet=(body or title)[:220],
            snippet_source="title",
        )

    sources: list[tuple[str, str]] = [("title", title)]
    if body:
        sources.append(("body", body))
    for comment in comments or []:
        if comment:
            sources.append(("comment", comment))

    for source_name, text in sources:
        for reason, pattern in _REJECTION_PATTERNS:
            if pattern.search(text):
                return RejectionClassification(
                    is_rejected=True,
                    is_reverted=False,
                    reason=reason,
                    snippet=extract_snippet(text, pattern),
                    snippet_source=source_name,
                )

    return RejectionClassification(
        is_rejected=False,
        is_reverted=False,
        reason="closed",
        snippet=(body or title)[:220],
        snippet_source="state",
    )


def classify_commit(*, message: str, is_in_revert_table: bool = False) -> RejectionClassification:
    """Classify a commit as reverted if present in commit_revert or message indicates revert."""
    if is_in_revert_table or _REVERT_PATTERN.search(message):
        source = "commit_revert" if is_in_revert_table else "message"
        return RejectionClassification(
            is_rejected=False,
            is_reverted=True,
            reason="reverted",
            snippet=extract_snippet(message, _REVERT_PATTERN) if not is_in_revert_table else message[:220],
            snippet_source=source,
        )
    return RejectionClassification(
        is_rejected=False,
        is_reverted=False,
        reason="normal",
        snippet=message[:220],
        snippet_source="message",
    )
