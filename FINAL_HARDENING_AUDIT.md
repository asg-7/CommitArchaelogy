# Commit Archaeology — Phase 0 Final Hardening Audit (`FINAL_HARDENING_AUDIT.md`)

**Audit Date:** 2026-12-26 (Historical `58c5902` baseline + verified `69c69ba` current-HEAD baseline)
**Repository:** `Commit Archaelogy` (`https://github.com/asg-7/CommitArchaelogy`)
**Audit Scope:** Strictly read-only Phase 0 inspection against `SECURITY.md`, `plan_commit_archaeology.md`, `ORIGINAL_REQUEST.md`, and the external teamwork orchestration baseline reports (`PHASE0_BASELINE.md` and `PHASE0_HEAD_69C69BA.md`, which live outside the repository) prior to Phase 1–6 execution.

---

## 1. Repository & Environment Inventory

### 1.1 Runtime & Toolchain (External Orchestration Baseline Reports)
| Component | Version / Status | Notes |
| --- | --- | --- |
| Python (`.venv`) | `3.11.9` | `pytest`, `ruff`, `mypy` |
| PostgreSQL (embedded) | `pgserver 0.1.4` + `psycopg 3.3.10` | `DATABASE_URL` unset; `pgserver` boots cleanly in isolated temp dirs |
| Node.js / npm | `v20.20.2` / `10.8.2` | Next.js `15.5.31`, React `19.0.0`, `motion`, `thinking-orbs` |
| Playwright | `1.66.1` | Chromium (`chromium-1255`, `chromium-1260`, headless shells) & WebKit (`webkit-2413`) in `%LOCALAPPDATA%\ms-playwright` |
| Git State | `58c5902` historical baseline; workspace `HEAD` at `69c69ba` (`codex/final-hardening`) | Pre-existing `M evals/RESULTS.md`, `M frontend/tsconfig.tsbuildinfo`, `?? plan_commit_archaeology.md` |

### 1.2 Architecture, Tests & Fixture Inventory
- **Backend (`src/commit_archaeology/`):** 46 Python source files at `69c69ba` (44 at `58c5902`) across `api/`, `ingest/`, `parsers/`, `qa/`, `verdicts/`, `git_ingest.py`, `filtering.py`, `graph_builder.py`, `indexer.py`, `worker.py`, `db.py`, `config.py`, `cli.py`.
- **Backend Tests (`tests/`):** `test_stage0_gate.py`, `test_stage1_indexer.py`, `test_stage2_api.py`, `test_stage5_qa.py`, `test_liveness.py`, `test_rejected_idea.py`, `test_revert.py`, `test_verdicts_ingest.py`, `test_dependency_upgrade.py`, `test_introduction.py`, `test_manifest_history.py`, `test_hardening.py`, plus `check_bundle_secrets.py`.
- **Frontend (`frontend/src/`):** App Router pages (`/`, `/explore`, `/how-it-works`, `/limits`, `/design-lock`, `/rejected-idea`, `/repo-liveness`, `/dependency-upgrade`, `/r/[owner]/[repo]/{,explore,graph,history,ask,impact,signals}`), proxy/fallback `api/[...path]/route.ts`, graph components `ArchitectureGraph.tsx` & `GraphView.tsx`, `ContextInspector.tsx`, `HistoricalContextPanel.tsx`, `ChangeInvestigationPanel.tsx`, `ModeSelector.tsx`, `RepoShell.tsx`, `OrbLoader.tsx`, `VoidNebulaCanvas.tsx`, `RepositoryIntroduction.tsx`.
- **Frontend E2E Specs (`frontend/tests/`):** `stage_d_lock.spec.ts`, `hardening.spec.ts`, and `e2e_full.spec.ts`.
- **Pinned Grammar Versions (`DECISIONS.md` D-01):** `tree-sitter==0.27.0`, `tree-sitter-python==0.25.0`, `tree-sitter-typescript==0.23.2`, `tree-sitter-javascript==0.25.0`.
- **Fixtures (`tests/fixtures/`):** `fixture_py_basic` (9 non-`.git` files), `fixture_ts_basic` (6 non-`.git` files), `fixture_broken_syntax` (8 non-`.git` files), all materialized with `.git/`.
- **Embedded DB Data Dirs (untouched):** `.pgdata` (72.57 MB, 1,074 files), `.pgdata_cli` (38.78 MB, 1,064 files), `.pgdata_demo` (0.00 MB, 1 file), `.pgdata_eval` (38.85 MB, 1,066 files).
- **External Orchestration Reports (outside repository):** `PHASE0_BASELINE.md` (`58c5902` metrics) and `PHASE0_HEAD_69C69BA.md` (`69c69ba` current-HEAD metrics).

