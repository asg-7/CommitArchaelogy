# Commit Archaeology — Known Limitations

This document is the single source of truth for the `/limits` page and all system limitation notices.

---

## 1. What Commit Archaeology Cannot See

Commit Archaeology reads source files and Git metadata statically. **It never executes repository code.** Because of that deliberate safety boundary, some relationships cannot be observed from source text alone:

- **Dynamic imports and reflection:** Calls using `importlib.import_module(...)`, `__import__(...)`, `getattr(...)`, `eval(...)`, `exec(...)`, or `require(variable)` are recorded as **unresolved** edges rather than guessed.
- **Runtime dependency injection & monkey patching:** Container bindings, string-keyed plugin registries, decorator-based runtime wiring, and runtime prototype/attribute patching are not resolved statically.
- **Runtime call targets:** A static `references/calls` edge shows a syntactically identifiable reference or call in source, not a guarantee that the branch executes at runtime.
- **Test coverage:** `tested-by` / `possible-test-for` links are **heuristic** associations derived from test file naming, directory structure, and static imports — not runtime coverage traces.
- **Pull request intent:** Commit metadata comes directly from Git (`SHA`, parents, author, timestamps, message, changed files, renames). Pull request reviews and author intent are not inferred or fabricated from commit messages.

---

## 2. Language Support (MVP)

Currently parsed languages (via pinned Tree-sitter grammars):

- **Python** (`.py`, `.pyi`)
- **TypeScript & TSX** (`.ts`, `.tsx`)
- **JavaScript & JSX** (`.js`, `.jsx`, `.mjs`, `.cjs`)

Files in other languages are listed in the file tree (if within size caps and not binary/excluded) so you can inspect paths and Git history, but their symbols and imports are not parsed in this release.

---

## 3. Repository Access & Resource Caps

- **Public GitHub repositories only:** Only `https://github.com/{owner}/{repo}` repositories accessible without authentication are supported. Private repositories are excluded until security review.
- **Operational caps (per snapshot):**
  - **2,500** parsed source files maximum
  - **50 MB** maximum fetched blob payload
  - **1 MB** maximum size per individual file
  - **5,000** commits of history maximum
  - **120 seconds** processing budget per indexing stage
- When a repository exceeds one of these caps, indexing finishes as **`partial`** and states explicitly which limit was reached and what was omitted.

---

## 4. Signals & Q&A Caveats

- **Signals are investigation leads, not quality scores:** High churn, dependency centrality, contributor concentration, or frequent reverts describe historical activity over a stated window. They never claim code is "bad" or assign a "breakage probability".
- **Grounded Q&A:** Answers are generated solely from retrieved indexed records and validated against their IDs. If the evidence is thin or the question asks about runtime state not visible in static code, the system returns **"Insufficient evidence"** (or **"Evidence only, no written answer"** when the language model is unavailable).

---

## 5. Repository Removal {#removal}

If you maintain a public repository and want its cached snapshot removed before the 30-day inactivity purge, use the removal request endpoint (`POST /api/removal-requests`) or the removal link in the site footer.
