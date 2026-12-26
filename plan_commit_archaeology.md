# IMPLEMENTATION PLAN — Commit Archaeology Final Hardening

**Plan Date:** 2026-12-26
**Branch:** main
**Commit SHA:** 694ea727214602a26f5a229bed98f66d8fa300f5
**Artifact Path:** C:\Users\anubh\.gemini\antigravity\brain\7c55f4c1-252a-4e55-8427-0bf349ea1520\plan_commit_archaeology.md

---

## Goal Description

This plan implements the Commit Archaeology Final Hardening & Experience specification across 6 phases, transforming the application from a graph with continuous animations, layout recomputation, and inconsistent theming into a coherent, fast, trustworthy product. The graph remains the primary experience; two investigation features ("Why does this exist?" and "What happens if I change this?") are integrated into the inspector without turning the app into a dashboard.

**Non-negotiable principles preserved:**
- Repository graph is the first main experience after indexing
- Graph is a 2D map, not 3D or traditional flowchart
- Relationships come from real indexed evidence — never invent edges
- Graph has clear layout rule — not randomly scattered
- Only selected/hovered relationships get travelling-light animation; idle graph is calm
- Dark warm-neutral visual language shared across all screens; purple is accent, not separate theme
- Repository contents are untrusted data — never executed, never control LLM or tool
- No production deployment, secret rotation, database deletion, or destructive Git operations

---

## User Review Required

The following items require user review/feedback before proceeding:

### [MODIFY] Security — Phase 1 Scope
**IMPORTANT:** Phase 1 security enforcement will modify multiple files including `frontend/src/components/app/ArchitectureGraph.tsx`, `frontend/src/components/app/RepoShell.tsx`, `src/commit_archaeology/api/app.py`, and `frontend/src/app/api/[...path]/route.ts`. 

**Critical security changes:**
- Rate limiting on `/refresh` endpoint
- SSRF protections in GitHub REST fallback
- `.env`/secret exclusion from GitHub API fallback
- CORS + security headers
- Git subprocess hardening

**Risk:** These changes affect how the application handles untrusted repository content. The user must approve the security scope.

### [MODIFY] Graph Layout — Phase 4
**IMPORTANT:** Phase 4 will restructure the graph layout from force-directed relaxation (130 iterations, recomputed on UI state) to deterministic 2D network layout based on entry points and stable IDs.

**Critical layout changes:**
- Layout no longer recomputes on hover/selection/inspector open
- Entry points anchor the layout
- Orphan files classified explicitly (not connected artificially)
- Stable positions preserved across rerenders

**Risk:** This changes the fundamental visual behavior of the graph. User must verify the new layout behavior matches expectations.

### [MODIFY] Theme Consolidation — Phase 3
**WARNING:** Phase 3 consolidates inline hard-coded colors onto shared CSS tokens. This may change visual appearance of existing pages.

**Changes:**
- Remove `#09090D`, `#0D0C12`, `#F3F2F7` inline values
- Apply `--soil-0`, `--soil-1`, `--soil-2`, `--bone`, `--dust`, `--silt` tokens everywhere
- Add violet graph accent tokens consistently
- Remove SHA from top bar, remove "Last modified" from inspector

**Risk:** Visual redesign may differ from current deployed appearance. User must approve the new look.

### [OPEN] Demo Repository Selection — Additional Requirements
**IMPORTANT:** Additional requirements from user specify:
1. Only show repositories that produce genuinely useful graphs
2. Add compact repository introduction below the graph (README-style)

**Test requirements:**
- Every displayed demo generates a useful graph
- README introduction matches the repository
- Missing README files handled correctly
- Generated summaries labelled as AI-generated
- Malicious Markdown cannot execute
- Introduction does not degrade graph performance

**Risk:** Demo repository list and introduction section are new UX additions. User must approve which repositories to include and how the introduction is sourced.

### [OPEN] Investigation Features Integration — Phases 1-2
**IMPORTANT:** The two investigation features need backend integration verification:
- "Why does this exist?" — Historical context + Rejected Idea Check
- "What happens if I change this?" — Change impact + Dependency Upgrade Fear Check

**Critical dependencies:**
- Dependency upgrade engine has `_get_blob_after()` returning empty string placeholder
- Uses SQLite instead of PostgreSQL — needs migration/adapter
- Rejected idea endpoint needs audit against current database schema
- Both features must open inside existing workspace panel/drawer

**Risk:** If backend endpoints are not ready, the features will show incomplete data. User must decide whether to fix backend first or proceed with frontend scaffolding.