---

## 2. Phase 0 Baseline Verification Results

### 2.1 Backend Checks (`58c5902` Historical Baseline vs `69c69ba` Current-HEAD Baseline)
| Check | Command | `58c5902` Baseline (`PHASE0_BASELINE.md`) | `69c69ba` Current-HEAD (`PHASE0_HEAD_69C69BA.md`) |
| --- | --- | --- | --- |
| Test Suite | `.\.venv\Scripts\python.exe -m pytest -v` | **48 passed, 0 failed** (`107.84 s`, 1 `StarletteDeprecationWarning` in `testclient.py`; `test_eval_suite_ci_gate` updates `evals/RESULTS.md` latency rows) | **83 passed, 0 failed**, 1 warning (`StarletteDeprecationWarning`), `113.05 s` pytest / `119.70 s` wall |
| Linter | `.\.venv\Scripts\ruff.exe check src tests evals` | **FAILED — 93 errors** (`E501`: 31, `UP006`: 22, `UP017`: 11, `UP035`: 8, `E701`: 8, `I001`: 6, `F401`: 6, `UP045`: 1; 46 auto-fixable) | **PASSED — 0 errors** (`All checks passed!`, `0.08 s`) |
| Typecheck | `.\.venv\Scripts\mypy.exe src` | **FAILED — 9 errors in 4 files** (44 source files checked; see §2.1.1) | **PASSED — 0 errors** (`Success: no issues found in 46 source files`, `2.58 s`) |
| Q&A Eval (non-destructive) | `evals.run_eval.run_eval(ci_mode=True)` in scratch DB | **PASSED** (`20` questions, `recall_at_k=0.9333`, `citation_validity=1.0`, `stripped_invalid_citations=2`, `unanswerable_accuracy=1.0`, `unsupported_claim_rate=0.0`, `injection_leaks=0`, `median_latency_ms=357.66`, `parser_coverage=0.6667`, `unresolved_edge_rate=0.0208`) | Same eval suite active (also executed inside `pytest` `test_eval_suite_ci_gate`) |
| Rejected Idea Eval | `.\.venv\Scripts\python.exe evals\eval_rejected_idea.py` | **PASSED — 19/20** (`0.42 s`, target >= 15/20; 1 failure: `partial_overlap_issue: got=NO_EVIDENCE expected=PARTIAL_OVERLAP`) | Same eval suite active |
| Dependency Upgrade Eval | `.\.venv\Scripts\python.exe evals\eval_dependency_upgrade.py` | **PASSED — 3 passed** (`0.07 s` pytest, `1.67 s` wall) | Same eval suite active |
| Bundle Secret Scan | `.\.venv\Scripts\python.exe tests\check_bundle_secrets.py` | **PASSED** (`0.37 s`, `Frontend bundle secret scan clean.`) | **PASSED** (`0.24 s`, `Frontend bundle secret scan clean.`) |

#### 2.1.1 Exact `mypy src` Errors Recorded at `58c5902` Baseline
1. `src/commit_archaeology/api/queries.py:516`: `Invalid index type "int | Any | str" for "dict[str, dict[str, Any]]"; expected type "str" [index]`
2. `src/commit_archaeology/verdicts/liveness/signals.py:197,200,203`: `Argument 1 to "round" has incompatible type "float | None"` (3 errors)
3. `src/commit_archaeology/verdicts/rejected_idea/engine.py:47`: `Unused "type: ignore" comment [unused-ignore]`
4. `src/commit_archaeology/api/app.py:967-969`: `Argument 1 to "query_pull_requests"/"query_issues"/"query_releases" has incompatible type "Connection[dict[str, Any]]"; expected "str"` (3 errors — runtime `AttributeError` bug fixed by passing `cfg.database_url` in `c17768d`)
5. `src/commit_archaeology/api/app.py:1081`: `Argument 1 to "DependencyUpgradeEngine" has incompatible type "psycopg.connection.Connection[dict[str, Any]]"; expected "sqlite3.Connection"` (fixed in `694ea72`/`c17768d` to accept `Any` and read historical manifests via `snapshot_manifest_versions` / `git show`)

