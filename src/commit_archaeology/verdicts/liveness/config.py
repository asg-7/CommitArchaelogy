"""Configurable thresholds and constants for Repo Liveness verdicts."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class LivenessConfig:
    """Thresholds controlling ACTIVE / SLOWING / STALE / DEAD / INSUFFICIENT_DATA."""

    # Human commit recency windows (days)
    active_max_days: int = 30
    slowing_max_days: int = 90
    stale_max_days: int = 365

    # Merged PR recency windows (days)
    active_pr_max_days: int = 45
    slowing_pr_max_days: int = 120

    # Release recency (informational / supporting signal)
    active_release_max_days: int = 180

    # Minimum contributor count over the lookback window to boost ACTIVE confidence
    contributor_window_days: int = 180
    min_active_contributors: int = 2

    # First-response SLA thresholds (days)
    fast_response_max_days: float = 7.0
    slow_response_min_days: float = 30.0

    # Minimum total data points needed before refusing to emit a verdict
    min_total_activity_signals: int = 1


DEFAULT_CONFIG = LivenessConfig()
