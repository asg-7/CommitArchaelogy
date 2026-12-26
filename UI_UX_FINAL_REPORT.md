# Commit Archaeology — UI/UX, Motion & README Reader Final Report (`UI_UX_FINAL_REPORT.md`)

**Date:** 2026-12-26  
**Scope:** Verification of Phases 1–6 across backend, frontend, design tokens, motion system, graph workspace, investigations, and README reader drawer.

---

## 1. Files Changed Across Phases 1–5

### Phase 1 — Design Tokens, Motion System & Shared UI Primitives (`#4`)
- `frontend/src/styles/tokens.css`: Added semantic surface, text, and status aliases (`--surface-elevated`, `--surface-overlay`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent-graph-glow`, `--edge-heuristic`, `--edge-unresolved`, `--verdigris-soft`, `--verdigris-border`, `--ochre-soft`, `--ochre-border`, `--madder-soft`, `--madder-border`, `--edge-incoming-soft`, `--edge-incoming-border`, `--bone-hover`, `--ink-hover`) and `[data-theme="paper"]` overrides.
- `frontend/src/styles/globals.css`: Replaced 4 hard-coded hex colors with `var(--bone-hover)` and `var(--ink-hover)`; added `.ca-btn-ghost`, `.ca-panel`, `.ca-panel-elevated`, `.ca-badge`, and `@keyframes spin`.
- `frontend/src/lib/motion.ts` *(new)*: Exported `MOTION_EASE`, `DURATIONS` (`instant`, `fast`, `normal`, `panel`, `page`), `INSTANT_TRANSITION`, `panelSlideVariants`, `drawerRightVariants`, and `fadeSettleVariants`.
- `frontend/src/components/ui/primitives.tsx` *(new)*: Exported `Button`, `IconButton`, `Panel`, `Badge`, `StateNotice`, and `Drawer` (with Escape handling, backdrop fade, and `useReducedMotion` support).

### Phase 2 — Backend & Proxy README Endpoint (`#8`)
- `src/commit_archaeology/api/introduction.py`: Updated `_condense_readme` to skip pre-heading lead-in/install lines (e.g., `Install HTTPX using pip:`) when better overview sentences exist; added `get_repository_readme(owner, repo, sha=None)` with path/size boundary checks and HTML/script/comment stripping.
- `src/commit_archaeology/api/app.py`: Added `GET /api/repositories/by-name/{owner}/{repo}/readme` (and `/{repo_id}/readme`) returning `{ repository_name, commit_sha, readme_path, content, source_url, truncated }`.
- `frontend/src/app/api/[...path]/route.ts`: Added `/readme` handling in the live GitHub / demo fallback.
- `tests/test_introduction.py`: Added unit/API tests for `_condense_readme`, `get_repository_readme`, HTML stripping, and the `/readme` endpoint.

### Phase 3 — Editorial Repository Overview & README Drawer (`#10`)
- `frontend/src/lib/repoIntroduction.ts`: Added `RepositoryReadmeResponse`, `MarkdownBlock`, `parseSafeMarkdownBlocks`, `buildEditorialSummary`, and image-token stripping in `tokenizeSafeMarkdown`.
- `frontend/src/components/app/ReadmeReaderDrawer.tsx` *(new)*: Lazy-fetches `/api/repositories/by-name/{owner}/{repo}/readme?sha={sha}` when opened, caches per `owner/repo@sha`, renders Markdown blocks via React elements only (no `dangerouslySetInnerHTML`), handles loading/empty/error states via `StateNotice`, and links to `source_url`.
- `frontend/src/components/app/RepositoryIntroduction.tsx`: Redesigned as an editorial `"How this repository works"` section (`aria-label="Repository introduction"`) using `tokens.css` variables, source `Badge`, grounded summary, key entry points, and a `Read README` / `View generated overview` button opening `ReadmeReaderDrawer` without unmounting the graph.

### Phase 3B — Shell, Loader, Timeline & Marketing Pages (`#11`)
- `frontend/src/components/app/RepoShell.tsx`: Migrated all rgba/hex colors to `tokens.css`; replaced the glowing green status dot with shared `Badge`; styled the snapshot popover and Copy action with `Button` and tokens.
- `frontend/src/components/app/OrbLoader.tsx`: Replaced hard-coded hex/rgba colors with `--dust`, `--bone`, `--silt`, `--accent-graph-border`, `--edge-incoming-border`, and `--line-strong`.
- `frontend/src/components/ui/ProvenanceLegend.tsx`: Replaced hard-coded SVG hex colors with `var(--verdigris)`, `var(--dust)`, and `var(--madder)`.
- `frontend/src/components/app/StrataTimeline.tsx`: Replaced hard-coded hex/rgba colors with `var(--bone)`, `var(--ochre)`, and `var(--soil-0)`.
- `frontend/src/components/motion/VoidNebulaCanvas.tsx`: Replaced cold white/black literals with `--soil-0`, `--soil-1`, `color-mix(...)`, and dynamic `--bone` RGB particle rendering.
- `frontend/src/app/limits/page.tsx`: Adopted shared `Panel`, `Button`, `StateNotice`, and `tokens.css` variables.
- `frontend/src/app/how-it-works/page.tsx`: Adopted `Panel` surfaces for pipeline stages and edge provenance legend.
- `frontend/src/app/page.tsx`: Aligned hero settle and demo repo switcher animations with `DURATIONS`, `MOTION_EASE`, `INSTANT_TRANSITION`, `panelSlideVariants`, and `useReducedMotion()`.

### Phase 4 — Graph Workspace & State Notices (`#13`)
- `frontend/src/components/app/ArchitectureGraph.tsx`: Migrated all 23 hard-coded hex/cool-purple colors onto warm-dark `tokens.css` variables; removed the floating `"How <repo> works"` overlay card and `"Safe Removal"` sidebar box; removed `.ca-arch-idle-flow` so idle graphs have zero continuous edge animations; restricted `<filter>` attributes to active/lit nodes and edges; set workspace height to `calc(100dvh - 53px)` (`minHeight: 540px`).
- `frontend/src/components/app/GraphView.tsx`: Migrated all 11 hard-coded hex colors to `tokens.css` variables and initialized `selectedEdge` to `null` for zero idle edge animations.
- `frontend/src/app/r/[owner]/[repo]/page.tsx`: Replaced inline error/failed/empty blocks with shared `StateNotice` and `Button` while keeping `OrbLoader` for indexing.

### Phase 5 — Context Inspector & Investigation Panels (`#12`)
- `frontend/src/components/app/ContextInspector.tsx`: Migrated all hard-coded colors to `tokens.css`, applied `DURATIONS.panel` / `MOTION_EASE` / `panelSlideVariants` with `useReducedMotion()`, replaced bordered-card wrappers on dependency rows with `.ca-btn-ghost` surface/hover rows, and adopted `IconButton` and `Badge`.
- `frontend/src/components/app/HistoricalContextPanel.tsx`: Migrated all hard-coded colors to `tokens.css` and adopted `Badge`, `Button`, and `StateNotice`.
- `frontend/src/components/app/ChangeInvestigationPanel.tsx`: Migrated all hard-coded colors to `tokens.css` and adopted `Badge`, `Button`, and `StateNotice`.
- `frontend/src/components/app/EvidenceList.tsx`: Migrated all hard-coded colors to `tokens.css` and replaced evidence-class pills with `Badge`.

---

## 2. Test, Build & Scan Results

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| TypeScript check | `cd frontend && npm run typecheck` | **PASSED** (0 errors) | `tsc --noEmit` |
| ESLint check | `cd frontend && npm run lint` | **PASSED** (0 warnings/errors) | `next lint` |
| Clean Next.js build | `Remove-Item -Recurse -Force .next; npm run build` | **PASSED** (exit 0) | Checked running `node.exe` processes first (no Next dev server holding `.next/server`); clean `.next` removal + `next build` compiled all 17 routes cleanly. |
| Backend pytest suite | `.\.venv\Scripts\python.exe -m pytest -v` | **PASSED** (88 passed, 1 Starlette deprecation warning) | Includes all 7 tests in `tests/test_introduction.py`. |
| Bundle secret scan | `.\.venv\Scripts\python.exe tests\check_bundle_secrets.py` | **PASSED** | Output: `Frontend bundle secret scan clean.` |
| Hard-coded hex scan | PowerShell `Select-String "#[0-9a-fA-F]{3,8}\b"` across `frontend/src/` (excluding `tokens.css`) | **PASSED** (0 matches) | Down from **152** occurrences in `UI_UX_AUDIT.md`. |
| Playwright E2E (`stage_d_lock.spec.ts` + `hardening.spec.ts`) | `cd frontend && npx playwright test tests/stage_d_lock.spec.ts tests/hardening.spec.ts --reporter=list` | **4 passed, 2 failed** | `stage_d_lock.spec.ts`: 3/3 passed. `hardening.spec.ts`: 1/3 passed (`reduced motion disables edge animation`); 2/3 failed (`encode/httpx` and `fastapi/full-stack-fastapi-template`) at `hardening.spec.ts:25` (`expect(await graph.locator(".ca-arch-idle-flow").count()).toBeGreaterThan(0)` — see Section 4). |

---

## 3. Before vs. After Performance & UX Metrics

Baseline ("Before") values are from `UI_UX_AUDIT.md` (`1280x800` Chromium). After values were captured against `next start` (`1280x800` desktop + `375x812` mobile + `prefers-reduced-motion: reduce`) using a temporary verification script outside the repository.

| Metric / Route | Before (`UI_UX_AUDIT.md`) | After (`next start`) |
| --- | --- | --- |
| `/` (`home`) long tasks | 1 (`226 ms`) | **0** (`[]`) |
| `/` (`home`) `scrollHeight` | `896` | `896` (`991` on `375x812` mobile) |
| `/how-it-works` long tasks | 1 (`106 ms`) | **0** (`[]`) |
| `/how-it-works` `scrollHeight` | `1354` | `1389` |
| `/limits` long tasks | 1 (`115 ms`) | **0** (`[]`) |
| `/limits` `scrollHeight` | `1850` | `2021` |
| `/r/encode/httpx` idle `activeAnimations` | `41` | **0** |
| `/r/encode/httpx` idle `filterAttrs` | `41` | **0** |
| `/r/encode/httpx` idle `pulseBeams` | N/A | **0** |
| `/r/encode/httpx` idle long tasks | 3 (`139 ms`, `70 ms`, `51 ms`) | **0** (`[]`) |
| `/r/encode/httpx` idle `scrollHeight` | `1404` | `1275` |
| `/r/encode/httpx` hover/click `hoverMs` | `287 ms` | **`153 ms`** |
| `/r/encode/httpx` hover/click `activeAnimations` | N/A | `26` (0 under `prefers-reduced-motion: reduce`) |
| `/r/encode/httpx` hover/click `pulseBeams` | `13` | `13` (on active/selected edges only) |
| `/r/encode/httpx` hover/click `filterAttrs` | `41` | `41` (active/lit elements only) |
| `/r/encode/httpx` hover/click long tasks | 2 (`59 ms`, `72 ms`) | **0** (`[]`) |
| `Read README` drawer + state preservation | Not implemented | Verified: `Read README` opens `ReadmeReaderDrawer` (`3318` chars rendered), `Escape` closes cleanly, graph SVG (`1`) and open inspector (`1`) preserved, `0` page errors. |

After-screenshots saved to:  
`C:\Users\anubh\.gemini\antigravity\brain\7c55f4c1-252a-4e55-8427-0bf349ea1520\scratch\screenshots-after\` (`home.png`, `how-it-works.png`, `limits.png`, `repo-graph-idle.png`, `repo-inspector.png`, `repo-overview.png`, `repo-readme-drawer.png`, `mobile-home.png`, `mobile-repo-graph.png`).

---

## 4. Known Limitations & Failing Checks

1. **`frontend/tests/hardening.spec.ts` (2 failing tests):**
   - `indexed demo graph and interactions: encode/httpx` and `indexed demo graph and interactions: fastapi/full-stack-fastapi-template` fail at line 25:
     ```ts
     expect(await graph.locator(".ca-arch-idle-flow").count()).toBeGreaterThan(0);
     ```
   - **Cause:** Phase 4 intentionally removed `.ca-arch-idle-flow` from `ArchitectureGraph.tsx` so idle graphs have zero continuous edge animations (`activeAnimations: 0`). The existing test assertion in `hardening.spec.ts` was not modified during verification and still expects `.ca-arch-idle-flow` to be present on idle graphs. Updating that assertion to `toHaveCount(0)` (or removing it) is a one-line follow-up if desired.
2. **Windows `.next/server` file lock:**
   - No Next.js dev server was holding `.next/server` during verification, and removing `.next` prior to `npm run build` resolved the previous `ENOENT` build error cleanly. If a `next dev` process is running concurrently on Windows, stop it before running `npm run build`.

---

## 5. Exact Local Run Commands

### Backend API
```powershell
.\.venv\Scripts\python.exe -m uvicorn commit_archaeology.api.app:app --host 127.0.0.1 --port 8000
```

### Frontend (Production Build & Start)
```powershell
cd frontend
npm run build
npm run start -- -H 127.0.0.1 -p 3000
```

### Verification Suite
```powershell
# Backend tests & secret scan (from repo root)
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe tests\check_bundle_secrets.py

# Frontend typecheck, lint, and Playwright
cd frontend
npm run typecheck
npm run lint
npx playwright test tests/stage_d_lock.spec.ts tests/hardening.spec.ts
```
