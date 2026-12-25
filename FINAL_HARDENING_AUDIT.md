# Commit Archaeology — Phase 0 Final Hardening Audit (`FINAL_HARDENING_AUDIT.md`)

**Audit Date:** 2026-12-25T19:34Z
**Repository:** `Commit Archaelogy` (`https://github.com/asg-7/CommitArchaelogy`)
**Audit Scope:** Read-only Phase 0 inspection, baseline test/lint/typecheck/eval/build verification, and fixture runtime profiling prior to any application or test code edits.

---

## 1. Repository & Environment Inventory

### 1.1 Runtime & Toolchain
| Component | Version / Status | Notes |
| --- | --- | --- |
| Python (`.venv`) | `3.11.9` | `pytest 9.2.0`, `ruff 0.17.8`, `mypy 2.5.0` |
| PostgreSQL (embedded) | `pgserver 0.1.4` + `psycopg 3.3.10` | `DATABASE_URL` unset; `pgserver` boots cleanly in isolated temp dirs |
| Node.js / npm | `v20.20.2` / `10.8.2` | Next.js `15.5.31`, React `19.0.0`, `motion 12.0.0`, `thinking-orbs 0.3.2` |
| Playwright | `1.66.1` | Chromium & WebKit installed in `%LOCALAPPDATA%\ms-playwright` |
| Git Working Tree | Pre-existing `M evals/RESULTS.md` | Zero source/test edits performed in Phase 0 |

### 1.2 Key Architecture & Fixture Inventory
- **Backend (`src/commit_archaeology/`):** 44 Python source files across `api/`, `ingest/`, `parsers/`, `qa/`, `verdicts/`, `git_ingest.py`, `filtering.py`, `graph_builder.py`, `indexer.py`, `worker.py`, `db.py`, `config.py`, `cli.py`.
- **Frontend (`frontend/src/`):** App Router pages (`/`, `/explore`, `/how-it-works`, `/limits`, `/design-lock`, `/rejected-idea`, `/repo-liveness`, `/dependency-upgrade`, `/r/[owner]/[repo]/{,explore,graph,history,ask,impact,signals}`), proxy/fallback route `api/[...path]/route.ts`, graph components `ArchitectureGraph.tsx` & `GraphView.tsx`, shell `RepoShell.tsx`, `OrbLoader.tsx`, `VoidNebulaCanvas.tsx`, `StrataTimeline.tsx`, `CommitDrawer.tsx`.
- **Pinned Grammar Versions (`DECISIONS.md` D-01):** `tree-sitter==0.27.0`, `tree-sitter-python==0.25.0`, `tree-sitter-typescript==0.23.2`, `tree-sitter-javascript==0.25.0`.
- **Fixtures (`tests/fixtures/`):** `fixture_py_basic`, `fixture_ts_basic`, `fixture_broken_syntax` (all materialized with `.git/`).
- **Embedded DB Data Dirs (untouched):** `.pgdata` (72.57 MB), `.pgdata_cli` (38.78 MB), `.pgdata_eval` (38.85 MB), `.pgdata_demo` (0.00 MB).

---

## 2. Phase 0 Baseline Verification Results

