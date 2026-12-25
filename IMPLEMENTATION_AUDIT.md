# Commit Archaeology — Phase 0 Implementation Audit

**Date:** 2026-12-26
**Branch:** `main`
**HEAD Commit:** `58c5902` (`feat: ThinkingOrb loading transition, force-directed GraphView, and travelling directional light`)
**Working Tree:** Clean (in sync with `origin/main`)
**Vercel Production:** `dpl_64egRuUB7ccFG3uWzuWJNfDmo8yR` — **READY**, built from `58c5902` (`frontend-5l7kxujo7-asg-7-s-projects.vercel.app`)

---

## 1. Baseline Checks (Before Changes)

| Check | Command | Result |
|-------|---------|--------|
| Frontend typecheck | `cd frontend && npm run typecheck` | ✅ 0 errors |
| Frontend lint | `cd frontend && npm run lint` | ✅ 0 warnings/errors (`next lint` deprecation notice only) |
| Python test suite | `.venv\Scripts\python.exe -m pytest -q` | ✅ **48 passed**, 1 Starlette deprecation warning (83.74s) |

---

## 2. Active Default Route & Graph Component

- **Default repo route:** `frontend/src/app/r/[owner]/[repo]/page.tsx`
- **Rendered component:** `ArchitectureGraph` (`frontend/src/components/app/ArchitectureGraph.tsx`) — **NOT** `GraphView.tsx`.
- **When `GraphView.tsx` renders:** Only at `/r/[owner]/[repo]/graph?center=...` or `?center_path=...`.
- **Graph data flow:**
  1. `GET /api/repositories/by-name/{owner}/{repo}` → repo metadata + snapshot status
  2. `GET /api/repositories/by-name/{owner}/{repo}/architecture` → `ArchitectureResponse`
  3. `GET /api/repositories/by-name/{owner}/{repo}/tree?limit=500` (`.catch(() => ({ items: [] }))`)
  4. `GET /api/repositories/by-name/{owner}/{repo}/commits?limit=30` (`.catch(() => ({ items: [] }))`)
  5. Polling every 1400ms while indexing (`queued`/`fetching`/`parsing`/`graphing`).
- **Right inspector status:** `ArchitectureGraph.tsx` currently has **NO right-side contextual inspector panel**. It has:
  - Far-left icon rail
  - Collapsible left sidebar (file explorer + external `<Link>` entries for Rejected Idea Check, Repo Liveness, Dependency Upgrade Check, Safe Removal — navigating away to `/ask` or `/signals`)
  - Center spatial SVG graph (max 52 visible nodes + selected node + its direct neighbors)
  - Bottom-left summary card & bottom-right zoom/fit controls.
- **Snapshot SHA display:** Shown in `RepoShell` header (`@{commitSha.slice(0, 7)}`), not inside `ArchitectureGraph`.

---

## 3. API Proxy & Live GitHub Fallback

- File: `frontend/src/app/api/[...path]/route.ts`
- Reads `API_ORIGIN` env var (server-side only; **no `NEXT_PUBLIC_*` env vars** used in frontend).
- When `API_ORIGIN` is unset or unreachable and repo is not pre-indexed, `fetchLiveGitHubFallback` fetches GitHub metadata + up to 45 prioritized source files from `raw.githubusercontent.com` and builds a file-level import bundle with `is_live_github_fallback: true`.
- **Gap identified:** No UI component currently reads or displays `is_live_github_fallback`. Investigation panels must clearly indicate limited/fallback data when operating without full backend AST/history indexing instead of presenting fallback data as authoritative analysis.

---

## 4. Backend Routes & Engines

