"""Configuration constants and thresholds for the Rejected Idea Check verdict."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class RejectedIdeaConfig:
    """Deterministic thresholds and weights for Rejected Idea Check scoring."""

    # Minimum token overlap ratio to consider a candidate relevant
    min_token_overlap: float = 0.25
    # Minimum combined score to include a candidate as evidence
    min_candidate_score: float = 0.30
    # Score threshold for strong match (e.g. REJECTED_BEFORE / TRIED_AND_REVERTED)
    strong_match_score: float = 0.50
    # Score threshold for partial overlap
    partial_overlap_score: float = 0.30

    # Weights for combined match score
    title_token_weight: float = 0.50
    body_token_weight: float = 0.20
    path_overlap_weight: float = 0.30

    # Maximum evidence items returned
    max_evidence: int = 10
    # Minimum number of PRs/issues/commits required before returning NO_EVIDENCE
    # instead of INSUFFICIENT_DATA
    min_history_items: int = 1

    # Stopwords excluded from token matching
    stopwords: frozenset[str] = field(
        default_factory=lambda: frozenset(
            {
                "a",
                "an",
                "the",
                "and",
                "or",
                "but",
                "in",
                "on",
                "at",
                "to",
                "for",
                "of",
                "with",
                "by",
                "from",
                "as",
                "is",
                "was",
                "are",
                "were",
                "be",
                "been",
                "being",
                "have",
                "has",
                "had",
                "do",
                "does",
                "did",
                "will",
                "would",
                "could",
                "should",
                "may",
                "might",
                "must",
                "can",
                "this",
                "that",
                "these",
                "those",
                "it",
                "its",
                "we",
                "our",
                "you",
                "your",
                "they",
                "their",
                "not",
                "no",
                "so",
                "if",
                "then",
                "than",
                "when",
                "what",
                "which",
                "who",
                "how",
                "why",
                "all",
                "any",
                "each",
                "more",
                "most",
                "other",
                "into",
                "over",
                "after",
                "before",
                "about",
                "out",
                "up",
                "down",
                "add",
                "use",
                "using",
                "make",
                "support",
                "feature",
                "pr",
                "issue",
                "fix",
                "update",
                "change",
            }
        )
    )


DEFAULT_CONFIG = RejectedIdeaConfig()
