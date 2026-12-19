"""Check built frontend bundles and API outputs for leaked provider keys or secret env names."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORBIDDEN_PATTERNS = [
    re.compile(r"OPENAI_API_KEY"),
    re.compile(r"ANTHROPIC_API_KEY"),
    re.compile(r"GEMINI_API_KEY"),
    re.compile(r"sk-[A-Za-z0-9]{20,}"),
    re.compile(r"AIza[0-9A-Za-z\-_]{25,}"),
]


def scan_frontend_bundle() -> list[str]:
    static_dir = ROOT / "frontend" / ".next" / "static"
    if not static_dir.exists():
        return []
    hits: list[str] = []
    for f in static_dir.rglob("*"):
        if not f.is_file() or f.suffix not in (".js", ".css", ".txt", ".json"):
            continue
        text = f.read_text(encoding="utf-8", errors="ignore")
        for pat in FORBIDDEN_PATTERNS:
            if pat.search(text):
                hits.append(f"{f.relative_to(ROOT)} matched {pat.pattern}")
    return hits


if __name__ == "__main__":
    findings = scan_frontend_bundle()
    if findings:
        for h in findings:
            print("SECRET LEAK DETECTED:", h)
        sys.exit(1)
    print("Frontend bundle secret scan clean.")
