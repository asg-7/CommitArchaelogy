"""Rejected Idea Check verdict package (VERDICTS.md section 1)."""

from __future__ import annotations

from .config import DEFAULT_CONFIG, RejectedIdeaConfig
from .engine import RejectedIdeaEngine, RejectedIdeaRequest
from .matching import MatchScore, score_candidate, tokenize
from .rejection import RejectionClassification, classify_commit, classify_issue, classify_pr
from .summaries import build_summary

__all__ = [
    "DEFAULT_CONFIG",
    "MatchScore",
    "RejectedIdeaConfig",
    "RejectedIdeaEngine",
    "RejectedIdeaRequest",
    "RejectionClassification",
    "build_summary",
    "classify_commit",
    "classify_issue",
    "classify_pr",
    "score_candidate",
    "tokenize",
]
