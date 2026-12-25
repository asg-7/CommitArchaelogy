"""Repo Liveness signal definitions and extraction helpers."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from statistics import median
from typing import Any

from .bots import is_bot_author


def parse_iso_datetime(value: str | datetime | None) -> datetime | None:
    """Parse an ISO-8601 timestamp or datetime into a timezone-aware UTC datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    text = str(value).strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


def _days_since(dt: datetime | None, now: datetime) -> float | None:
    if dt is None:
        return None
    return max(0.0, (now - dt).total_seconds() / 86400.0)


@dataclass(frozen=True)
class LivenessSignals:
    """Structured Repo Liveness signals per VERDICTS.md §2."""

    last_human_commit: str | None = None
    last_merged_pr: str | None = None
    last_release: str | None = None
    open_issues: int = 0
    open_prs: int = 0
    median_first_response_days: float | None = None
    distinct_contributors_180d: int = 0
    archived: bool = False

    # Derived recency helpers (populated when `now` is known)
    last_human_commit_days: float | None = None
    last_merged_pr_days: float | None = None
    last_release_days: float | None = None
    total_commits_seen: int = 0
    bot_commits_filtered: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "last_human_commit": self.last_human_commit,
            "last_merged_pr": self.last_merged_pr,
            "last_release": self.last_release,
            "open_issues": self.open_issues,
            "open_prs": self.open_prs,
            "median_first_response_days": self.median_first_response_days,
            "distinct_contributors_180d": self.distinct_contributors_180d,
            "archived": self.archived,
            "last_human_commit_days": self.last_human_commit_days,
            "last_merged_pr_days": self.last_merged_pr_days,
            "last_release_days": self.last_release_days,
            "total_commits_seen": self.total_commits_seen,
            "bot_commits_filtered": self.bot_commits_filtered,
        }


def extract_signals(
    *,
    commits: Iterable[Mapping[str, Any]] = (),
    pull_requests: Iterable[Mapping[str, Any]] = (),
    issues: Iterable[Mapping[str, Any]] = (),
    releases: Iterable[Mapping[str, Any]] = (),
    comments: Iterable[Mapping[str, Any]] = (),
    archived: bool = False,
    now: datetime | None = None,
    contributor_window_days: int = 180,
) -> LivenessSignals:
    """Compute Repo Liveness signals from raw repository records."""
    ref_now = now if now is not None else datetime.now(UTC)
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=UTC)
    window_start = ref_now - timedelta(days=contributor_window_days)

    total_commits = 0
    bot_commits = 0
    last_human_commit_dt: datetime | None = None
    contributors_180d: set[str] = set()

    for c in commits:
        total_commits += 1
        author_name = c.get("author_name") or c.get("author")
        author_email = c.get("author_email") or c.get("email")
        author_login = c.get("author_login") or c.get("login")
        if is_bot_author(name=author_name, email=author_email, login=author_login):
            bot_commits += 1
            continue
        dt = parse_iso_datetime(c.get("committed_at") or c.get("authored_at") or c.get("date"))
        if dt is not None:
            if last_human_commit_dt is None or dt > last_human_commit_dt:
                last_human_commit_dt = dt
            if dt >= window_start:
                identity = (author_login or author_email or author_name or "").strip().lower()
                if identity:
                    contributors_180d.add(identity)

    open_prs = 0
    last_merged_pr_dt: datetime | None = None
    pr_created_by_number: dict[int, tuple[datetime, str]] = {}

    for pr in pull_requests:
        state = str(pr.get("state") or "").lower()
        author_login = pr.get("author_login") or pr.get("login")
        if state == "open":
            open_prs += 1
        if pr.get("merged"):
            merged_dt = parse_iso_datetime(pr.get("merged_at"))
            if merged_dt is not None and (last_merged_pr_dt is None or merged_dt > last_merged_pr_dt):
                last_merged_pr_dt = merged_dt
            if merged_dt is not None and merged_dt >= window_start and not is_bot_login_safe(author_login):
                contributors_180d.add(str(author_login).strip().lower())
        num = pr.get("number")
        created_dt = parse_iso_datetime(pr.get("created_at"))
        if isinstance(num, int) and created_dt is not None:
            pr_created_by_number[num] = (created_dt, str(author_login or "").strip().lower())

    open_issues = 0
    issue_created_by_number: dict[int, tuple[datetime, str]] = {}
    for iss in issues:
        state = str(iss.get("state") or "").lower()
        if state == "open":
            open_issues += 1
        num = iss.get("number")
        created_dt = parse_iso_datetime(iss.get("created_at"))
        author_login = str(iss.get("author_login") or iss.get("login") or "").strip().lower()
        if isinstance(num, int) and created_dt is not None:
            issue_created_by_number[num] = (created_dt, author_login)

    # First human non-author response time per issue / PR
    first_response_by_item: dict[tuple[str, int], float] = {}
    for cm in comments:
        parent_type = str(cm.get("parent_type") or "").lower()
        parent_num = cm.get("parent_number")
        if not isinstance(parent_num, int) or parent_type not in ("issue", "pull_request"):
            continue
        author_login = str(cm.get("author_login") or cm.get("login") or "").strip().lower()
        if is_bot_author(login=author_login):
            continue
        cm_dt = parse_iso_datetime(cm.get("created_at"))
        if cm_dt is None:
            continue
        parent_info = (
            issue_created_by_number.get(parent_num)
            if parent_type == "issue"
            else pr_created_by_number.get(parent_num)
        )
        if parent_info is None:
            continue
        parent_created, parent_author = parent_info
        if parent_author and author_login == parent_author:
            continue
        delta_days = (cm_dt - parent_created).total_seconds() / 86400.0
        if delta_days < 0:
            continue
        key = (parent_type, parent_num)
        if key not in first_response_by_item or delta_days < first_response_by_item[key]:
            first_response_by_item[key] = delta_days

    median_first_response = (
        round(float(median(first_response_by_item.values())), 2)
        if first_response_by_item
        else None
    )

    last_release_dt: datetime | None = None
    for rel in releases:
        rel_dt = parse_iso_datetime(rel.get("published_at") or rel.get("created_at"))
        if rel_dt is not None and (last_release_dt is None or rel_dt > last_release_dt):
            last_release_dt = rel_dt

    return LivenessSignals(
        last_human_commit=last_human_commit_dt.isoformat() if last_human_commit_dt else None,
        last_merged_pr=last_merged_pr_dt.isoformat() if last_merged_pr_dt else None,
        last_release=last_release_dt.isoformat() if last_release_dt else None,
        open_issues=open_issues,
        open_prs=open_prs,
        median_first_response_days=median_first_response,
        distinct_contributors_180d=len(contributors_180d),
        archived=bool(archived),
        last_human_commit_days=round(_days_since(last_human_commit_dt, ref_now) or 0.0, 1)
        if last_human_commit_dt
        else None,
        last_merged_pr_days=round(_days_since(last_merged_pr_dt, ref_now) or 0.0, 1)
        if last_merged_pr_dt
        else None,
        last_release_days=round(_days_since(last_release_dt, ref_now) or 0.0, 1)
        if last_release_dt
        else None,
        total_commits_seen=total_commits,
        bot_commits_filtered=bot_commits,
    )


def is_bot_login_safe(login: Any) -> bool:
    if not login:
        return True
    return is_bot_author(login=str(login))