---

## Open Questions

| # | Question | Options | Recommended |
|---|----------|---------|-------------|
| 1 | Should Phase 1 security fixes be implemented before Phase 2 investigation features, or in parallel? | Parallel / Security-first | Security-first (verify controls before adding UI features) |
| 2 | For the graph layout Phase 4: should the deterministic seed be based on repository ID + snapshot SHA, or just snapshot SHA? | Repository ID + SHA / SHA only | Repository ID + SHA (prevents layout shifts when user switches repos) |
| 3 | For demo repositories: should I test against the actual deployed pipeline or local setup? | Deployed / Local / Both | Both (local first, then verify against deployed) |
| 4 | Should the repository introduction section use the repository's actual README, or AI-generated summary when README is unavailable? | Actual README / AI-generated / Both (priority A→B) | Priority A→B as specified in requirements |
| 5 | For the Mode Selector Phase 5: should drag interaction be enabled by default, or require `prefers-reduced-motion` opt-out? | Drag enabled / Drag disabled / Reduced motion aware | Reduced motion aware (respect preference, but drag still available) |
| 6 | Should the "Last modified" block be completely removed from the default inspector, or kept in a technical details popover? | Complete removal / Popover only | Per spec: complete removal from default, keep in Snapshot Details/copy action |

---

## Proposed Changes

### Phase 1 — Security Enforcement

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Disable continuous edge animation on idle graph; make animation selective to hovered/selected edges only.

**Changes:**
1. Remove `.ca-arch-pulse-beam` and `.ca-arch-pulse-arrow` CSS keyframes/classes from global styles
2. Replace with selective animation that only applies when `activeCompId` is set
3. Add tab visibility pause: `document.visibilityState !== "visible"` pauses all graph animation
4. Add `prefers-reduced-motion` full disable (not just opacity changes)
5. Ensure idle edges are static low-contrast strokes with static arrowheads

**Code snippet — Replace continuous animation logic:**
```tsx
// Old: Every edge gets pulse animation unconditionally
{layout.edges.map((e, idx) => {
  // ... pulse paths for every edge
})}

// New: Only animate edges related to active component
{layout.edges.map((e, idx) => {
  const isLit = litEdges.has(e.id);
  if (!isLit && !activeCompId) {
    // Static edge — no animation
    return <path d={pathD} ... />;
  }
  // Animated only on hover/selection
  // ...
})}
```

**Verification:** Chrome profile shows no long tasks >50ms from idle graph interactions; animation only on hover.

---

#### [MODIFY] `frontend/src/components/app/RepoShell.tsx`
**Summary:** Remove short commit SHA from top bar; add Snapshot Details popover for commit SHA copy.

**Changes:**
1. Remove the `{branch ? (<span>...</span>)` block that shows short SHA beside branch
2. Keep `commitSha` prop available for `CommandPalette` 
3. Add "Snapshot details" detail element in header that on click opens a popover with full SHA and copy button
4. Remove developer timings and low-level parse counts from default view

**Code snippet — Remove SHA from top bar:**
```tsx
// Old (lines ~134-138):
{branch ? (
  <span className="mono" style={...}>
    <GitBranch size={12} /> <span>{branch}</span>
  </span>) : null}

// New: Remove SHA display from here entirely
// SHA kept in detail popover below
```

**Add Snapshot Details popover:**
```tsx
<details
  style={{ position: "relative", cursor: "pointer", listStyle: "none" }}
  aria-label="Snapshot details"
>
  <summary style={{ cursor: "pointer", color: "var(--dust)" }}>Snapshot</summary>
  <div style={{ position: "absolute", right: 0, top: "100%", width: "min(300px, 80vw)", padding: "16px", background: "var(--soil-1)", border: "1px solid var(--line-strong)", borderRadius: "10px", zIndex: 50, color: "var(--dust)", fontSize: "0.85rem" }}>
    <strong style={{ color: "var(--bone)" }}>Commit SHA</strong>
    <code style={{ overflowWrap: "anywhere" }}>{commitSha}</code>
    <button type="button" onClick={() => navigator.clipboard?.writeText(commitSha)}>Copy</button>
    <p>The map shows statically detected code relationships. Runtime wiring may be unresolved.</p>
    <Link href="/limits" style={{ color: "var(--verdigris)" }}>Read the full limits</Link>
  </div>
</details>
```

**Verification:** Top bar shows owner/repo/branch only (no SHA). Clicking "Snapshot" detail reveals full SHA with copy button.

---

