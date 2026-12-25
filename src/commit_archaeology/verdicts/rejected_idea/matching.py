"""Deterministic token and path matching for Rejected Idea Check."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .config import DEFAULT_CONFIG, RejectedIdeaConfig

_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9_\-\.]*", re.IGNORECASE)
_PATH_SPLIT_RE = re.compile(r"[/\\]+")


@dataclass(frozen=True)
class MatchScore:
    """Breakdown of deterministic similarity between an idea and a historical item."""

    title_overlap: float
    body_overlap: float
    path_overlap: float
    combined_score: float
    matched_tokens: tuple[str, ...]
    matched_paths: tuple[str, ...]

    @property
    def match_reason(self) -> str:
        parts: list[str] = []
        if self.matched_tokens:
            sample = ", ".join(self.matched_tokens[:5])
            parts.append(f"tokens: {sample}")
        if self.matched_paths:
            sample = ", ".join(self.matched_paths[:3])
            parts.append(f"paths: {sample}")
        if not parts:
            return f"score={self.combined_score:.2f}"
        return f"score={self.combined_score:.2f} ({'; '.join(parts)})"


def tokenize(text: str, config: RejectedIdeaConfig = DEFAULT_CONFIG) -> frozenset[str]:
    """Lowercase, split, and filter stopwords from text into a deterministic token set."""
    if not text:
        return frozenset()
    tokens: set[str] = set()
    for match in _TOKEN_RE.findall(text.lower()):
        # Split on underscores/hyphens/dots as well so snake_case and kebab-case match
        parts = re.split(r"[_\-\.]+", match)
        for part in [match, *parts]:
            if len(part) >= 2 and part not in config.stopwords:
                tokens.add(part)
    return frozenset(tokens)


def normalize_path(path: str) -> str:
    """Normalize a repository file path for comparison."""
    return "/".join(p for p in _PATH_SPLIT_RE.split(path.strip().lower()) if p and p != ".")


def token_overlap_ratio(query_tokens: frozenset[str], target_tokens: frozenset[str]) -> tuple[float, tuple[str, ...]]:
    """Return fraction of query_tokens present in target_tokens and sorted matched tokens."""
    if not query_tokens or not target_tokens:
        return 0.0, ()
    matched = tuple(sorted(query_tokens & target_tokens))
    return len(matched) / len(query_tokens), matched


def path_overlap_ratio(query_paths: list[str], target_paths: list[str]) -> tuple[float, tuple[str, ...]]:
    """Return fraction of query_paths matching target_paths (exact or suffix match)."""
    norm_q = [normalize_path(p) for p in query_paths if p and p.strip()]
    norm_t = [normalize_path(p) for p in target_paths if p and p.strip()]
    if not norm_q or not norm_t:
        return 0.0, ()
    matched: list[str] = []
    for qp in norm_q:
        if any(tp == qp or tp.endswith(f"/{qp}") or qp.endswith(f"/{tp}") for tp in norm_t):
            matched.append(qp)
    unique_matched = tuple(sorted(set(matched)))
    return len(unique_matched) / len(set(norm_q)), unique_matched


def score_candidate(
    idea_text: str,
    idea_paths: list[str],
    title: str,
    body: str | None = None,
    candidate_paths: list[str] | None = None,
    config: RejectedIdeaConfig = DEFAULT_CONFIG,
) -> MatchScore:
    """Compute deterministic similarity score between an idea and a PR/issue/commit."""
    q_tokens = tokenize(idea_text, config)
    t_tokens = tokenize(title, config)
    b_tokens = tokenize(body or "", config)

    title_ratio, title_matched = token_overlap_ratio(q_tokens, t_tokens)
    body_ratio, body_matched = token_overlap_ratio(q_tokens, b_tokens)
    p_ratio, p_matched = path_overlap_ratio(idea_paths, candidate_paths or [])

    all_matched = tuple(sorted(set(title_matched) | set(body_matched)))

    if idea_paths and (candidate_paths or []):
        combined = (
            config.title_token_weight * title_ratio
            + config.body_token_weight * body_ratio
            + config.path_overlap_weight * p_ratio
        )
    else:
        # Redistribute path weight proportionally when no paths are provided
        text_weight = config.title_token_weight + config.body_token_weight
        if text_weight > 0:
            t_w = config.title_token_weight / text_weight
            b_w = config.body_token_weight / text_weight
        else:
            t_w, b_w = 0.7, 0.3
        combined = t_w * title_ratio + b_w * body_ratio

    combined = round(min(1.0, max(0.0, combined)), 4)
    return MatchScore(
        title_overlap=round(title_ratio, 4),
        body_overlap=round(body_ratio, 4),
        path_overlap=round(p_ratio, 4),
        combined_score=combined,
        matched_tokens=all_matched,
        matched_paths=p_matched,
    )
