"""Evaluation harness for Rejected Idea Check (target: >= 15/20)."""

from __future__ import annotations

import sys
from typing import Any

from commit_archaeology.verdicts.rejected_idea import RejectedIdeaEngine, RejectedIdeaRequest

CASES: list[dict[str, Any]] = [
    {
        "name": "rejected_pr_wontfix",
        "idea": "Add GraphQL API endpoint",
        "paths": ["src/api/graphql.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 12,
                    "title": "Add GraphQL API endpoint",
                    "body": "Declined: out of scope for v1.",
                    "state": "closed",
                    "merged": False,
                    "closed_reason": "not_planned",
                    "files": ["src/api/graphql.py"],
                    "commits": ["aaa111"],
                    "comments": [],
                }
            ]
        },
        "expected": "REJECTED_BEFORE",
    },
    {
        "name": "rejected_pr_too_complex",
        "idea": "Support custom plugin DSL",
        "paths": ["src/plugins/dsl.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 21,
                    "title": "Custom plugin DSL parser",
                    "body": "Closing: too complex and maintenance burden is too high.",
                    "state": "closed",
                    "merged": False,
                    "files": ["src/plugins/dsl.py"],
                    "commits": [],
                    "comments": [],
                }
            ]
        },
        "expected": "REJECTED_BEFORE",
    },
    {
        "name": "rejected_issue_wontfix",
        "idea": "Windows registry integration",
        "paths": [],
        "repo_index": {
            "issues": [
                {
                    "number": 44,
                    "title": "Windows registry integration",
                    "body": "This is wontfix because we only target POSIX.",
                    "state": "closed",
                    "comments": [],
                }
            ]
        },
        "expected": "REJECTED_BEFORE",
    },
    {
        "name": "rejected_pr_comment",
        "idea": "Replace SQLite with MongoDB",
        "paths": ["src/db.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 55,
                    "title": "Replace SQLite with MongoDB",
                    "body": "Initial draft.",
                    "state": "closed",
                    "merged": False,
                    "files": ["src/db.py"],
                    "commits": [],
                    "comments": ["We rejected this approach due to operational overhead."],
                }
            ]
        },
        "expected": "REJECTED_BEFORE",
    },
    {
        "name": "rejected_pr_out_of_scope",
        "idea": "Built-in telemetry dashboard",
        "paths": ["src/telemetry/ui.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 60,
                    "title": "Built-in telemetry dashboard",
                    "body": "Out of scope for this library.",
                    "state": "closed",
                    "merged": False,
                    "files": ["src/telemetry/ui.py"],
                    "commits": [],
                    "comments": [],
                }
            ]
        },
        "expected": "REJECTED_BEFORE",
    },
    {
        "name": "reverted_pr_title",
        "idea": "Async caching layer",
        "paths": ["src/cache.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 70,
                    "title": "Revert async caching layer",
                    "body": "Reverted due to race conditions.",
                    "state": "closed",
                    "merged": True,
                    "files": ["src/cache.py"],
                    "commits": ["bbb222"],
                    "comments": [],
                }
            ]
        },
        "expected": "TRIED_AND_REVERTED",
    },
    {
        "name": "reverted_commit_message",
        "idea": "Lazy module loader",
        "paths": ["src/loader.py"],
        "repo_index": {
            "commits": [
                {
                    "sha": "ccc333",
                    "message": "Revert lazy module loader\nBreaks circular imports.",
                    "files": ["src/loader.py"],
                }
            ]
        },
        "expected": "TRIED_AND_REVERTED",
    },
    {
        "name": "reverted_via_table",
        "idea": "Streaming JSON parser",
        "paths": ["src/json_stream.py"],
        "repo_index": {
            "commits": [
                {
                    "sha": "ddd444",
                    "message": "Add streaming JSON parser",
                    "files": ["src/json_stream.py"],
                }
            ],
            "reverted_shas": {"ddd444"},
        },
        "expected": "TRIED_AND_REVERTED",
    },
    {
        "name": "reverted_pr_via_table",
        "idea": "Background worker pool",
        "paths": ["src/worker.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 81,
                    "title": "Add background worker pool",
                    "body": "Uses multiprocessing.",
                    "state": "closed",
                    "merged": True,
                    "files": ["src/worker.py"],
                    "commits": ["eee555"],
                    "comments": [],
                }
            ],
            "reverted_shas": {"eee555"},
        },
        "expected": "TRIED_AND_REVERTED",
    },
    {
        "name": "reverted_rollback_commit",
        "idea": "Connection pooling refactor",
        "paths": ["src/pool.py"],
        "repo_index": {
            "commits": [
                {
                    "sha": "fff666",
                    "message": "Rollback connection pooling refactor",
                    "files": ["src/pool.py"],
                }
            ]
        },
        "expected": "TRIED_AND_REVERTED",
    },
    {
        "name": "partial_overlap_title",
        "idea": "Add OAuth2 SSO login with SAML fallback",
        "paths": [],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 90,
                    "title": "Add OAuth2 login button",
                    "body": "Basic OAuth2 flow.",
                    "state": "closed",
                    "merged": True,
                    "files": ["src/auth/oauth.py"],
                    "commits": [],
                    "comments": [],
                }
            ]
        },
        "expected": "PARTIAL_OVERLAP",
    },
    {
        "name": "partial_overlap_path",
        "idea": "Implement retry backoff for webhooks",
        "paths": ["src/webhooks/sender.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 91,
                    "title": "Webhook sender metrics",
                    "body": "Adds counters for webhook delivery.",
                    "state": "closed",
                    "merged": True,
                    "files": ["src/webhooks/sender.py"],
                    "commits": [],
                    "comments": [],
                }
            ]
        },
        "expected": "PARTIAL_OVERLAP",
    },
    {
        "name": "partial_overlap_issue",
        "idea": "Dark mode theme switcher with system preference",
        "paths": [],
        "repo_index": {
            "issues": [
                {
                    "number": 92,
                    "title": "Dark mode colors look wrong",
                    "body": "Minor contrast bug in footer.",
                    "state": "open",
                    "comments": [],
                }
            ]
        },
        "expected": "PARTIAL_OVERLAP",
    },
    {
        "name": "partial_overlap_commit",
        "idea": "Migrate CLI to Click with shell completion",
        "paths": ["src/cli.py"],
        "repo_index": {
            "commits": [
                {
                    "sha": "111aaa",
                    "message": "Refactor CLI option parsing",
                    "files": ["src/cli.py"],
                }
            ]
        },
        "expected": "PARTIAL_OVERLAP",
    },
    {
        "name": "no_evidence_unrelated",
        "idea": "Integrate quantum annealing scheduler",
        "paths": ["src/quantum.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 10,
                    "title": "Fix typo in README",
                    "body": "Small doc update.",
                    "state": "closed",
                    "merged": True,
                    "files": ["README.md"],
                    "commits": [],
                    "comments": [],
                }
            ]
        },
        "expected": "NO_EVIDENCE",
    },
    {
        "name": "no_evidence_commits_only",
        "idea": "Add PDF invoice generator",
        "paths": ["src/billing/pdf.py"],
        "repo_index": {
            "commits": [
                {
                    "sha": "222bbb",
                    "message": "Bump pytest to 9.2.0",
                    "files": ["pyproject.toml"],
                }
            ]
        },
        "expected": "NO_EVIDENCE",
    },
    {
        "name": "no_evidence_issues_only",
        "idea": "WebRTC screen sharing",
        "paths": [],
        "repo_index": {
            "issues": [
                {
                    "number": 15,
                    "title": "Update installation guide",
                    "body": "Clarify Python version requirement.",
                    "state": "closed",
                    "comments": [],
                }
            ]
        },
        "expected": "NO_EVIDENCE",
    },
    {
        "name": "insufficient_data_empty",
        "idea": "Add GraphQL endpoint",
        "paths": [],
        "repo_index": {},
        "expected": "INSUFFICIENT_DATA",
    },
    {
        "name": "insufficient_data_empty_lists",
        "idea": "Add Redis caching",
        "paths": ["src/cache.py"],
        "repo_index": {"pull_requests": [], "issues": [], "commits": []},
        "expected": "INSUFFICIENT_DATA",
    },
    {
        "name": "rejected_pr_superseded",
        "idea": "XML config file loader",
        "paths": ["src/config/xml.py"],
        "repo_index": {
            "pull_requests": [
                {
                    "number": 99,
                    "title": "XML config file loader",
                    "body": "Superseded by TOML config.",
                    "state": "closed",
                    "merged": False,
                    "files": ["src/config/xml.py"],
                    "commits": [],
                    "comments": [],
                }
            ]
        },
        "expected": "REJECTED_BEFORE",
    },
]


def run_eval() -> int:
    engine = RejectedIdeaEngine()
    passed = 0
    for case in CASES:
        verdict = engine.compute(
            case["repo_index"],
            RejectedIdeaRequest(idea=case["idea"], paths=case["paths"]),
        )
        ok = verdict.verdict == case["expected"]
        if ok:
            passed += 1
        status = "PASS" if ok else "FAIL"
        print(f"[{status}] {case['name']}: got={verdict.verdict} expected={case['expected']}")
    print(f"\nScore: {passed}/{len(CASES)} (target >= 15/{len(CASES)})")
    return 0 if passed >= 15 else 1


if __name__ == "__main__":
    sys.exit(run_eval())