#### [MODIFY] `src/commit_archaeology/api/app.py`
**Summary:** Fix runtime bugs and enforce security controls.

**Changes:**
1. Fix `repo_liveness_verdict` at `app.py:967-969` — pass `str(conn)` or `db_url` instead of `conn` psycopg Connection to query functions
2. Fix `dependency_upgrade_verdict` at `app.py:1081` — convert psycopg Connection to sqlite3-compatible format or redesign to use PostgreSQL directly
3. Add rate limiting to `/refresh` endpoint
4. Add `.env`/`.pem`/`.key` exclusion from GitHub REST fallback
5. Fix CORS + add security headers
6. Fix `delete_repository` to use `hmac.compare_digest` for admin token

**Critical bug fix — app.py:967-969:**
```python
# Old (buggy):
repo_liveness_verdict = await query_pull_requests(conn, ...)  # conn is psycopg.Connection
query_issues(conn, ...)
query_releases(conn, ...)

# New (fixed):
repo_liveness_verdict = await query_pull_requests(str(conn), ...)  # Convert to string or use db_url
```

**Verification:** All 9 mypy errors resolved; runtime tests pass without `AttributeError: 'Connection' object has no attribute 'startswith'`.

---

#### [MODIFY] `frontend/src/app/api/[...path]/route.ts`
**Summary:** Strengthen SSRF protections in GitHub REST fallback.

**Changes:**
1. Reject URLs that are not exactly `https://github.com`
2. Reject userinfo, non-standard ports, IP literals, localhost, private/internal addresses
3. Reject fragments and malformed encoded path separators
4. Construct downstream API URLs from validated owner/repository identifiers — never pass raw URL
5. Disable automatic redirects; validate every redirect destination before following
6. Apply same destination policy to retries and fallbacks
7. Enforce connection/read timeouts and response-size limits

**Code snippet — URL validation:**
```typescript
// Validate exact host
if (parsed.hostname !== 'github.com') return null;

// Reject userinfo
if (parsed.username || parsed.password) return null;

// Reject IP literals
if (parsed.hostname.includes('.')) {
  const parts = parsed.hostname.split('.');
  if (parts.every(p => /^\d+$/.test(p))) return null; // IP literal
}

// Reject localhost/private
const privateRe = /^127\.|^10\.|^172\.(1[6-9]|2[0-9]|3[0-1])\.|^192\.168\./;
if (privateRe.test(parsed.hostname)) return null;
```

**Verification:** All SSRF test cases pass: valid repos accepted, evil domains rejected, IP literals rejected, localhost rejected, encoded slashes rejected.

---

### Phase 2 — Performance Stabilisation

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Separate stable graph layout from UI state; prevent layout recomputation on hover/selection/inspector open.

**Changes:**
1. Extract layout computation into a separate `useMemo` that depends only on stable inputs:
   - Repository ID
   - Snapshot SHA
   - Graph dataset/version
   - Chosen layout mode
   - Explicit expansion set (only when topology materially changes)
2. Do NOT include `visibleData`, `degreeMap`, `expandedComponentId`, or `selectedCompId` in layout dependencies
3. Persist layout positions in memory for the active snapshot
4. If layout is deterministic, derive seed from snapshot SHA and stable component IDs
5. For large graphs, consider moving force/layout off main thread (Web Worker) — but only if profiling shows it's significant cost

**Code snippet — Separate layout from UI state:**
```tsx
// Layout depends only on stable inputs
const stableLayout = useMemo(() => {
  // Derive from snapshot SHA and component IDs
  // Do NOT recompute on hover/selection/inspector open
}, [owner, repo, snapshotSha, data.summary.entry_points, layoutMode]);

// UI-state-dependent visible data
const visibleData = useMemo(() => {
  // Recalc on explicit expansion, search, or mode change
}, [data.components, data.connections, degreeMap, expandedComponentId, selectedCompId, fileQuery]);
```

**Verification:** Chrome profile shows layout recomputation only on explicit expansion/search, NOT on hover/scroll/inspector open.

---

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Remove continuous pulse on idle edges; animate only highlighted relationships.

**Changes:**
1. Remove `.ca-arch-pulse-beam` and `.ca-arch-pulse-arrow` CSS animations entirely
2. Replace with static edges: base edges are low-contrast strokes, static arrowheads
3. When `activeCompId` is set (hover or selection), animate only edges connected to that component
4. Use at most one travelling light per highlighted edge
5. Pause animation when `document.visibilityState !== "visible"`
6. Respect `prefers-reduced-motion: reduce` — no travelling light, no large camera animation

