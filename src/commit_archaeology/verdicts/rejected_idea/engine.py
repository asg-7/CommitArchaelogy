"""Rejected Idea Check verdict engine (VERDICTS.md §1)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

from commit_archaeology.verdicts.base import Evidence, Verdict

from .config import DEFAULT_CONFIG, RejectedIdeaConfig
from .matching import score_candidate
from .rejection import classify_commit, classify_issue, classify_pr
from .summaries import build_summary

RejectedIdeaVerdictName = Literal[
    "REJECTED_BEFORE",
    "TRIED_AND_REVERTED",
    "PARTIAL_OVERLAP",
    "NO_EVIDENCE",
    "INSUFFICIENT_DATA",
]


@dataclass(frozen=True)
class RejectedIdeaRequest:
    """Input for the Rejected Idea Check verdict."""

    idea: str
    paths: list[str] = field(default_factory=list)
    repo_id: str | None = None
    snapshot_sha: str | None = None


@dataclass(frozen=True)
class _ScoredItem:
    score: float
    is_rejected: bool
    is_reverted: bool
    evidence: Evidence


def _load_reverted_shas(conn: Any, repo_id: Any) -> set[str]:
    """Load reverted commit SHAs from commit_revert, reusing revert.detect_reverts if available."""
    reverted: set[str] = set()
    try:
        from commit_archaeology.verdicts.revert import detect_reverts  # type: ignore[import-not-found]

        pairs = detect_reverts(repo_id, conn)
        for _revert_sha, reverted_sha in pairs:
            reverted.add(str(reverted_sha))
    except Exception:
        pass

    try:
        rows = conn.execute(
            "SELECT revert_sha, reverted_sha FROM commit_revert WHERE repo_id = %s",
            (repo_id,),
        ).fetchall()
        for row in rows:
            reverted.add(str(row["reverted_sha"]))
            reverted.add(str(row["revert_sha"]))
    except Exception:
        pass

    return reverted


def _confidence_for(verdict: str, top_score: float, count: int) -> Literal["high", "medium", "low"]:
    if verdict in ("REJECTED_BEFORE", "TRIED_AND_REVERTED"):
        if top_score >= 0.70 or count >= 2:
            return "high"
        return "medium"
    if verdict == "PARTIAL_OVERLAP":
        return "medium" if top_score >= 0.45 else "low"
    if verdict == "NO_EVIDENCE":
        return "medium"
    return "low"


class RejectedIdeaEngine:
    """Deterministic engine for evaluating whether an idea was rejected or reverted before."""

    def __init__(self, config: RejectedIdeaConfig = DEFAULT_CONFIG) -> None:
        self.config = config

    def compute(self, repo_index: Any, request: RejectedIdeaRequest) -> Verdict:
        """Compute verdict from an in-memory repo_index dict or a DB connection dict."""
        if isinstance(repo_index, dict) and "conn" in repo_index and "repo_id" in repo_index:
            return self.compute_from_db(
                repo_index["conn"],
                repo_index["repo_id"],
                request,
                snapshot_sha=str(repo_index.get("snapshot_sha", "")),
                repo_url=str(repo_index.get("repo_url", "")),
            )

        data = repo_index if isinstance(repo_index, dict) else {}
        pull_requests: list[dict[str, Any]] = list(data.get("pull_requests", []))
        issues: list[dict[str, Any]] = list(data.get("issues", []))
        commits: list[dict[str, Any]] = list(data.get("commits", []))
        reverted_shas: set[str] = set(str(s) for s in data.get("reverted_shas", set()))
        snapshot_sha = str(data.get("snapshot_sha", request.snapshot_sha or ""))
        repo_url = str(data.get("repo_url", "")).rstrip("/")
        caveats: list[str] = list(data.get("caveats", []))

        return self._evaluate(
            request=request,
            pull_requests=pull_requests,
            issues=issues,
            commits=commits,
            reverted_shas=reverted_shas,
            snapshot_sha=snapshot_sha,
            repo_url=repo_url,
            caveats=caveats,
        )

    def compute_from_db(
        self,
        conn: Any,
        repo_id: Any,
        request: RejectedIdeaRequest,
        *,
        snapshot_sha: str = "",
        repo_url: str = "",
    ) -> Verdict:
        """Query PostgreSQL tables and compute the Rejected Idea Check verdict."""
        caveats: list[str] = []
        reverted_shas = _load_reverted_shas(conn, repo_id)

        pull_requests: list[dict[str, Any]] = []
        issues: list[dict[str, Any]] = []
        commits: list[dict[str, Any]] = []

        try:
            pr_rows = conn.execute(
                """
                SELECT id, number, title, body, state, merged, merged_at, closed_at, closed_reason, created_at
                FROM pull_request
                WHERE repo_id = %s
                ORDER BY created_at DESC
                LIMIT 500
                """,
                (repo_id,),
            ).fetchall()
            pr_ids = [r["id"] for r in pr_rows]
            pr_files_map: dict[Any, list[str]] = {}
            pr_commits_map: dict[Any, list[str]] = {}
            if pr_ids:
                for pf in conn.execute(
                    "SELECT pr_id, path FROM pr_file WHERE pr_id = ANY(%s)",
                    (pr_ids,),
                ).fetchall():
                    pr_files_map.setdefault(pf["pr_id"], []).append(str(pf["path"]))
                for pc in conn.execute(
                    "SELECT pr_id, commit_sha FROM pr_commit WHERE pr_id = ANY(%s)",
                    (pr_ids,),
                ).fetchall():
                    pr_commits_map.setdefault(pc["pr_id"], []).append(str(pc["commit_sha"]))

            pr_comments_map: dict[int, list[str]] = {}
            for cm in conn.execute(
                "SELECT parent_number, body FROM comment WHERE repo_id = %s AND parent_type = 'pull_request'",
                (repo_id,),
            ).fetchall():
                pr_comments_map.setdefault(int(cm["parent_number"]), []).append(str(cm["body"]))

            for r in pr_rows:
                num = int(r["number"])
                pull_requests.append(
                    {
                        "number": num,
                        "title": r["title"],
                        "body": r["body"] or "",
                        "state": r["state"],
                        "merged": bool(r["merged"]),
                        "closed_reason": r["closed_reason"],
                        "date": (r["closed_at"] or r["merged_at"] or r["created_at"]).isoformat()
                        if (r["closed_at"] or r["merged_at"] or r["created_at"])
                        else "",
                        "files": pr_files_map.get(r["id"], []),
                        "commits": pr_commits_map.get(r["id"], []),
                        "comments": pr_comments_map.get(num, []),
                    }
                )
        except Exception:
            caveats.append("Pull request history table unavailable or not yet ingested.")

        try:
            issue_rows = conn.execute(
                """
                SELECT number, title, body, state, created_at, closed_at
                FROM issue
                WHERE repo_id = %s
                ORDER BY created_at DESC
                LIMIT 500
                """,
                (repo_id,),
            ).fetchall()
            issue_comments_map: dict[int, list[str]] = {}
            for cm in conn.execute(
                "SELECT parent_number, body FROM comment WHERE repo_id = %s AND parent_type = 'issue'",
                (repo_id,),
            ).fetchall():
                issue_comments_map.setdefault(int(cm["parent_number"]), []).append(str(cm["body"]))

            for r in issue_rows:
                num = int(r["number"])
                issues.append(
                    {
                        "number": num,
                        "title": r["title"],
                        "body": r["body"] or "",
                        "state": r["state"],
                        "date": (r["closed_at"] or r["created_at"]).isoformat()
                        if (r["closed_at"] or r["created_at"])
                        else "",
                        "comments": issue_comments_map.get(num, []),
                    }
                )
        except Exception:
            caveats.append("Issue history table unavailable or not yet ingested.")

        try:
            if snapshot_sha:
                snap = conn.execute(
                    "SELECT id FROM repository_snapshots WHERE repository_id = %s AND commit_sha = %s LIMIT 1",
                    (repo_id, snapshot_sha),
                ).fetchone()
            else:
                snap = conn.execute(
                    """
                    SELECT id FROM repository_snapshots
                    WHERE repository_id = %s AND status IN ('ready', 'partial')
                    ORDER BY created_at DESC LIMIT 1
                    """,
                    (repo_id,),
                ).fetchone()
            if snap:
                commit_rows = conn.execute(
                    """
                    SELECT id, sha, message, authored_at
                    FROM commits
                    WHERE snapshot_id = %s
                    ORDER BY authored_at DESC
                    LIMIT 500
                    """,
                    (snap["id"],),
                ).fetchall()
                commit_ids = [r["id"] for r in commit_rows]
                commit_files_map: dict[Any, list[str]] = {}
                if commit_ids:
                    for cf in conn.execute(
                        "SELECT commit_id, path FROM commit_files WHERE commit_id = ANY(%s)",
                        (commit_ids,),
                    ).fetchall():
                        commit_files_map.setdefault(cf["commit_id"], []).append(str(cf["path"]))
                for r in commit_rows:
                    commits.append(
                        {
                            "sha": str(r["sha"]),
                            "message": str(r["message"] or ""),
                            "date": r["authored_at"].isoformat() if r["authored_at"] else "",
                            "files": commit_files_map.get(r["id"], []),
                        }
                    )
        except Exception:
            caveats.append("Commit history unavailable for this snapshot.")

        return self._evaluate(
            request=request,
            pull_requests=pull_requests,
            issues=issues,
            commits=commits,
            reverted_shas=reverted_shas,
            snapshot_sha=snapshot_sha,
            repo_url=repo_url.rstrip("/"),
            caveats=caveats,
        )

    def _evaluate(
        self,
        *,
        request: RejectedIdeaRequest,
        pull_requests: list[dict[str, Any]],
        issues: list[dict[str, Any]],
        commits: list[dict[str, Any]],
        reverted_shas: set[str],
        snapshot_sha: str,
        repo_url: str,
        caveats: list[str],
    ) -> Verdict:
        now_iso = datetime.now(UTC).isoformat()
        total_items = len(pull_requests) + len(issues) + len(commits)

        if total_items < self.config.min_history_items:
            summary = build_summary("INSUFFICIENT_DATA", request.idea, [])
            return Verdict(
                verdict="INSUFFICIENT_DATA",
                confidence="low",
                summary=summary,
                evidence=[],
                caveats=caveats or ["No indexed pull requests, issues, or commits available."],
                snapshot_sha=snapshot_sha,
                computed_at=now_iso,
            )

        scored: list[_ScoredItem] = []

        for pr in pull_requests:
            title = str(pr.get("title", ""))
            body = str(pr.get("body", "") or "")
            pr_files = [str(p) for p in pr.get("files", [])]
            pr_commits = [str(s) for s in pr.get("commits", [])]
            comments = [str(c) for c in pr.get("comments", [])]
            number = pr.get("number")
            url = str(pr.get("url") or (f"{repo_url}/pull/{number}" if repo_url and number is not None else ""))

            match = score_candidate(request.idea, request.paths, title, body, pr_files, self.config)
            if match.combined_score < self.config.min_candidate_score:
                continue

            is_in_revert = any(sha in reverted_shas for sha in pr_commits)
            cls = classify_pr(
                title=title,
                body=body,
                state=str(pr.get("state", "closed")),
                merged=bool(pr.get("merged", False)),
                closed_reason=pr.get("closed_reason"),
                comments=comments,
                is_in_revert_table=is_in_revert,
            )
            state_label = "merged" if pr.get("merged") else str(pr.get("state", "closed"))
            scored.append(
                _ScoredItem(
                    score=match.combined_score,
                    is_rejected=cls.is_rejected,
                    is_reverted=cls.is_reverted,
                    evidence=Evidence(
                        type="pull_request",
                        url=url,
                        title=title,
                        date=str(pr.get("date", "")),
                        state=state_label,
                        snippet=cls.snippet,
                        snippet_source=cls.snippet_source,
                        match_reason=match.match_reason,
                    ),
                )
            )

        for issue in issues:
            title = str(issue.get("title", ""))
            body = str(issue.get("body", "") or "")
            comments = [str(c) for c in issue.get("comments", [])]
            number = issue.get("number")
            url = str(issue.get("url") or (f"{repo_url}/issues/{number}" if repo_url and number is not None else ""))

            match = score_candidate(request.idea, request.paths, title, body, [], self.config)
            if match.combined_score < self.config.min_candidate_score:
                continue

            cls = classify_issue(
                title=title,
                body=body,
                state=str(issue.get("state", "closed")),
                comments=comments,
            )
            scored.append(
                _ScoredItem(
                    score=match.combined_score,
                    is_rejected=cls.is_rejected,
                    is_reverted=False,
                    evidence=Evidence(
                        type="issue",
                        url=url,
                        title=title,
                        date=str(issue.get("date", "")),
                        state=str(issue.get("state", "closed")),
                        snippet=cls.snippet,
                        snippet_source=cls.snippet_source,
                        match_reason=match.match_reason,
                    ),
                )
            )

        for commit in commits:
            sha = str(commit.get("sha", ""))
            message = str(commit.get("message", ""))
            first_line = message.splitlines()[0] if message else sha[:8]
            c_files = [str(p) for p in commit.get("files", [])]
            url = str(commit.get("url") or (f"{repo_url}/commit/{sha}" if repo_url and sha else ""))

            match = score_candidate(request.idea, request.paths, first_line, message, c_files, self.config)
            if match.combined_score < self.config.min_candidate_score:
                continue

            is_in_revert = sha in reverted_shas
            cls = classify_commit(message=message, is_in_revert_table=is_in_revert)
            scored.append(
                _ScoredItem(
                    score=match.combined_score,
                    is_rejected=False,
                    is_reverted=cls.is_reverted,
                    evidence=Evidence(
                        type="commit",
                        url=url,
                        title=first_line,
                        date=str(commit.get("date", "")),
                        state="reverted" if cls.is_reverted else "committed",
                        snippet=cls.snippet,
                        snippet_source=cls.snippet_source,
                        match_reason=match.match_reason,
                    ),
                )
            )

        # Deterministic sort: reverted/rejected first, then highest score, then title
        scored.sort(
            key=lambda item: (
                -(1 if (item.is_reverted or item.is_rejected) else 0),
                -item.score,
                item.evidence.title.lower(),
            )
        )

        if not scored:
            summary = build_summary("NO_EVIDENCE", request.idea, [])
            return Verdict(
                verdict="NO_EVIDENCE",
                confidence=_confidence_for("NO_EVIDENCE", 0.0, 0),
                summary=summary,
                evidence=[],
                caveats=caveats,
                snapshot_sha=snapshot_sha,
                computed_at=now_iso,
            )

        strong_reverted = [s for s in scored if s.is_reverted and s.score >= self.config.strong_match_score]
        strong_rejected = [s for s in scored if s.is_rejected and s.score >= self.config.strong_match_score]

        if strong_reverted:
            verdict_name: RejectedIdeaVerdictName = "TRIED_AND_REVERTED"
            top_score = strong_reverted[0].score
        elif strong_rejected:
            verdict_name = "REJECTED_BEFORE"
            top_score = strong_rejected[0].score
        else:
            verdict_name = "PARTIAL_OVERLAP"
            top_score = scored[0].score

        evidence = [item.evidence for item in scored[: self.config.max_evidence]]
        summary = build_summary(verdict_name, request.idea, evidence)
        return Verdict(
            verdict=verdict_name,
            confidence=_confidence_for(verdict_name, top_score, len(evidence)),
            summary=summary,
            evidence=evidence,
            caveats=caveats,
            snapshot_sha=snapshot_sha,
            computed_at=now_iso,
        )
