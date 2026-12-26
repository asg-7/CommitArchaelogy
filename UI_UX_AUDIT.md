# Commit Archaeology — Phase 0 UI/UX, Motion & Consistency Audit (`UI_UX_AUDIT.md`)

**Audit Date:** 2026-12-26  
**Branch:** `main`  
**Commit SHA:** `694ea727214602a26f5a229bed98f66d8fa300f5`  
**Scope:** Read-only Phase 0 audit of all frontend routes, design tokens, typography, shared components, motion/animations, graph workspace sizing, README/overview area, and baseline performance/build status. Zero application source files modified.

---

## 1. Git & Baseline Build/Check Status

- **Working Tree (`git status --short`):** Pre-existing uncommitted hardening/introduction changes across `design/tokens.css`, `frontend/src/...`, `src/commit_archaeology/...`, `FINAL_HARDENING_AUDIT.md`, `SECURITY_IMPLEMENTATION_AUDIT.md`, and `tests/test_introduction.py`.
- **`npm run typecheck`:** **PASSED** (`tsc --noEmit`, 0 errors).
- **`npm run lint`:** **PASSED** (`next lint`, 0 warnings/errors).
- **`npm run build`:** **FAILED** on Windows due to a file lock inside `.next/server` (`ENOENT: ... export/500.html -> server/pages/500.html` and `pages-manifest.json`). Needs clean `.next` removal when no process holds `.next/server`.
- **Playwright baseline capture (`1280×800`, `next dev` on `127.0.0.1:3011`):**
  - `home` (`/`): 0 page errors, `bodyBg: rgb(11, 10, 9)`, `bodyFont: Instrument Sans`, `h1Font: Bricolage Grotesque Variable` (`70.4px`), 1 long task (`226 ms`), `scrollHeight: 896`.
  - `limits` (`/limits`): 0 page errors, 1 long task (`115 ms`), `scrollHeight: 1850`.
  - `how-it-works` (`/how-it-works`): 0 page errors, 1 long task (`106 ms`), `scrollHeight: 1354`.
  - `repo-graph` (`/r/encode/httpx`): 0 page errors, `activeAnimations: 41`, 3 load long tasks (`139 ms`, `70 ms`, `51 ms`), `scrollHeight: 1404`.
  - `graphInteraction` (hover + click node + inspector open): `hoverMs: 287`, `svgNodes: 19`, `svgPaths: 95`, `pulseBeams: 13`, `filterAttrs: 41`, `longTasksAfterHoverClick: [59 ms, 72 ms]`.

Baseline screenshots captured to `.gemini/antigravity/brain/7c55f4c1-252a-4e55-8427-0bf349ea1520/scratch/screenshots/`:
`home.png`, `limits.png`, `how-it-works.png`, `repo-graph.png`, `repo-inspector.png`, `repo-overview.png`.

---

## 2. Route & Shell Inventory

| Route | Layout / Shell | Primary Purpose | Consistency Notes |
| --- | --- | --- | --- |
| `/` (`app/page.tsx`) | `MarketingNav` + `MarketingFooter` | Landing + repo URL input + rotating demo links | Uses `VoidNebulaCanvas`, `--soil-0`, `--bone`, `--font-display` (`70.4px`). |
| `/explore` (`app/explore/page.tsx`) | `MarketingLanding` (`MarketingNav` + `Footer`) | Alternate marketing/demo showcase (`httpx`) | Duplicates landing pattern with `ParallaxStrata` and `70.4px` H1. |
| `/how-it-works` (`app/how-it-works/page.tsx`) | `MarketingNav` + `MarketingFooter` | Pipeline stages + edge provenance legend | Uses `--soil-0` and `ca-container`, clean editorial rows. |
| `/limits` (`app/limits/page.tsx`) | `MarketingNav` + `MarketingFooter` | Static boundaries, operational caps, removal form | Uses `MarketingNav`; inline `<input>`/`<button>` styling instead of shared primitives. |
| `/r/[owner]/[repo]` (`app/r/[owner]/[repo]/page.tsx`) | `RepoShell` | **Primary repository graph workspace** + `RepositoryIntroduction` | Mixes `--soil-*` with cool-purple `#0D0C12` inspector, radial purple canvas glow, floating `"How httpx works"` metric card. |
| `/r/[owner]/[repo]/explore` | `RepoShell` | File tree + source viewer | Separate shell sub-layout and inline styles. |
| `/r/[owner]/[repo]/graph` | `RepoShell` | Focused neighbourhood `GraphView` | Separate graph component with its own inline palette. |
| `/r/[owner]/[repo]/history` | `RepoShell` | Commit timeline + diff compare | Separate inline form/button styles. |
| `/r/[owner]/[repo]/impact` | `RepoShell` | Standalone impact trace | Separate inline styles. |
| `/r/[owner]/[repo]/ask` | `RepoShell` | Grounded Q&A page | Separate inline styles. |
| `/r/[owner]/[repo]/signals` | `RepoShell` | Code signals | Separate inline styles. |
| `/rejected-idea`, `/dependency-upgrade`, `/repo-liveness`, `/design-lock` | Standalone `<main>` (no `MarketingNav`) | Legacy verdict/reference pages | Bypass `MarketingNav` / `AppShell` entirely. |