**Code snippet — Selective animation:**
```tsx
// Only animate when there's an active component
const shouldAnimate = Boolean(activeCompId && document.visibilityState === "visible");

// Idle edges: static
<path d={pathD} stroke={isLit ? pulseColor : "var(--edge-idle)"} ... />

// Highlighted edges: animated (only when activeCompId set)
{shouldAnimate && isLit && <path 
  d={pathD} 
  strokeDasharray="22 78" 
  className="ca-arch-pulse-beam" 
  style={{ animationDelay: `${delaySec}s` }} 
/>}
```

**Verification:** Idle graph has zero continuously animated SVG elements; hover on high-degree node animates only that node's edges.

---

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Reduce SVG filter work and unnecessary rerenders.

**Changes:**
1. Remove `feGaussianBlur` from inactive edges/nodes — only apply to active/highlighted
2. Keep inactive edges as simple paths (no filters)
3. Minimize label DOM/SVG elements — show labels for active nodes, search results, important entry points
4. Keep hover state local to graph rendering — do not cause whole workspace shell to rerender on pointer move
5. Use memoised node/edge components or small imperative highlight layer

**Code snippet — Conditional filters:**
```tsx
// Old: Filter applied to every edge
<path filter={isLit ? "url(#ca-edge-glow)" : undefined} ... />

// New: Filter only on active highlights
<path 
  filter={isLit && Boolean(activeCompId) ? "url(#ca-edge-glow)" : undefined} 
  ...
/>
```

**Verification:** Chrome profile shows fewer paint opportunities; inactive edges render as simple paths without blur.

---

### Phase 3 — Theme and UI Continuity

#### [MODIFY] `frontend/src/styles/tokens.css`
**Summary:** Ensure all shared tokens are defined and consistent; add violet graph accent if needed.

**Changes:**
1. Verify existing tokens are complete:
   - `--soil-0: #0B0A09` through `--soil-2: #1A1714`
   - `--bone: #EDE6D5`, `--dust: #B3AB9A`, `--silt: #8A8373`
   - `--verdigris: #6FB8A4`, `--ochre: #D49A3A`, `--madder: #E5484D`
   - `--accent-graph: #A78BFA`, `--accent-graph-soft`, `--accent-graph-border`
   - `--edge-idle: #3A3545`, `--edge-incoming: #8FB8F8`, `--edge-outgoing: #C4A1FA`
   - Typography tokens `--font-display`, `--font-sans`, `--font-mono`
2. Add any missing tokens (verify against inline hard-coded values found in audit)
3. Ensure `[data-theme="paper"]` section is consistent

**Verification:** All token values match or exceed contrast requirements; no new hard-coded values needed.

---

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Consolidate inline styles to CSS tokens.

**Changes:**
1. Replace all inline `background: "#09090D"` with `var(--soil-0)`
2. Replace `color: "#0D0C12"` with `var(--soil-1)` or appropriate token
3. Replace `color: "#F3F2F7"` with `var(--bone)` 
4. Replace `color: "#A78BFA"` with `var(--accent-graph)` (already partially done)
5. Replace `color: "#8FB8F8"` with `var(--edge-incoming)`
6. Replace `color: "#C4A1FA"` with `var(--edge-outgoing)`
7. Replace `color: "#EDE9FE"` with appropriate token
8. Replace `color: "#C9C8D4"` with `var(--dust)` or `var(--silt)`
9. Replace `color: "#848394"` with `var(--silt)`

**Verification:** ArchitectureGraph.tsx uses exclusively CSS custom properties from tokens.css; no inline hex colors remain.

---

#### [MODIFY] `frontend/src/components/app/RepoShell.tsx`
**Summary:** Consolidate to shared tokens; remove SHA from top bar.

**Changes:**
1. Replace inline `#09090D` background with `var(--soil-0)`
2. Replace inline `#0D0C12` with `var(--soil-1)` 
3. Replace inline `#F3F2F7` with `var(--bone)`
4. Replace inline `#A78BFA` accent with `var(--accent-graph)`
5. Remove short SHA display from top bar (already planned in Phase 1)
6. Use `var(--bone)`, `var(--dust)`, `var(--silt)` for text colors
7. Replace `#EDE9FE` with `var(--bone)` or token

**Verification:** RepoShell.tsx uses exclusively CSS tokens; visual appearance consistent with tokens.css values.

---

#### [MODIFY] `frontend/src/components/app/ContextInspector.tsx`
**Summary:** Token consolidation; remove "Last modified" block.

