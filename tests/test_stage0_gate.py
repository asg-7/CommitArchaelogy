"""Stage 0 Gate-A verification tests."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"


def test_stage0_required_docs_exist() -> None:
    for doc in ["DECISIONS.md", "API_SPEC.md", "SCHEMA.sql", "SECURITY.md", "LIMITS.md"]:
        path = ROOT / doc
        assert path.exists(), f"Missing Stage 0 deliverable: {doc}"
        assert path.stat().st_size > 200


def test_decisions_pins_exact_parser_versions() -> None:
    text = (ROOT / "DECISIONS.md").read_text(encoding="utf-8")
    for pkg in [
        "tree-sitter==0.27.0",
        "tree-sitter-python==0.25.0",
        "tree-sitter-typescript==0.23.2",
        "tree-sitter-javascript==0.25.0",
    ]:
        assert pkg in text


def test_fixtures_manifests_match_git_log() -> None:
    for name in ["fixture_py_basic", "fixture_ts_basic", "fixture_broken_syntax"]:
        fdir = FIXTURES / name
        manifest = json.loads((fdir / "expected_manifest.json").read_text(encoding="utf-8"))
        head_sha = subprocess.check_output(
            ["git", "-C", str(fdir), "rev-parse", "HEAD"], text=True
        ).strip()
        assert manifest["head_sha"] == head_sha

        raw_log = subprocess.check_output(
            ["git", "-C", str(fdir), "log", "--all", "--format=%H|%s"], text=True
        ).strip().splitlines()
        expected_pairs = [(c["sha"], c["message"]) for c in manifest["expected_commits"]]
        actual_pairs = [tuple(line.split("|", 1)) for line in raw_log if line.strip()]
        assert actual_pairs == expected_pairs