### 2.2 Frontend Checks (`frontend/`, `58c5902` vs `69c69ba` Current-HEAD Baseline)
| Check | Command | `58c5902` Baseline (`PHASE0_BASELINE.md`) | `69c69ba` Current-HEAD (`PHASE0_HEAD_69C69BA.md`) |
| --- | --- | --- | --- |
| TypeScript | `npm --prefix frontend run typecheck` | **PASSED — 0 errors** (`6.23 s`) | **PASSED — 0 errors** (`5.93 s`) |
| ESLint | `npm --prefix frontend run lint` | **PASSED — 0 warnings/errors** (`8.90 s`) | **PASSED — 0 warnings/errors** (`9.63 s`, `next lint` deprecation notice) |
| Production Build | `npm --prefix frontend run build` | **PASSED** (`56.82 s`, 11 static + 7 dynamic routes; shared First Load JS `103 kB`; largest route `/explore` `207 kB` and `/r/[owner]/[repo]` `188 kB`) | Run 1 failed (`15.82 s`) on transient missing/stale webpack cache `ENOENT` (`frontend\.next\cache\webpack\client-production\13.pack`); **retry PASSED** (`56.27 s`, compiled in `21.9 s`, `11/11` static pages) |
| Playwright E2E | `npx playwright test` (`npm run start`) | **FAILED — 3 passed, 2 failed** (`41.08 s`): `stage_d_lock.spec.ts` **3/3**, `e2e_full.spec.ts` **0/2** | **FAILED — 6 passed, 2 failed** (`42.00 s` Playwright / `44.62 s` wall): `stage_d_lock.spec.ts` **3/3 PASSED** (`4.0 s`, `1.9 s`, `1.1 s`), `hardening.spec.ts` **3/3 PASSED** (`2.0 s`, `2.4 s`, `722 ms`), `e2e_full.spec.ts` **0/2 FAILED** (`6.4 s`, `30.1 s` timeout) due to legacy UI copy/flow drift (`"How did this code get here?"` / `"Index repository"` vs `"See how any codebase connects."` / `"Explore repository"`). |

