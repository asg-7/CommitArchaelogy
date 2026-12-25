# Security implementation audit

Baseline: main at 694ea727214602a26f5a229bed98f66d8fa300f5, with pre-existing introduction edits and eval/build artifacts. See FINAL_HARDENING_AUDIT.md for Phase 0 baseline results. No deployment settings were changed or verified.

| Control | Code path | Existing verification | Status / required action |
| --- | --- | --- | --- |
| GitHub URL | git_ingest.validate_and_canonicalize_github_url | tests/test_git_ingest.py (inspect coverage) | Partial. Reject query, fragment, backslash and malformed authority. |
| DNS / redirect | git_ingest.resolve_and_verify_github_dns, api/github_client.py, frontend API proxy | security tests | Partial. Resolve API host, reject redirects and constrain destinations. DNS check alone does not pin connections. Production egress policy requires operator verification. |
| Git isolation | git_ingest.build_git_env, build_git_config_args, verdicts/revert.py | Git ingest tests | Partial. Isolate inherited environment and harden revert subprocesses. OS quotas require deployment controls. |
| Paths / secrets | filtering.classify_tree_entry, frontend API proxy | filtering tests | Partial. Expand secret patterns and prevent live fallback from returning excluded paths. |
| Resource caps | indexer.py, git_ingest.py | indexer tests | Partial. Verify blob sizes before reads and include partial parses in caps. |
| Prompt boundaries | qa/context.py, qa/pipeline.py, qa/adapters.py | eval injection cases | Partial. Escape record attributes and content; model has no action tools. Citation validation does not prove claim entailment. |
| Rendering | React components, repository introduction | test_introduction.py | Partial. Render repository strings as text and allow only safe links. |
| Secrets and logs | qa/adapters.py, worker.py | bundle scan | Partial. Avoid credential URLs and raw exception text. |
| Rate limiting | api/app.py RateLimiter and endpoint handlers | API tests | Partial. Refresh and investigation coverage and shared multi-instance controls need verification. |
| Removal and retention | api/app.py, db.py, SCHEMA.sql | API tests | Partial. Constant-time admin authentication and retention scheduling require verification. No production deletion. |
| CORS and headers | api/app.py, frontend/next.config.ts | local HTTP tests | Partial. Restrict configured origins and add response headers. |
| Privacy | analytics event calls, snapshot removal | API tests | Review required. Avoid recording source and question text. |

Audit scope is local source. Production quotas, shared rate limiting, egress rules and scheduling cannot be asserted from source alone. Record verification and remaining gaps in FINAL_HARDENING_REPORT.md.

## Verification after implementation

The backend regression suite passed 83 tests, including URL/path boundaries, untrusted prompt delimiters and local historical manifest capture. The bundle secret scan and Chromium introduction/graph checks passed. The GitHub fallback now rejects redirects, filters sensitive paths, limits response bytes and bounds its in-process cache. Git subprocesses use a restricted environment.

These checks do not establish production isolation. The DNS check is not a connection pin, rate limits are process-local, and platform resource quotas and egress policy remain operator responsibilities. The linked Vercel project had no production environment variables listed during read-only inspection. The Python backend requires separate hosting and an API_ORIGIN configuration for the frontend to use it. See FINAL_HARDENING_REPORT.md for remaining verification gaps.