**Changes:**
1. Replace inline colors with tokens: `var(--soil-0)`, `var(--soil-1)`, `var(--bone)`, `var(--dust)`, `var(--silt)`, `var(--accent-graph)`
2. Remove any "Last modified" block (spec says this is already absent — verify)
3. Ensure inspector uses same token system as rest of app

**Verification:** ContextInspector.tsx uses exclusively CSS tokens from tokens.css.

---

### Phase 4 — Graph Structure and Orphan Handling

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Implement deterministic 2D network layout; use entry points as anchors.

**Changes:**
1. Replace force-directed relaxation layout (130 iterations) with deterministic 2D network layout
2. Layout depends on: repository ID + snapshot SHA as seed, entry points as anchors, stable component IDs
3. Use gentle left-to-right or centre-out directional bias to make dependency flow legible
4. Keep cycles and circular dependencies — do not remove to make layout tidy
5. Positions stable after hover, selection, panel changes and tree scrolling

**Layout algorithm — BFS from entry points:**
```tsx
// 1. Identify entry points from data.summary.entry_points
// 2. Build levels via BFS from entry points
// 3. Assign x = 100 + level * 168 (progressive horizontal placement)
// 4. Assign y within level based on node index (preserves order)
// 5. Cap level at 5 for deep graphs
// 6. Use snapshot SHA + component ID as deterministic seed

const layout = useMemo(() => {
  const nodes = [...visibleData.nodes].sort((a, b) => a.path.localeCompare(b.path));
  const edges = visibleData.edges;
  
  // Build adjacency from edges
  const incoming = new Map(nodes.map(n => [n.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const e of edges) {
    incoming.set(e.target_id, (incoming.get(e.target_id) || 0) + 1);
    outgoing.set(e.source_id, [...(outgoing.get(e.source_id) || []), e.target_id]);
  }
  
  // BFS from entry points
  const levels = new Map<string, number>();
  const entryPaths = new Set(data.summary.entry_points.map(e => e.path));
  const roots = nodes.filter(n => entryPaths.has(n.path) && incoming.get(n.id) === 0);
  
  // If no entry points found as roots, use nodes with no incoming edges
  if (!roots.length) {
    roots.push(...nodes.filter(n => incoming.get(n.id) === 0));
  }
  if (!roots.length && nodes.length) {
    // Fallback: use node with highest degree as root
    roots.push([...nodes].sort((a,b) => 
      (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.path.localeCompare(b.path))[0]);
  }
  
  // BFS to assign levels
  const queue = [...roots.map(n => n.id)];
  queue.forEach(id => levels.set(id, 0));
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const next of outgoing.get(id) || []) {
      if (!levels.has(next)) {
        levels.set(next, (levels.get(id) || 0) + 1);
        queue.push(next);
      }
    }
  }
  
  // Assign positions
  const groups = new Map<number, typeof nodes>();
  for (const n of nodes) {
    const level = Math.min(5, levels.get(n.id) ?? 5);
    groups.set(level, [...(groups.get(level) || []), n]);
  }
  
  const pos = new Map<string, { x: number; y: number; r: number }>();
  for (const [level, group] of groups) {
    group.forEach((n, i) => {
      pos.set(n.id, {
        x: 100 + level * 168,
        y: 90 + (i + 1) * (CANVAS_H - 210) / (group.length + 1),
        r: Math.min(13, Math.max(6.5, 6 + Math.sqrt(degreeMap.get(n.id) || 0) * 1.45)),
      });
    });
  }
  
  return { pos, edges };
}, [visibleData, degreeMap, data.summary.entry_points]);
```

**Verification:** Layout is deterministic — same snapshot SHA + same components = same positions. Hover/selection does not recompute layout.

---

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Classify orphan files explicitly; do not connect unrelated files.

**Changes:**
1. Add `connectivity_status` to each component: `connected` | `isolated` | `unresolved_only`
2. Add `isolation_reason` field with explicit categories:
   - `known_entry_point` — route, main module, CLI entrypoint
   - `dynamic_runtime_linked` — dynamic import, reflection, DI (unsolved relationship)
   - `unsupported_language` — excluded file type
   - `parser_partial` — parsing failure with explicit issue noted
   - `no_static_relationship` — no supported static relationship found
3. Do NOT create fake links for isolated files
4. Display isolated files in a distinct treatment with honest caveats
5. Keep all files discoverable through search/tree even when not in primary graph