### Key existing endpoints (`src/commit_archaeology/api/app.py`)
- `GET /api/health`
- `GET /api/repositories`, `POST /api/repositories`
- `GET /api/repositories/{repo_id}` (and `by-name/{owner}/{repo}`)
- `GET /api/repositories/{repo_id}/tree`
- `GET /api/repositories/{repo_id}/files/content`
- `GET /api/repositories/{repo_id}/symbols`
- `GET /api/repositories/{repo_id}/search`
- `GET /api/repositories/{repo_id}/graph`
- `GET /api/repositories/{repo_id}/architecture`
- `GET /api/repositories/{repo_id}/commits`
- `GET /api/commits/{sha}`
- `GET /api/files/{file_id}/history`
- `POST /api/repositories/{id}/impact` (`compute_impact_analysis` in `api/queries.py`)
- `GET /api/repositories/{id}/signals`
- `POST /api/repositories/{id}/questions`
- `POST /api/repositories/{id}/refresh`, `DELETE /api/repositories/{id}`, `POST /api/removal-requests`
- Verdict endpoints: `/api/verdicts/rejected-idea`, `/api/verdicts/dependency-upgrade`, `/api/verdicts/repo-liveness`

### Graph relationships produced (`graph_builder.py`)
- Node types: `file`, `class`, `function`, `method`, `test_candidate`
- Edge types: `contains`, `imports`, `defines`, `references`, `calls`, `tested_by`, `possible_test_for`
- Evidence metadata: `evidence_type`, `source_path`, `source_line_start`, `source_line_end`, `resolution_status` (`direct_static` | `heuristic` | `unresolved`), `confidence` (0.0–1.0), `unresolved_reason`, `parser_version`.

### Database tables (`SCHEMA.sql` — PostgreSQL via `psycopg`)
| Table | Exists in `SCHEMA.sql` | Populated by pipeline |
|-------|------------------------|-----------------------|
| `pull_request` | Yes | Yes (`ingest_pull_requests`) |
| `pr_file` | Yes | Yes (`ingest_pull_requests`) |
| `pr_commit` | Yes | Yes (`ingest_pull_requests`) |
| `issue` | Yes | Yes (`ingest_issues`) |
| `comment` | Yes | Yes (PR/issue comments) |
| `release` | Yes | Yes (`ingest_releases`) |
| `commit_revert` | Yes | Yes (`detect_reverts`) |
| `manifest_dep` | Yes | **No** (queried by `dependency_upgrade` but not populated during ingest) |
| `ingest_state` | Yes | Yes (cursors/ETags) |

### Environment variables (names only, never values)
- Backend: `DATABASE_URL`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `ADMIN_TOKEN`, `RATE_LIMIT_SUBMIT_PER_MIN`, `RATE_LIMIT_ASK_PER_MIN`, `MAX_PARSED_FILES`, `MAX_FETCHED_BYTES`, `MAX_FILE_BYTES`, `MAX_COMMITS`, `STAGE_TIMEOUT_SEC`
- Frontend: `API_ORIGIN` (proxy route only)

---

## 5. Confirmed Blockers & Gaps

1. **No right-side contextual inspector in `ArchitectureGraph.tsx`:** Currently the sidebar only has external `<Link>`s to `/ask` and `/signals`. Both "Why does this exist?" and "Investigate a change" must live inside a new contextual right inspector panel (keeping the graph mounted and camera/node positions stable).
2. **`Repo Liveness` still appears in `ArchitectureGraph.tsx` left sidebar:** Per the new spec, Repo Liveness is out of scope for the primary UX. Remove the sidebar link from `ArchitectureGraph.tsx` while keeping backend code/routes/tests intact for backwards compatibility.
3. **`DependencyUpgradeEngine._get_blob_after()` returns `""` placeholder** (`src/commit_archaeology/verdicts/dependency_upgrade/engine.py:115-120`): Cannot reconstruct real historical manifest versions.
4. **SQLite vs PostgreSQL mismatch in `DependencyUpgradeEngine`** (`engine.py:13-16`): Typed as `sqlite3.Connection`, whereas the project uses `psycopg` (PostgreSQL). `history.py` already has `_is_psycopg_conn()` helpers, so the engine must work cleanly with both psycopg and sqlite (for isolated unit tests) and support an optional `repo_path` or `blob_reader` for reading historical file content at a commit via `git show <sha>:<path>`.
5. **Follow-up fix false-positive risk in `DependencyUpgradeEngine`:** Previously flagged *any* commit containing words like `"fix"` within 7 days after a bump as `RISKY`, even if completely unrelated. Must require evidence linking the follow-up commit to the dependency/manifest/importers and record the match reason.
6. **Live fallback transparency:** `is_live_github_fallback` is returned by the proxy route but never surfaced in the UI. Investigation panels must detect fallback/unavailable-backend state and report `INSUFFICIENT_DATA` / `limited_data` honestly rather than fabricating results.
7. **Conflicting docs:** `VERDICTS.md` still reflects the older 3-separate-pages model including Repo Liveness. Will update post-implementation to reflect the two graph-embedded features and mark Repo Liveness out of scope.