### 2.3 Baseline Fixture Profiling (`PHASE0_BASELINE.md`, Isolated Scratch `pgserver`, `llm_provider="none"`)
| Fixture | Wall Time (ms) | Status | Files (`parsed/partial/excluded/total`) | Symbols | Edges (`direct/heuristic/unresolved`) | Commits | Stage Timings (`ms`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `fixture_py_basic` *(cold pgserver)* | `9376.70` | `ready` | `5 / 0 / 0 / 6` | `8` | `24` (`22 / 1 / 1`) | `3` | `fetching_ms: 9196, parsing_ms: 67, graphing_ms: 0` |
| `fixture_ts_basic` | `502.50` | `ready` | `4 / 0 / 0 / 4` | `6` | `18` (`17 / 1 / 0`) | `2` | `fetching_ms: 408, parsing_ms: 36, graphing_ms: 0` |
| `fixture_broken_syntax` | `405.15` | `partial` | `1 / 1 / 2 / 5` | `1` | `6` (`6 / 0 / 0`) | `1` | `fetching_ms: 303, parsing_ms: 48, graphing_ms: 0` |

#### Baseline FastAPI Latencies (`fixture_py_basic`, 5 calls/endpoint)
| Endpoint | Cold (ms) | Median (ms) | Max (ms) |
| --- | --- | --- | --- |
| `GET /api/health` | `192.90` | `29.12` | `192.90` |
| `GET /api/repositories` | `38.95` | `32.25` | `38.95` |
| `GET /api/repositories/{id}` | `92.23` | `80.14` | `92.23` |
| `GET /api/repositories/{id}/tree` | `51.30` | `61.15` | `64.99` |
| `GET /api/repositories/{id}/graph?depth=1` | `75.93` | `83.76` | `90.22` |
| `GET /api/repositories/{id}/architecture` | `55.35` | `59.49` | `61.91` |
| `GET /api/repositories/{id}/commits` | `59.47` | `61.05` | `71.70` |
| `GET /api/repositories/{id}/signals` | `65.98` | `57.62` | `69.77` |
| `POST /api/repositories/{id}/impact` (`src/auth.py`, depth 2) | `106.26` | `106.26` | `148.91` |
| `POST /api/repositories/{id}/questions` (`llm_provider="none"`) | `237.92` | `175.16` | `237.92` |

---

## 3. Security Audit Against `SECURITY.md` (`58c5902` Gaps & Current `69c69ba` Residual Gaps)

| ID | Control (`SECURITY.md`) | `58c5902` Baseline | Current `69c69ba` Status & Remaining Action |
| --- | --- | --- | --- |
| **SEC-01** | SSRF & URL parser (`https://github.com/{owner}/{repo}`) | `git_ingest.py` did not reject `query`/`fragment`/`\`. | `git_ingest.py` rejects `\`, `?`, `#`, `%` before `urlparse` (still has dead fallthrough on lines 169–174); **`route.ts` `parseGitHubUrl` STILL does not reject `parsed.search`, `parsed.hash`, `\`, or `%`**. |
| **SEC-02** | DNS rebinding, redirects & pinned egress | `resolve_and_verify_github_dns` omitted `api.github.com`; redirects unchecked on `/branches`/`/commits`; `ingest/*.py` skipped DNS check. | `github_client.py` checks `api.github.com` DNS & sets `follow_redirects=False`, but still lacks explicit `300 <= status_code < 400` check on `/branches`/`/commits` and does not pin resolved IP for `httpx`/`git`. **`ingest/github_issues.py`, `github_pull_requests.py`, `github_releases.py` STILL skip DNS pre-checks and explicit 3xx rejection.** Container egress restriction (`github.com:443`) remains an operator deployment requirement. |
| **SEC-03** | D-02a clone hardening & env isolation | `build_git_env` copied `os.environ`; `read_commit_history` missed config args; `verdicts/revert.py` ran unhardened `git`. | Fixed in `git_ingest.py` & `verdicts/revert.py` (`_safe_git` with `build_git_config_args`, `build_git_env`, `timeout=120`). Needs comprehensive verification in `tests/test_security_hardening.py`. |
| **SEC-04** | Path traversal, symlinks (`120000`), gitlinks (`160000`), blob caps | `git ls-tree` omitted `-l`, leaving `size_bytes=None` and bypassing pre-fetch caps. | `git ls-tree -r -z -l` added in `git_ingest.py`. Must also enforce `safeRepositoryPath` / `isSecretPath` explicitly on `route.ts` `GET .../files/content` regardless of cache source. |
| **SEC-05** | D-03 limits (2,500 files, 50 MB, 1 MB, 5,000 commits, 120 s/stage) | `parsed_count` ignored `partial_count`; `parsing`/`graphing` stages had no 120 s timeout. | `parsed_count + partial_count` fixed in `indexer.py`. **`parsing` and `graphing` stages STILL do not enforce `stage_timeout_sec` (120 s).** |
| **SEC-06** | Prompt injection & citation validator | `_format_untrusted_record` unescaped XML/attributes. | `html.escape` added in `qa/context.py`. Verify regression in `tests/test_security_hardening.py`. |
| **SEC-07** | Secret file exclusions | Missing `id_rsa*`/`id_ed25519*` prefixes, `.envrc`, `.aws/credentials`. | Fixed in `filtering.py` and `route.ts` `safeRepositoryPath`. |
| **SEC-08** | Live fallback secret leak | `fetchLiveGitHubFallback` exposed `.env`/`.pem`/`.key` in `tree` and `files/content`. | `safeRepositoryPath` + `rawRepositoryUrl` added in `route.ts`; must also enforce `safeRepositoryPath` on `GET .../files/content` lookup before returning any bundle content. |
| **SEC-09** | No provider keys / host paths in browser, API, or logs | `GeminiAdapter` passed key in URL `params={"key": ...}`; `worker.py` stored raw `str(exc)`. | `GeminiAdapter` moved to `x-goog-api-key` header; `worker.py` scrubs to `type(exc).__name__`. Ensure `OpenAIAdapter`/`AnthropicAdapter`/`GeminiAdapter` use `trust_env=False` and `follow_redirects=False`. |
| **SEC-10** | Rate limiting (`429`, `retry_after`) | `/refresh` unthrottled; `RateLimiter` lacked lock & eviction. | `/refresh` throttled and `RateLimiter` locked in `app.py`. **`/v1/verdicts/*`, `/api/verdicts/*`, and `/api/removal-requests` STILL lack rate limiting.** |
| **SEC-11** | Admin `DELETE` & 30-day retention purge | `!=` comparison; no retention purge. | `hmac.compare_digest` fixed in `app.py`. **No 30-day `last_accessed_at` retention purge exists in `db.py` / `cli.py`.** |
| **SEC-12** | CORS & HTTP security headers | `allow_origins=["*"]`; no security headers. | `app.py` sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and hardcoded localhost CORS. **`Settings.cors_origins` (env-configurable) is missing in `config.py`, and `frontend/next.config.ts` STILL sets zero security headers.** |
| **SEC-13** | Analytics privacy (`SECURITY.md` §4) | Unverified by test. | **Needs explicit verification in `tests/test_security_hardening.py` confirming `usage_events` never stores source code, snippets, or question text.** |

---

## 4. Performance, Theme, Graph Structure & Interaction Audit (Residual Gaps at `69c69ba`)

1. **Performance (Phase 2 Residual Gaps):**
   - `src/commit_archaeology/db.py`: Opens a fresh `psycopg.connect(...)` per call with no connection pool (`queue.LifoQueue`) and runs full `SCHEMA.sql` on every `ensure_schema` call instead of guarding once per `db_url`.
   - `src/commit_archaeology/api/queries.py`: `query_graph_neighbourhood` and `compute_impact_analysis` still fetch **all** `dependency_edges` for the snapshot (`WHERE snapshot_id = %s`) instead of bounded per-hop SQL frontier queries (`source_node_id = ANY(%s) OR target_node_id = ANY(%s)`).
   - `src/commit_archaeology/qa/pipeline.py`: `retrieve_evidence` still opens multiple connections in loops and executes N+1 `SELECT content_text FROM files WHERE id::text = %s` queries instead of batched fetching.
   - `frontend/src/components/app/ArchitectureGraph.tsx`: `.ca-arch-idle-flow` (`lines 1143-1148`) still animates **all** idle edges continuously when no node is hovered/selected, violating the requirement to animate **only** hovered or selected edges. `VoidNebulaCanvas.tsx` can also pause via `IntersectionObserver` when scrolled off-screen.
2. **Theme & UI Continuity (Phase 3 Residual Gaps):**
   - Top bar SHA removal (`RepoShell.tsx` `Snapshot` `<details>` popover) and default inspector `"Last modified"` removal (`ContextInspector.tsx`) are already applied.
   - However, hard-coded cool-slate/green/off-black colors still remain in `RepoShell.tsx` (`rgba(74, 222, 128, ...)`, `rgba(139, 92, 246, ...)`), `ArchitectureGraph.tsx` (`#EDE9FE`, `#C9C8D4`, `#D4D3E0`, `#848394`, `#5B5A70`, `#817598`, `#F5F3FF`, `#FBBF24`, `rgba(13, 12, 18, 0.9)`, `rgba(15, 14, 21, 0.9)`, `rgba(18, 17, 25, 0.86)`), `ContextInspector.tsx`, `GraphView.tsx`, `OrbLoader.tsx` (`#9CA3AF`, `#E5E7EB`, `#6B7280`), and `VoidNebulaCanvas.tsx` (`#050505`).
3. **Graph Structure & Isolated Files (Phase 4 Residual Gaps):**
   - `queries.py` computes `in_degree`, `out_degree`, `unresolved_count`, `connectivity_status`, `isolation_reason`, **but `frontend/src/app/api/[...path]/route.ts` (`architecture` fallback) omits them**.
   - `ArchitectureGraph.tsx` (`line 144`) filters out all 0-degree nodes from `visibleData` instead of rendering/surfacing isolated & `unresolved_only` files honestly with a distinct muted visual treatment and count/badge; `GraphView.tsx` also lacks an isolated/0-static-edges badge and honest static-analysis caveat.
4. **Mode Selector & Node-Triggered Actions (Phase 5 Residual Gaps):**
   - `ModeSelector.tsx` uses a `7px` drag threshold instead of `>4px` drag click suppression and lacks unit/component coverage for external mode sync & drag snap.
   - `ContextInspector.tsx` labels the second action `"Investigate a change"` rather than `"What happens if I change this?"`; `GraphView.tsx` lacks node-triggered **"Why does this exist?"** and **"What happens if I change this?"** inline actions (handling `symbol` vs `file` vs `unresolved`).
   - `frontend/src/app/r/[owner]/[repo]/impact/page.tsx` does NOT read `?target=` to pre-fill and run.
   - `frontend/src/lib/verdicts.ts:73` still polls non-existent `GET /api/jobs/${submit.job_id}` instead of `GET /api/repositories/${submit.repository_id}` (`res.snapshot.status`).
5. **Verification & Drift (Phase 6 Scope):**
   - `frontend/tests/e2e_full.spec.ts` asserts legacy copy (`"How did this code get here?"`, `"Index repository"`) and remains untouched to preserve benchmark integrity; new browser verification lives in `frontend/tests/hardening.spec.ts` / `hardening_e2e.spec.ts` and must be documented honestly alongside full Phase 6 regression and staging results in `FINAL_HARDENING_REPORT.md`.

---

## 5. Prioritized Sequential Remediation Plan (Phases 1–6)

1. **Phase 1 — Security Enforcement & Verification:** Close remaining `SEC-01`..`SEC-13` gaps (`route.ts` `parseGitHubUrl` + `files/content`, `ingest/*.py` & `github_client.py` DNS/redirect checks, `indexer.py` 120s stage budgets, `Settings.cors_origins`, `/v1/verdicts/*` & `/api/verdicts/*` & `/api/removal-requests` rate limits, `db.py` 30-day retention purge, `next.config.ts` security headers, `adapters.py` `trust_env=False`/`follow_redirects=False`), add `tests/test_security_hardening.py` (including `usage_events` privacy assertions), and update `SECURITY_IMPLEMENTATION_AUDIT.md`.
2. **Phase 2 — Performance Stabilisation:** Add DB connection pool & one-time `ensure_schema` guard (`db.py`), bounded SQL frontier queries (`queries.py`), batched `content_text` fetch (`qa/pipeline.py`), remove idle edge animation `.ca-arch-idle-flow` (`ArchitectureGraph.tsx`), pause `VoidNebulaCanvas` when offscreen, and verify 2D layout stability & selective edge animation.
3. **Phase 3 — Theme & UI Continuity:** Align all remaining hard-coded cool-dark/slate/green colors across `tokens.css`, `RepoShell.tsx`, `ArchitectureGraph.tsx`, `ContextInspector.tsx`, `GraphView.tsx`, `OrbLoader.tsx`, `VoidNebulaCanvas.tsx`, `app/page.tsx`, and info/limits pages onto warm-dark tokens + restrained violet graph accent.
4. **Phase 4 — Graph Structure & Honest Isolated File Classification:** Add `in_degree`, `out_degree`, `unresolved_count`, `connectivity_status`, `isolation_reason` to `route.ts` fallback; surface isolated/`unresolved_only` nodes honestly with muted visual ring, count/filter, and static-analysis caveat in `ArchitectureGraph.tsx`, `ContextInspector.tsx`, and `GraphView.tsx`.
5. **Phase 5 — Mode Selector & Node-Triggered Actions:** Refine `ModeSelector.tsx` (`>4px` drag suppression, external sync), add **"Why does this exist?"** and **"What happens if I change this?"** consistently across `ContextInspector.tsx` & `GraphView.tsx` (handling `file` vs `symbol` vs `unresolved`), wire `/impact?target=` prefill in `impact/page.tsx`, and fix `verdicts.ts` polling `GET /api/repositories/${submit.repository_id}`.
6. **Phase 6 — Full Regression, Local Staging & Final Hardening Report:** Run full backend (`ruff`, `mypy`, `pytest`, all evals), frontend (`lint`, `typecheck`, `build`, `check_bundle_secrets.py`, Playwright), and local staging (`uvicorn` + `next start` + `API_ORIGIN` + real fixtures/repos + profiling), and write `FINAL_HARDENING_REPORT.md` separating actual observed results from assumptions/limitations, with zero commits/pushes/deploys.