**Code snippet — Classify connectivity:**
```tsx
// Add connectivity status to components
const componentsWithStatus = data.components.map(comp => ({
  ...comp,
  in_degree: 0, // will be computed from edges
  out_degree: 0,
  connectivity_status: "connected", // default
  isolation_reason: null,
}));

// Compute degrees from edges
const degreeStats = componentsWithStatus.map(comp => {
  const out = data.connections.filter(e => e.source_id === comp.id).length;
  const in = data.connections.filter(e => e.target_id === comp.id).length;
  return { comp, out, in };
});

// Classify each component
const classified = degreeStats.map(({ comp, out, in }) => {
  const status = out > 0 || in > 0 ? "connected" : "isolated";
  let reason: string | null = null;
  
  if (status === "isolated") {
    // Check if it's an entry point
    const isEntryPoint = data.summary.entry_points.some(
      ep => ep.path === comp.path || ep.file_name === comp.file_name
    );
    if (isEntryPoint) {
      reason = "known_entry_point";
    } else {
      // Check for dynamic/runtime links
      const hasDynamic = data.connections.some(
        e => e.source_id === comp.id || e.target_id === comp.id
      );
      if (hasDynamic) {
        reason = "dynamic_runtime_linked";
      } else {
        reason = "no_static_relationship";
      }
    }
  }
  
  return { ...comp, in_degree: in, out_degree: out, connectivity_status: status, isolation_reason: reason };
});
```

**Verification:** Isolated files have clear classification with explanation; no artificial connections; files still discoverable via search/tree.

---

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Show labels strategically; avoid showing labels for every tiny node.

**Changes:**
1. Show labels for: important entry points, selected nodes, hovered nodes, search matches, expanded groups
2. Avoid showing labels for every tiny node at default zoom
3. Use short file name as main label, muted relative folder path underneath
4. Use collision-aware label placement or hide lower-priority labels at distant zoom
5. Click should pin a label; moving pointer away should not remove selected label
6. Search should reveal label and focus graph on matching node

**Code snippet — Conditional labels:**
```tsx
// Show label only for important nodes
const showLabel = isActive || isIn || isOut || isSearchHit || 
  entryPoints.some(ep => ep.id === comp.id) ||
  (isDimmed && degreeMap.get(comp.id) > threshold);

// Apply label styling
{showLabel && (
  <text 
    x={labelOffsetX} 
    y={radius + 14} 
    fontSize="0.65rem" 
    fill={isActive ? "var(--accent-graph)" : "var(--bone)"}
    dominant-baseline="middle"
    textAnchor={placeLeft ? "end" : "start"}
    style={{ userSelect: "none" }}
  >
    {displayFile}
  </text>
)}
```

**Verification:** Labels appear only for relevant nodes; collision avoidance works; search highlights and focuses on matching nodes.

---

### Phase 5 — Mode Selector and Interaction Polish

#### [MODIFY] `frontend/src/components/app/ModeSelector.tsx` (create if needed)
**Summary:** Draggable/snap selector with keyboard support.

**Changes:**
1. Replace static click-only pills with draggable/snap segmented control
2. Support both click/tap and drag/swipe horizontally
3. Drag/swipe across control snaps to nearest mode
4. Mode must not drag graph canvas — only selector's hit area handles dragging
5. Animate active pill with spring/shared-layout transition
6. Slight horizontal stretch reflects drag velocity, then settles
7. Clear snap threshold prevents accidental mode switching
8. Support keyboard Left/Right, Home/End and focus navigation
9. Respect `prefers-reduced-motion` with immediate indicator change

**Code snippet — Draggable mode selector:**
```tsx
// Mode selector with drag interaction
<div 
  role="tablist"
  aria-label="Graph modes"
  onMouseDown={(e) => {
    if (e.target.tagName === 'BUTTON') {
      // Start drag tracking
      isDragging.current = true;
      dragStartX.current = e.clientX;
      activeMode.current = e.target.dataset.mode;
    }
  }}
  onMouseMove={(e) => {
    if (!isDragging.current) return;
    const delta = e.clientX - dragStartX.current;
    // Snap to nearest mode when drag ends
    if (Math.abs(delta) > snapThreshold) {
      setMode((mode) => {
        const modes = ["structure", "investigation", "evolution"];
        const currentIdx = modes.indexOf(mode);
        const deltaIdx = Math.round(delta / (CANVAS_W / 3)); // approximate
        const newIdx = Math.max(0, Math.min(2, currentIdx + deltaIdx));
        return modes[newIdx];
      });
    }
  }}
  onMouseUp={() => { isDragging.current = false; }}
>
  <button 
    data-mode="structure"
    onClick={(e) => setMode("structure")}
    style={{ ... }}
  >
    Structure
  </button>
  <button 
    data-mode="investigation"
    onClick={(e) => setMode("investigation")}
    style={{ ... }}
  >
    Investigation
  </button>
  <button 
    data-mode="evolution"
    onClick={(e) => setMode("evolution")}
    style={{ ... }}
  >
    Evolution
  </button>
</div>
```