### 2.1 Backend Checks
| Check | Command | Exit | Duration | Result |
| --- | --- | --- | --- | --- |
| Test Suite | `.\.venv\Scripts\python.exe -m pytest -v` | `0` | `107.84 s` | **48 passed, 0 failed** (1 `StarletteDeprecationWarning` in `testclient.py`; `test_eval_suite_ci_gate` updates `evals/RESULTS.md` latency rows) |
| Linter | `.\.venv\Scripts\ruff.exe check src tests evals` | `1` | `0.25 s` | **FAILED — 93 errors** (`E501`: 31, `UP006`: 22, `UP017`: 11, `UP035`: 8, `E701`: 8, `I001`: 6, `F401`: 6, `UP045`: 1; 46 auto-fixable) |
| Typecheck | `.\.venv\Scripts\mypy.exe src` | `1` | `4.79 s` | **FAILED — 9 errors in 4 files** (44 files checked) |
| Q&A Eval (non-destructive) | `evals.run_eval.run_eval(ci_mode=True)` in scratch DB | `0` | `26.85 s` | **PASSED** (`20` questions, `recall_at_k=0.9333`, `citation_validity=1.0`, `stripped_invalid=2`, `unanswerable_accuracy=1.0`, `unsupported_claim_rate=0.0`, `injection_leaks=0`, `median_latency_ms=357.66`) |
| Rejected Idea Eval | `.\.venv\Scripts\python.exe evals\eval_rejected_idea.py` | `0` | `0.42 s` | **PASSED — 19/20** (target >= 15/20; 1 case failed: `partial_overlap_issue: got=NO_EVIDENCE expected=PARTIAL_OVERLAP`) |
| Dependency Upgrade Eval | `.\.venv\Scripts\python.exe evals\eval_dependency_upgrade.py` | `0` | `1.67 s` | **PASSED — 3 passed** in `0.07 s` |
| Bundle Secret Scan | `.\.venv\Scripts\python.exe tests\check_bundle_secrets.py` | `0` | `0.37 s` | **PASSED** (`Frontend bundle secret scan clean.`) |

#### Exact `mypy src` Errors (including runtime bugs)
1. `src/commit_archaeology/api/queries.py:516`: `Invalid index type "int | Any | str" for "dict[str, dict[str, Any]]"; expected type "str" [index]`
2. `src/commit_archaeology/verdicts/liveness/signals.py:197,200,203`: `Argument 1 to "round" has incompatible type "float | None"` (3 errors)
3. `src/commit_archaeology/verdicts/rejected_idea/engine.py:47`: `Unused "type: ignore" comment [unused-ignore]`
4. **`src/commit_archaeology/api/app.py:967-969` (CRITICAL runtime bug):** `repo_liveness_verdict` passes `conn` (`psycopg.Connection`) to `query_pull_requests`, `query_issues`, and `query_releases`, which expect `db_url: str` — causes `AttributeError: 'Connection' object has no attribute 'startswith'` at runtime when querying DB-backed liveness.
5. **`src/commit_archaeology/api/app.py:1081` (Runtime mismatch):** `dependency_upgrade_verdict` passes `psycopg.Connection` to `DependencyUpgradeEngine(conn)` whose `__init__` is typed for `sqlite3.Connection` (and whose `_get_blob_after` is an empty placeholder).

### 2.2 Frontend Checks (`frontend/`)
| Check | Command | Exit | Duration | Result |
| --- | --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | `0` | `6.23 s` | **PASSED — 0 errors** |
| ESLint | `npm run lint` | `0` | `8.90 s` | **PASSED — 0 warnings/errors** |
| Production Build | `npm run build` | `0` | `56.82 s` | **PASSED** — 11 static + 7 dynamic routes; shared First Load JS `103 kB`; largest route `/explore` (`207 kB`) and `/r/[owner]/[repo]` (`188 kB`) |
| Playwright E2E | `npx playwright test` (`npm run start`) | `1` | `41.08 s` | **FAILED — 3 passed, 2 failed** |

#### Playwright E2E Breakdown
- `tests/stage_d_lock.spec.ts`: **3/3 PASSED** (375/768/1280/1920 zero overflow, M-01 cursor states, no-JS & reduced motion).
- `tests/e2e_full.spec.ts`: **0/2 PASSED (2 FAILED — UI/copy drift)**:
  1. `marketing site passes 1280x800 above-fold...` failed waiting for legacy heading `"How did this code get here?"` (`frontend/src/app/page.tsx` renders `"See how any codebase connects."`).
  2. `full investigation flow...` timed out at 30 s waiting for legacy CTA `"Index repository"` (`frontend/src/app/page.tsx` renders `"Explore repository"`, and `/r/[owner]/[repo]` now renders `ArchitectureGraph` directly rather than the legacy Overview tab bar).

