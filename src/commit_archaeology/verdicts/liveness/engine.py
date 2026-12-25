"""Repo Liveness verdict engine implementing VERDICTS.md §2."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal, Mapping

from commit_archaeology.verdicts.base import Evidence, Verdict

from .config import DEFAULT_CONFIG, LivenessConfig
from .signals import LivenessSignals, extract_signals

LivenessLabel = Literal["ACTIVE", "SLOWING", "STALE", "DEAD", "INSUFFICIENT_DATA"]


def evaluate_signals(
    signals: LivenessSignals,
    *,
    config: LivenessConfig = DEFAULT_CONFIG,
    repo_url: str = "",
    snapshot_sha: str = "",
    now: datetime | None = None,
) -> Verdict:
    """Apply deterministic verdict rules to extracted LivenessSignals."""
    ref_now = now if now is not None else datetime.now(timezone.utc)
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=timezone.utc)
    computed_at = ref_now.isoformat()

    evidence: list[Evidence] = []
    caveats: list[str] = []

    if signals.last_human_commit:
        evidence.append(
            Evidence(
                type="commit",
                url=repo_url,
                title=f"Last human commit ({signals.last_human_commit_days}d ago)",
                date=signals.last_human_commit,
                state="committed",
                snippet=f"Last non-bot commit was {signals.last_human_commit_days} days ago.",
                snippet_source="git_commits",
                match_reason="last_human_commit",
            )
        )
    if signals.last_merged_pr:
        evidence.append(
            Evidence(
                type="pull_request",
                url=repo_url,
                title=f"Last merged PR ({signals.last_merged_pr_days}d ago)",
                date=signals.last_merged_pr,
                state="merged",
                snippet=f"Last merged pull request was {signals.last_merged_pr_days} days ago.",
                snippet_source="pull_requests",
                match_reason="last_merged_pr",
            )
        )
    if signals.last_release:
        evidence.append(
            Evidence(
                type="release",
                url=repo_url,
                title=f"Last release ({signals.last_release_days}d ago)",
                date=signals.last_release,
                state="published",
                snippet=f"Last published release was {signals.last_release_days} days ago.",
                snippet_source="releases",
                match_reason="last_release",
            )
        )

    if signals.bot_commits_filtered > 0:
        caveats.append(
            f"Filtered {signals.bot_commits_filtered} bot commit(s) out of {signals.total_commits_seen} total."
        )

    # Rule 1: Archived repositories are always DEAD with high confidence.
    if signals.archived:
        caveats.append("Repository is marked archived on GitHub.")
        return Verdict(
            verdict="DEAD",
            confidence="high",
            summary="Repository is archived and no longer accepting changes.",
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=computed_at,
            extra={"signals": signals.to_dict()},
        )

    # Determine the freshest human activity age (commit or merged PR).
    activity_ages = [
        age
        for age in (signals.last_human_commit_days, signals.last_merged_pr_days)
        if age is not None
    ]
    if not activity_ages:
        if signals.last_release_days is not None:
            activity_ages.append(signals.last_release_days)

    # Rule 2: No human activity signals at all -> INSUFFICIENT_DATA.
    if not activity_ages:
        caveats.append("No human commits, merged PRs, or releases were available to assess liveness.")
        return Verdict(
            verdict="INSUFFICIENT_DATA",
            confidence="low",
            summary="Not enough repository activity data to determine liveness.",
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=computed_at,
            extra={"signals": signals.to_dict()},
        )

    freshest_days = min(activity_ages)

    # Rule 3: ACTIVE
    if (
        (signals.last_human_commit_days is not None and signals.last_human_commit_days <= config.active_max_days)
        or (signals.last_merged_pr_days is not None and signals.last_merged_pr_days <= config.active_pr_max_days)
    ):
        confidence: Literal["high", "medium", "low"] = (
            "high"
            if signals.distinct_contributors_180d >= config.min_active_contributors
            or (signals.last_merged_pr_days is not None and signals.last_merged_pr_days <= config.active_pr_max_days)
            else "medium"
        )
        return Verdict(
            verdict="ACTIVE",
            confidence=confidence,
            summary=(
                f"Repository is actively maintained (freshest human activity {freshest_days:.1f}d ago, "
                f"{signals.distinct_contributors_180d} contributor(s) in last {config.contributor_window_days}d)."
            ),
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=computed_at,
            extra={"signals": signals.to_dict()},
        )

    # Rule 4: SLOWING
    if (
        freshest_days <= config.slowing_max_days
        or (signals.last_merged_pr_days is not None and signals.last_merged_pr_days <= config.slowing_pr_max_days)
    ):
        confidence = "medium"
        if signals.median_first_response_days is not None and signals.median_first_response_days > config.slow_response_min_days:
            caveats.append(
                f"Median first response time is {signals.median_first_response_days:.1f} days."
            )
        return Verdict(
            verdict="SLOWING",
            confidence=confidence,
            summary=(
                f"Repository activity is slowing (freshest human activity {freshest_days:.1f}d ago, "
                f"{signals.distinct_contributors_180d} contributor(s) in last {config.contributor_window_days}d)."
            ),
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=computed_at,
            extra={"signals": signals.to_dict()},
        )

    # Rule 5: STALE
    if freshest_days <= config.stale_max_days:
        return Verdict(
            verdict="STALE",
            confidence="medium" if signals.last_human_commit_days is not None else "low",
            summary=f"Repository appears stale (freshest human activity {freshest_days:.1f}d ago).",
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=computed_at,
            extra={"signals": signals.to_dict()},
        )

    # Rule 6: DEAD (no human activity for > stale_max_days)
    return Verdict(
        verdict="DEAD",
        confidence="high" if signals.last_human_commit_days is not None else "medium",
        summary=f"Repository shows no human activity in the last {config.stale_max_days} days ({freshest_days:.1f}d ago).",
        evidence=evidence,
        caveats=caveats,
        snapshot_sha=snapshot_sha,
        computed_at=computed_at,
        extra={"signals": signals.to_dict()},
    )


class LivenessEngine:
    """VerdictEngine implementation for Repo Liveness (Feature 2)."""

    def __init__(self, config: LivenessConfig = DEFAULT_CONFIG) -> None:
        self.config = config

    def compute(self, repo_index: Any, request: Mapping[str, Any] | None = None) -> Verdict:
        req = request or {}
        if isinstance(repo_index, LivenessSignals):
            signals = repo_index
        elif isinstance(repo_index, Mapping):
            signals = extract_signals(
                commits=repo_index.get("commits", ()),
                pull_requests=repo_index.get("pull_requests", ()),
                issues=repo_index.get("issues", ()),
                releases=repo_index.get("releases", ()),
                comments=repo_index.get("comments", ()),
                archived=bool(repo_index.get("archived", False)),
                now=req.get("now") or repo_index.get("now"),
                contributor_window_days=self.config.contributor_window_days,
            )
        else:
            signals = LivenessSignals()

        return evaluate_signals(
            signals,
            config=self.config,
            repo_url=str(req.get("repo_url", "")),
            snapshot_sha=str(req.get("snapshot_sha", "")),
            now=req.get("now"),
        )