---

## 6. File-by-File Implementation Plan

- **Phase 1 — Historical Context ("Why does this exist?"):**
  - `[NEW] frontend/src/components/app/EvidenceList.tsx` — shared typed evidence item/list component (verbatim excerpt ≤280 chars, links, evidence class badges, Confirmed/Likely/Unknown)
  - `[NEW] frontend/src/components/app/HistoricalContextPanel.tsx` — "Why does this exist?" view inside right inspector (origin, changes, previous attempts, maintainer quotes, known/unknown, optional focused idea query, snapshot SHA pinning, distinct loading/partial/insufficient/error states)
  - `[NEW] frontend/src/components/app/ContextInspector.tsx` — right-side contextual inspector drawer (node details + two primary actions: "Why does this exist?" and "Investigate a change")
  - `[MODIFY] frontend/src/lib/api.ts` — typed helpers and types for historical context, impact analysis, and dependency upgrade requests (with snapshot SHA pinning & distinct error/status states)
  - `[MODIFY] frontend/src/components/app/ArchitectureGraph.tsx` — mount `ContextInspector`, keep camera & node positions stable, remove Repo Liveness from sidebar, replace external navigation links with contextual inspector actions
  - `[MODIFY] frontend/src/app/api/[...path]/route.ts` — ensure `/files/{id}/history`, `/impact`, `/verdicts/rejected-idea`, `/verdicts/dependency-upgrade` return honest `limited_data` / `insufficient_history` envelopes in fallback mode instead of silent empty results or 404 crashes
- **Phase 2 — Change Investigation ("What happens if I change this?"):**
  - `[NEW] frontend/src/components/app/ChangeInvestigationPanel.tsx` — change-type selector (Modify/refactor, Remove, Upgrade dependency), directly affected / potentially affected / tests to inspect / relevant history / unresolved connections / what to check next; no fake risk percentages; plain-language labels
  - `[MODIFY] frontend/src/components/app/ArchitectureGraph.tsx` — graph highlight overlay for investigation results (direct vs transitive/heuristic vs unresolved), "Clear investigation" button preserving camera/layout
- **Phase 3 — Fix Dependency Upgrade Engine:**
  - `[MODIFY] src/commit_archaeology/verdicts/dependency_upgrade/engine.py` — remove empty `_get_blob_after()` placeholder, accept `psycopg` or `sqlite3` connection via `Any`, accept optional `blob_reader` / `repo_path` for `git show <sha>:<path>` historical manifest reads, distinguish newly added deps vs real upgrades, avoid false-positive unrelated fixes in 7-day window, return structured evidence + caveats + `INSUFFICIENT_HISTORY` when data is incomplete, add major-version caveat
  - `[MODIFY] src/commit_archaeology/verdicts/dependency_upgrade/history.py` — remove `f.content_text AS patch` confusion in psycopg query (current snapshot content is NOT historical commit content) and expose clean historical commit/manifest lookup helpers
  - `[NEW] tests/test_dependency_upgrade.py` — controlled fixture tests covering: 2 successful upgrades, 1 reverted upgrade, verified follow-up fix, unrelated fix within 7 days (NOT risky), new dependency add (NOT an upgrade), parser failure, major-version caveat, insufficient history
- **Phase 4 — Hardening, Docs & Verification:**
  - Update `VERDICTS.md` (two combined features, Repo Liveness out of scope)
  - Run `pytest`, `ruff`, `frontend typecheck`, `lint`, `build`
  - Push to `origin/main` and verify Vercel production deployment
