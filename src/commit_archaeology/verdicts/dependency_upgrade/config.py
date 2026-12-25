from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

VerdictType = Literal["KNOWN_LANDMINE", "RISKY", "SAFE_TO_TRY", "INSUFFICIENT_HISTORY"]

@dataclass(frozen=True)
class DependencyVerdict:
    verdict: VerdictType
    confidence: Literal["high", "medium", "low"]
    summary: str
    affected_packages: list[str]
    history_matches: list[str]
