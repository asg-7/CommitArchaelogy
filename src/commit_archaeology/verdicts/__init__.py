from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, Protocol


@dataclass(frozen=True)
class Evidence:
    type: Literal["pull_request", "commit", "issue", "release", "comment"]
    url: str
    title: str
    date: str
    state: str
    snippet: str
    snippet_source: str
    match_reason: str


@dataclass(frozen=True)
class Verdict:
    verdict: str
    confidence: Literal["high", "medium", "low"]
    summary: str
    evidence: list[Evidence] = field(default_factory=list)
    caveats: list[str] = field(default_factory=list)
    snapshot_sha: str = ""
    computed_at: str = ""
    extra: dict[str, Any] = field(default_factory=dict)


class VerdictEngine(Protocol):
    def compute(self, repo_index: Any, request: Any) -> Verdict: ...