---

## 3. Design Tokens, Fonts & Hard-Coded Colour Audit

### 3.1 Fonts (`frontend/src/app/layout.tsx` & `tokens.css`)
- **Loaded once in `layout.tsx`:** `@fontsource-variable/bricolage-grotesque`, `@fontsource/instrument-sans` (`400`, `500`, `600`), `@fontsource/commit-mono` (`400`, `500`).
- **Tokens:** `--font-display`, `--font-sans`, `--font-mono` are defined in `tokens.css` and verified active in Chromium (`home`, `limits`, `how-it-works`, `repo-graph`).
- **Gap:** `tokens.css` defines `--accent-graph`, `--accent-graph-soft`, `--accent-graph-border`, `--edge-idle`, `--edge-incoming`, `--edge-outgoing`, but lacks `--surface-elevated`, `--surface-overlay`, `--text-primary`, `--text-secondary`, `--text-muted`, `--accent-graph-glow`, and shared motion tokens (`--dur-panel`, etc. are partially defined).

### 3.2 Hard-Coded Hex Colours Bypassing Tokens (`152` occurrences)
Scan of `frontend/src/` (excluding `tokens.css`):
- `ChangeInvestigationPanel.tsx`: **43** (`#FCA5A5`, `#FBBF24`, `#6FB8A4`, `#A1A1AA`, `#C4B5FD`, etc.)
- `HistoricalContextPanel.tsx`: **35**
- `ArchitectureGraph.tsx`: **23** (`rgba(13, 12, 18, 0.9)`, `#EDE9FE`, `#C9C8D4`, `#848394`, `#7E7D91`, `#D4D3E0`, `#5B5A70`, `#FBBF24`, `#A1A1AA`, `#8B5CF6`, `#121119`)
- `EvidenceList.tsx`: **13**
- `GraphView.tsx`: **11**
- `ContextInspector.tsx`: **9**
- `ProvenanceLegend.tsx`: **7**
- `globals.css`: **4**
- `OrbLoader.tsx`: **3**
- `StrataTimeline.tsx`: **3**
- `VoidNebulaCanvas.tsx`: **1**

### 3.3 Visual & UX Findings from Baseline Screenshots
1. **Repository workspace colour drift (`repo-graph.png`, `repo-inspector.png`):**
   - Center stage uses a noticeable purple radial gradient (`rgba(124, 58, 237, 0.13)`) and cool-black inspector (`rgba(13, 12, 18, 0.9)`).
   - `"Safe Removal"` sidebar card and `"How httpx works"` floating overlay card add bordered-card clutter and display `"60 Components | 41 Connections"` right over the graph canvas.
2. **Header status pill (`RepoShell.tsx`):**
   - `"Indexed"` pill uses hard-coded `rgba(74, 222, 128, 0.08)` green with a glowing dot (`box-shadow: 0 0 8px rgba(74, 222, 128, 0.7)`).
3. **Graph animation & SVG filter cost (`repo-graph.png`):**
   - 41 `<filter>` attributes and 13 `.ca-arch-pulse-beam` active animations on hover/click, contributing to `59 ms` and `72 ms` long tasks after hover/click.
4. **Bottom Repository Overview & README (`repo-overview.png`):**
   - Currently renders `RepositoryIntroduction` as a bordered card with uppercase micro-labels (`WHAT IT IS USED FOR`, `MAIN FUNCTIONALITY`, `KEY ENTRY POINTS`), extracts `"Install HTTPX using pip:"` as the purpose for `encode/httpx`, and has **no `Read README` button or dedicated README reader drawer/modal**.
   - `introduction.py` does not expose a dedicated README content endpoint for safe on-demand reading.

---

## 4. Duplicate Primitives & Motion Gaps

- **Missing shared UI primitives:** `Button` (only `.ca-btn` CSS classes exist; `RepoShell`, `ArchitectureGraph`, `ContextInspector`, `LimitsPage` all hand-roll inline `<button>` styles), `Panel`, `Badge`/`StatusLabel`, `Drawer`/`Modal`, `Skeleton`, `EmptyState`, `ErrorState`.
- **Motion tokens:** `MotionConfig reducedMotion="user"` is wired in `layout.tsx`, and `ModeSelector.tsx` has a spring indicator, but there is no shared `frontend/src/lib/motion.ts` defining `instant`, `fast`, `normal`, `panel`, `page`, `graph`, `reveal` variants for consistent button press, drawer slide, popover fade, and route settle.
- **Route transitions:** `DescentLink` + `viewTransition.ts` exist for View Transitions API, but sub-pages like `/limits` and `/r/[owner]/[repo]` don't share a unified `PageTransition` wrapper.

---

## 5. Proposed File-Level Plan (Phases 1–6)

See the companion Implementation Plan artifact (`implementation_plan.md`) for the detailed Phase 1–6 file-level changes, component refactoring, README reader design, and verification plan.