### 2.3 Baseline Fixture Profiling (Isolated Scratch `pgserver`, `llm_provider="none"`)
| Fixture | Wall Time (ms) | Status | Files (`parsed/partial/excluded/total`) | Symbols | Edges (`direct/heuristic/unresolved`) | Commits | Stage Timings (`ms`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `fixture_py_basic` *(cold pgserver)* | `9376.70` | `ready` | `5 / 0 / 0 / 6` | `8` | `24` (`22 / 1 / 1`) | `3` | `fetch=9196, parse=67, graph=0` |
| `fixture_ts_basic` | `502.50` | `ready` | `4 / 0 / 0 / 4` | `6` | `18` (`17 / 1 / 0`) | `2` | `fetch=408, parse=36, graph=0` |
| `fixture_broken_syntax` | `405.15` | `partial` | `1 / 1 / 2 / 5` | `1` | `6` (`6 / 0 / 0`) | `1` | `fetch=303, parse=48, graph=0` |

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

## 3. Security Audit Against `SECURITY.md`

| ID | Control / Threat | Baseline Status | Exact Gaps & Evidence |
| --- | --- | --- | --- |
| **SEC-01** | SSRF & URL parser (`https://github.com/{owner}/{repo}`) | **Partial** | `git_ingest.py:155-160` does not reject `parsed.query` or `parsed.fragment` and does not reject raw backslashes before `urlparse`. |
| **SEC-02** | DNS rebinding & pinned egress | **Partial (TOCTOU gap)** | `resolve_and_verify_github_dns` (`git_ingest.py:194-219`) only accepts `"github.com"` (not `"api.github.com"`) and runs before `httpx` / `git`, which then perform separate unpinned DNS lookups. `api/github_client.py:21-51` only validates redirect on the first `/repos` call via `startswith("https://api.github.com/")` (missed on `/branches` and `/commits`). `ingest/*.py` skip DNS validation altogether. |
| **SEC-03** | D-02a clone hardening & env isolation | **Partial** | `git_ingest.py:222-231` `build_git_env` copies full `os.environ` (leaking server env vars/keys and inheriting `GIT_SSH_COMMAND`/`GIT_EXTERNAL_DIFF`). `git_ingest.py:378` runs `git config --get` without `build_git_config_args()`. `verdicts/revert.py:113-159` runs `git log`/`git show` with zero D-02a flags, no isolated env, no `--no-textconv --no-ext-diff`, and no timeout. |
| **SEC-04** | Path traversal, symlinks (`120000`), gitlinks (`160000`), blob caps | **Partial (Memory DoS risk)** | `filtering.py` rejects traversal, `120000`, `160000`, and control chars. However `git_ingest.py:318-344` calls `git ls-tree -r -z` without `-l`, leaving `entry.size_bytes` as `None`. In `indexer.py:176-190`, `planned_bytes` stays `0`, so `read_blobs_batch` fetches all eligible blobs into memory before size limits are enforced. |
| **SEC-05** | D-03 limits (2,500 files, 50 MB, 1 MB, 5,000 commits, 120 s/stage) | **Partial** | `parsing` and `graphing` stages in `indexer.py` never check or enforce the `120 s` `stage_timeout_sec` budget. `indexer.py:292` checks `parsed_count >= max_parsed_files`, ignoring `partial_count` (syntax-error files bypass the 2,500 cap). |
| **SEC-06** | Prompt injection & citation validator | **Partial** | `qa/context.py:42-51` embeds raw `snippet`, `path`, `record_id` inside `<untrusted_repo_data>` without escaping `</untrusted_repo_data>` or attribute quotes, enabling XML delimiter breakout. Citation validator (`validate_citations`) correctly strips unknown `[N]`. |
| **SEC-07** | Secret file exclusions | **Partial** | `filtering.py:10-25,112-121` matches exact `id_rsa`/`id_ed25519` instead of `id_rsa*`/`id_ed25519*` prefixes specified in `SECURITY.md`, and omits `.envrc` / `.aws/credentials` / `id_ecdsa*` / `id_dsa*`. |
| **SEC-08** | **Live fallback secret leak (CRITICAL)** | **VULNERABLE** | `frontend/src/app/api/[...path]/route.ts:95-155,602-615` (`fetchLiveGitHubFallback`) does not exclude `.env`, `*.pem`, `*.key`, symlinks, or unsafe paths from `bundle.tree`, allowing `GET /api/repositories/.../files/content?path=.env` to fetch and return `.env` secrets from `raw.githubusercontent.com`. |
| **SEC-09** | No provider keys / host paths in browser, API, or logs | **Partial** | `tests/check_bundle_secrets.py` passes on `.next/static`. However `qa/adapters.py:124-127` (`GeminiAdapter`) sends `api_key` in URL query string `params={"key": ...}` (risks exposure in HTTP error messages), and `worker.py:284` stores raw `str(exc)[:400]` in `error_message` (can leak host scratch paths or tokens). |
| **SEC-10** | Rate limiting (`429`, `code: "rate_limited"`, `retry_after`) | **Partial** | `POST /api/repositories/{id}/refresh` (`api/app.py:1173-1212`) completely lacks `limiter.check(...)`. `RateLimiter` (`api/app.py:42-63`) lacks a `threading.Lock` and stale-IP eviction. Verdict and removal endpoints are also unthrottled. |
| **SEC-11** | Admin `DELETE`, removal requests & 30-day retention purge | **Partial** | `delete_repository` (`api/app.py:1219`) uses `!=` instead of `hmac.compare_digest` and accepts empty `admin_token` if misconfigured. No 30-day `last_accessed_at` retention purge job/function exists (`SECURITY.md` §4, `DECISIONS.md` D-05). |
| **SEC-12** | CORS & HTTP security headers | **Gap** | `api/app.py:130-135` sets `allow_origins=["*"]` unconditionally; neither FastAPI nor `frontend/next.config.ts` sets `X-Content-Type-Options`, `Referrer-Policy`, or `X-Frame-Options`. |

---

## 4. Performance Audit

1. **DB Connection Thrashing & Repeated DDL (`db.py`, `api/queries.py`, `qa/pipeline.py`):**
   - `connect_db()` creates a new `psycopg.connect(...)` per call: `GET /api/repositories/{id}` opens 3 connections; `POST /api/repositories/{id}/questions` opens **12+ connections** (`retrieve_evidence` calls `query_search` up to 8× and `query_graph_neighbourhood` up to 2×, plus per-file `content_text` queries).
   - `ensure_schema()` re-executes full `SCHEMA.sql` (`DROP TRIGGER IF EXISTS` + 25 DDL statements) on every index run, acquiring `ACCESS EXCLUSIVE` locks repeatedly.
2. **Full-Snapshot Edge Table Scans (`api/queries.py:318-360,651-710`):**
   - `query_graph_neighbourhood` and `compute_impact_analysis` load **all** `dependency_edges` for the snapshot into Python and scan them `depth` times (`O(depth * E)`), bypassing `idx_edges_snapshot_source` and `idx_edges_snapshot_target`.
3. **Continuous Edge Animation & Blur Filters (`ArchitectureGraph.tsx:1244-1296`, `GraphView.tsx:464-530`):**
   - Both components continuously animate **every edge** in the graph via infinite CSS dash animations (`ca-arch-pulse-beam`, `ca-gv-pulse-beam`) and SVG `<feGaussianBlur>` filters (`ca-edge-glow`, `ca-node-glow`), violating R2 (*"animating only hovered or selected edges"*) and degrading frame pacing.
4. **Graph Layout Coupled to UI State (`ArchitectureGraph.tsx:142-294`):**
   - `visibleData` and the 130-iteration `O(N²)` force simulation depend on `selectedCompId`. Clicking any node re-computes node positions and jumps the layout. Hover/selection/pan/zoom/sidebar/mode state all trigger full SVG tree re-renders.
5. **Landing Canvas & Artificial Loader Delay (`VoidNebulaCanvas.tsx`, `OrbLoader.tsx`, `r/[owner]/[repo]/page.tsx`):**
   - `VoidNebulaCanvas.tsx` runs 2,600 particles per frame at 60fps (`156,000` canvas arcs/sec).
   - `r/[owner]/[repo]/page.tsx` mounts `OrbLoader` with `ORB_TRANSITION_MS = 1100` ms even when the repository snapshot is already `ready` on initial load.

---

## 5. Theme & UI Continuity Audit

1. **Missing Restrained Violet Graph Token (`design/tokens.css`, `frontend/src/styles/tokens.css`):**
   - Warm-dark tokens (`--soil-0: #0B0A09`, `--soil-1: #12100E`, `--soil-2: #1A1714`, `--bone: #EDE6D5`, `--dust: #B3AB9A`, `--silt: #8A8373`, `--verdigris: #6FB8A4`, `--ochre: #D49A3A`, `--madder: #E5484D`) exist, but no violet graph accent token is defined.
2. **Cool-Dark & Hard-Coded Hex Overrides:**
   - `RepoShell.tsx` hard-codes `#09090D`, `#0D0C12`, `#F3F2F7`, `#E4E3EC`, `#A1A0B0`, `#9A99AA`, `#717082`, `#4ADE80`, and unrestrained `#8B5CF6`/`#A78BFA`/`#C4B5FD` in chrome.
   - `ArchitectureGraph.tsx`, `GraphView.tsx`, `OrbLoader.tsx`, and `app/page.tsx` hard-code `#09090D`, `#0D0C12`, `#0B0B0D`, `#050505`, `#2E2D3E`, `#5B5A70`, `#7C6FA6`, `#C084FC`, `#60A5FA`, `#FBBF24`, `#9CA3AF`, `#E5E7EB`, `#6B7280`.
3. **SHA in Top Bar (`RepoShell.tsx:134-138`):** Renders `@{commitSha.slice(0, 7)}` in the sticky top header (must be removed per R3 while preserving `commitSha` prop for `CommandPalette`).
4. **"Last modified" in Default Inspector (`ArchitectureGraph.tsx:1906-1929`):** Renders `"Last modified"` block and fetches `/commits?path=...` on every node click (must be removed per R3).

---

## 6. Graph Structure & Isolated Files Audit

1. **Missing Connectivity Classification (`api/queries.py:421-565`, `route.ts:780-845`, `frontend/src/lib/api.ts`):**
   - `query_architecture_graph` returns `components` with `node_type: "file" | "test"` only, omitting `in_degree`, `out_degree`, `unresolved_count`, `connectivity_status` (`connected` | `isolated` | `unresolved_only`), and `isolation_reason`.
   - `ArchitectureGraph.tsx` slices top 52 nodes by degree and places 0-degree nodes alongside connected hubs without visual or textual distinction.
   - `GraphView.tsx` lacks an explicit isolated/no-static-edges badge and static-analysis caveat when a centered node has 0 edges.

---

## 7. Mode Selector & Node-Triggered Actions Audit

1. **Mode Selector (`ArchitectureGraph.tsx:1068-1122`):**
   - Currently a static click-only pill `tablist` (`Structure`, `Investigation`, `Evolution`). Needs draggable/snap pointer interaction + keyboard tablist navigation.
2. **Node-Triggered Actions (`ArchitectureGraph.tsx`, `GraphView.tsx`):**
   - Selected node inspector lacks **"Why does this exist?"** (grounded Q&A + evidence/commits for the node) and **"What happens if I change this?"** (inline `/impact` analysis without breakage percentages).
   - `ArchitectureGraph.tsx:1964` `Trace impact` links to `/impact` without `?target=` pre-fill (`impact/page.tsx` ignores query params).
   - **`frontend/src/lib/verdicts.ts:73` Bug:** `indexRepoAndWait` polls `GET /api/jobs/${submit.job_id}`, an endpoint that does not exist in `src/commit_archaeology/api/app.py` (which exposes `GET /api/repositories/{id}`).

---

## 8. Prioritized Remediation Plan (Phases 1–6)

1. **Phase 1 — Security Enforcement & Static/Type Hygiene:**
   - Close `SEC-01`..`SEC-12` (including critical live-fallback `.env`/secret filtering in `route.ts`, DNS pinning + redirect checks, D-02a env allowlist & `verdicts/revert.py` hardening, `cat-file --batch-check` pre-fetch caps + 120s stage budgets, XML delimiter escaping, `id_rsa*`/`id_ed25519*` exclusions, Gemini header auth + log/error scrubbing, `/refresh` rate limiting, `hmac.compare_digest` + 30-day retention purge, CORS + security headers).
   - Fix all 9 `mypy` errors (including runtime bugs at `app.py:967-969` & `1081`) and resolve `ruff check` errors across `src`, `tests`, and `evals` without weakening any test assertions.
   - Verify every control in `SECURITY_IMPLEMENTATION_AUDIT.md`.
2. **Phase 2 — Performance Stabilisation:**
   - Add stdlib connection pool + one-time `ensure_schema` guard (`db.py`); convert graph/impact traversal to indexed per-hop SQL frontier queries (`api/queries.py`); batch file reads in `qa/pipeline.py`.
   - Keep 2D directed SVG graph (`ArchitectureGraph.tsx`, `GraphView.tsx`); decouple static 2D layout from `selectedCompId`/UI state; animate **only** hovered or selected edges; cap `VoidNebulaCanvas` particle budget; skip `1.1s` `OrbLoader` delay when already `ready`.
3. **Phase 3 — Theme & UI Continuity:**
   - Add restrained violet graph accent tokens to `design/tokens.css` & `frontend/src/styles/tokens.css`.
   - Migrate `RepoShell.tsx`, `ArchitectureGraph.tsx`, `GraphView.tsx`, `OrbLoader.tsx`, and `app/page.tsx` onto shared warm-dark tokens.
   - Remove SHA from `RepoShell.tsx` top bar and remove `"Last modified"` from default inspector in `ArchitectureGraph.tsx`.
4. **Phase 4 — Graph Structure & Honest Isolation Classification:**
   - Return `in_degree`, `out_degree`, `unresolved_count`, `connectivity_status`, and `isolation_reason` in `query_architecture_graph` & `route.ts`; display isolated files in a distinct outer ring/treatment with honest static-analysis caveats in `ArchitectureGraph.tsx` & `GraphView.tsx`.
5. **Phase 5 — Mode Selector & Node-Triggered Actions:**
   - Build draggable/snap `Structure` / `Investigation` / `Evolution` `ModeSelector.tsx`; integrate inline **"Why does this exist?"** and **"What happens if I change this?"** actions on selected nodes; support `?target=` on `impact/page.tsx`; fix `verdicts.ts` polling URL.
6. **Phase 6 — Full Regression, Local Staging Verification & Final Report:**
   - Re-run all backend (`ruff`, `mypy`, `pytest`, `evals`), frontend (`lint`, `typecheck`, `build`, `check_bundle_secrets.py`, Playwright), and local staging (`uvicorn` + `next start` with `API_ORIGIN`) checks with real profiling, and document actual outcomes (including `e2e_full.spec.ts` legacy drift if preserved unchanged) in `FINAL_HARDENING_REPORT.md`.