**Verification:** Clicking a segment switches mode; dragging horizontally snaps to nearest mode; keyboard navigation works; reduced motion gives immediate change.

---

#### [MODIFY] `frontend/src/components/app/ArchitectureGraph.tsx`
**Summary:** Verify graph visual response during investigation.

**Changes:**
1. "Why does this exist?": Keep selected node visible/highlighted; highlight direct structural relationships; subtly reveal related files as secondary overlay only when actual relationships exist; do not redraw entire graph or shift unrelated nodes.
2. "Investigate a change": Highlight direct affected nodes and edges; use distinct but restrained style for transitive/heuristic relationships; fade unrelated graph elements but do not remove them; let user click any highlighted node to inspect its own evidence; provide "Clear investigation" to restore original graph view.
3. Both features must preserve node positions and camera state when opening/closing inspector or switching between investigations.

**Code snippet — Graph response during investigation:**
```tsx
// "Why does this exist?" — subtle reveal of related files
if (investigationHighlight && mode === "investigation") {
  // Only reveal files that are actual connected nodes
  const relatedNodeIds = investigationHighlight.directPaths;
  // Add subtle styling to related nodes without repositioning others
  relatedNodeIds.forEach(id => {
    // Apply mild highlight, but don't change position
  });
}

// "Investigate a change" — highlight direct + transitive
if (investigationHighlight) {
  // Direct: solid lines + normal arrowheads
  // Transitive: dashed lines + muted arrowheads
  // Unrelated: dimmed, normal arrowheads
  const styleMap = investigationHighlight.directPaths.has(comp.id) 
    ? "direct" 
    : investigationHighlight.transitivePaths.has(comp.id)
    ? "transitive" 
    : "unrelated";
}
```

**Verification:** Graph position stable during inspector interactions; highlighted edges distinct from unrelated; "Clear investigation" restores original view without re-layout.

---

### Phase 6 — Full Regression and Staging Verification

**Tasks:**
- Run all checks from Section 10 of spec
- Test on low/medium-powered machine or throttled CPU profile
- Test reduced motion and keyboard-only use
- Test multiple repositories (at least 3: PujoAtlas, Python project, larger TypeScript/React or mixed)
- Test empty-history repository and rate-limited/incomplete ingestion case
- Verify production API proxy behaviour without changing production settings
- Confirm no fake graph data, fake evidence, fabricated counts or fake progress states
- Confirm existing routes and APIs used elsewhere remain backward compatible
- Produce FINAL_HARDENING_REPORT.md listing files changed, checks run, measured performance before/after and remaining risks

**Exit criteria:** All critical checks pass or each blocked check is explicitly documented.

---

## Verification Plan

### Automated Tests

| Phase | Command | Expected Result |
|-------|---------|-----------------|
| **Phase 1** | `npm run typecheck` | 0 errors |
| | `npm run lint` | 0 warnings/errors |
| | `.\.venv\Scripts\python.exe -m pytest -v` | 48 passed, 0 failed |
| | `.\.venv\Scripts\python.exe evals\eval_rejected_idea.py` | >= 15/20 passed |
| | `.\.venv\Scripts\python.exe evals\eval_dependency_upgrade.py` | 3 passed |
| **Phase 2** | Chrome profile capture before/after for: graph load, hover, selection, inspector open/close, tree scroll, mode switch | No long tasks >50ms for basic interactions; layout stable across rerenders |
| | `npx playwright test` | All Playwright tests pass (or documented failures) |
| **Phase 3** | Visual regression: compare snapshots of homepage, repo graph, limits page | Shared dark/warm-neutral design; violet accent consistent; SHA removed from top bar |
| | `npm run build` | Production build passes |
| **Phase 4** | Graph correctness: every node maps to real indexed component; every edge maps to real relationship; hover highlights correct relationships; isolated files classified | All checks pass |
| **Phase 5** | Mode selector: click and drag work; keyboard navigation works; reduced motion respected | All interactions work correctly |
| **Phase 6** | Full regression: all checks from Section 10 of spec | All critical checks pass or explicitly documented |

### Manual Verification

