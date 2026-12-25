# Commit Archaeology — Verdicts & Investigations

Commit Archaeology keeps the **interactive repository graph** as the default workspace and embeds two evidence-backed investigation workflows directly inside the selected-node right inspector:

1. **Why does this exist?** — Combines **Historical Context** (origin commit, follow-up changes, verbatim maintainer quotes) with the **Rejected Idea Check** (`REJECTED_BEFORE`, `TRIED_AND_REVERTED`, `PARTIAL_OVERLAP`, `NO_EVIDENCE`, `INSUFFICIENT_DATA`).
2. **What happens if I change this?** — Combines **Change Investigation** (direct/transitive static dependents, test candidates, unresolved dynamic edges, checklist) with **Dependency Upgrade Fear Check** (`KNOWN_LANDMINE`, `RISKY`, `SAFE_TO_TRY`, `INSUFFICIENT_HISTORY`) backed by real historical manifest content.

## Out of scope

- **Repo Liveness** is intentionally excluded from the primary graph UX. Existing backend routes, tables, and tests remain preserved for backwards compatibility.
- No speculative breakage percentages or unsupported AI claims. Every finding is pinned to the active repository snapshot SHA.

## Evidence classes

- `direct_source`: import, call, definition, or reference found in indexed source.
- `historical`: commit, PR, issue, or revert record from repository history.
- `maintainer_statement`: verbatim comment excerpt (≤ 280 chars) linked to GitHub.
- `heuristic`: possible/transitive association, always labeled as possible.
- `missing`: unavailable or unindexed source data (never converted to `NO_EVIDENCE` or `SAFE_TO_TRY`).