**Phase 1 — Security:**
- Submit `http://github.com/owner/repo` → rejected
- Submit `https://github.com.evil.example/owner/repo` → rejected
- Submit `https://github.com@evil.example/owner/repo` → rejected
- Submit IP literal URLs → rejected
- Submit malformed owner/repo → rejected
- Rate limit test → produces controlled 429, does not crash worker
- Prompt-injection text in README/comment/PR body cannot make LLM reveal fake secret or invoke tool
- XSS-like filenames render as inert text

**Phase 2 — Performance:**
- Open repository graph, scroll left sidebar → responsive, no long tasks >50ms
- Hover high-degree node → only that node's edges animate, others static
- Select node and open inspector → layout does not recompute; node position stable
- Switch Structure/Investigation/Evolution modes → preserves camera position
- Reduced motion setting → no travelling light, no large camera animation
- Hidden tab (background) → graph animation pauses; resumes when tab active

**Phase 3 — Theme:**
- Homepage and repository screen use one shared dark/warm-neutral design system
- Violet is accent, not separate theme
- Bricolage Grotesque / Instrument Sans / Commit Mono consistent across all pages
- Info/limits pages use same navigation, typography, palette, panel treatment and buttons
- Commit SHA removed from default top bar beside branch
- "Last modified" removed from default inspector

**Phase 4 — Graph:**
- User can understand graph's layout and why visible nodes are connected or grouped
- Entry points identifiable and explained
- Unsupported files remain searchable without masquerading as parsed graph nodes
- Node positions stable across rerenders and inspector interactions
- No arbitrary visual randomness or unexplained isolated nodes

**Phase 5 — Mode Selector:**
- Modes easy to switch, discoverable, do not interfere with graph panning
- Drag/snap works correctly; keyboard navigation works
- Transitions preserve graph state
- Historical/change investigation actions remain contextual and work from selected nodes

**Phase 6 — Full:**
- At least 3 public repositories tested: PujoAtlas, a Python project, and a larger TypeScript/React or mixed repository
- Empty-history repository tested (shows honest "no history" state)
- Rate-limited/incomplete ingestion case tested
- Production API proxy verified by read-only inspection (no changes to production settings)
- No fake graph data, evidence, counts, or progress states
- All existing graph, history, impact, ingestion, and removal flows still work
- Frontend typecheck, lint, production build and Playwright tests pass
- Backend unit/integration tests and security tests pass

---

## Known Limitations and Unfinished Work

| Item | Status | Reason |
|------|--------|--------|
| Dependency upgrade historical manifest retrieval | ❌ Incomplete | `_get_blob_after()` returns empty string; SQLite → PostgreSQL mismatch. Fix planned for Phase 2 but requires backend changes. |
| Full SSRF audit of GitHub fallback | ⚠️ Partial | Code review complete; automated tests need to be written. |
| Rate limiting shared store | ❌ Missing | Current implementation uses in-memory Map; multi-instance deployment needs Redis or similar. Documented as known limitation. |
| Demo repository list | ❌ Not implemented | Requires testing against actual pipeline; will be curated after Phase 4 layout is stable. |
| AI-generated summary labeling | ❌ Not implemented | Requires infrastructure for generating and labelling summaries. |
| Playwright e2e test drift | ⚠️ Known | Legacy test expectations differ from current UI; will be updated as part of redesign. |

---

## File Change Summary

| Phase | Files Changed | Key Changes |
|-------|--------------|-------------|
| 1 | `ArchitectureGraph.tsx` | Selective animation, layout separation, reduced motion |
| 1 | `RepoShell.tsx` | SHA removed from top bar, snapshot details popover |
| 1 | `api/app.py` | Runtime bug fixes, rate limiting, SSRF protections |
| 1 | `route.ts` | GitHub URL validation, redirect controls |
| 2 | `ArchitectureGraph.tsx` | Layout/stable inputs separation, filter reduction |
| 3 | `tokens.css` | Token consolidation, verify violet accents |
| 3 | `ArchitectureGraph.tsx` | Inline colors → CSS tokens |
| 3 | `RepoShell.tsx` | Token consolidation, SHA removal |
| 3 | `ContextInspector.tsx` | Token consolidation |
| 4 | `ArchitectureGraph.tsx` | Deterministic 2D layout, orphan classification |
| 5 | `ModeSelector.tsx` | Draggable/snap, keyboard support |
| 5 | `ArchitectureGraph.tsx` | Investigation visual response |
| 6 | All relevant | Full test suite, regression verification |

---