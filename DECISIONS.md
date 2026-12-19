# Commit Archaeology — Architecture Decisions (`DECISIONS.md`)

**Status:** Locked (Stage 0) · Resolves PRD §16 Open Decisions 1–7

---

## D-01 — Parser Library & Pinned Grammar Versions (PRD §16 Q1)

Parsing uses Tree-sitter via its Python bindings. Versions are pinned exactly (no floating ranges):

- `tree-sitter==0.27.0`
- `tree-sitter-python==0.25.0`
- `tree-sitter-typescript==0.23.2` (provides both `language_typescript` and `language_tsx`)
- `tree-sitter-javascript==0.25.0`

**Parser version string recorded on snapshots, files, symbols, and edges:** `ts-0.27.0-py0.25.0-ts0.23.2-js0.25.0`.

---

## D-02 — Repository Ingestion & D-02a Clone Hardening (PRD §16 Q2)

MVP uses a worker-side shallow/partial `git clone` (`--filter=blob:none`, no working-tree checkout), reading blobs directly from the Git object database rather than GitHub archive downloads. GitHub REST API is used only for repository existence/public accessibility validation and default-branch lookup.

### D-02a Mandatory Clone Hardening Controls

- **Clone flags:** `--filter=blob:none --no-checkout --single-branch --no-recurse-submodules`
- **Git config overrides:**
  - `-c core.hooksPath=<empty_temp_dir>`
  - `-c core.symlinks=false`
  - `-c core.fsmonitor=false`
  - `-c protocol.allow=never`
  - `-c protocol.https.allow=always`
  - `-c transfer.fsckObjects=true`
- **Environment isolation:**
  - `GIT_TERMINAL_PROMPT=0`
  - `GIT_LFS_SKIP_SMUDGE=1`
  - `GIT_ALLOW_PROTOCOL=https`
  - `GIT_CONFIG_NOSYSTEM=1`
  - `HOME=<empty_temp_dir>`
- **Blob & history reading:** Read blobs strictly by object ID / rev-path via `git cat-file --batch` or `git show --no-textconv --no-ext-diff`, and history via `git log --no-textconv --no-ext-diff`. Never check out files to disk.
- **Process containment:** Ephemeral scratch directory cleaned up on exit; wall-clock stage timeout enforced; unprivileged execution with egress restricted to `github.com` in production.

---

## D-03 — Resource & Repository Limits (PRD §16 Q3)

Per-snapshot operational limits (`[PROPOSED]` baseline, configurable via environment settings):

- **Max parsed source files:** `2,500`
- **Max fetched blob payload:** `50 MB` (`52,428,800` bytes)
- **Max individual file size:** `1 MB` (`1,048,576` bytes)
- **Max commit history depth:** `5,000` commits
- **Per-stage wall-clock budget:** `120 seconds`

Exceeding any limit never causes silent truncation; the snapshot terminates with status `partial` and records an explicit `partial_reason` and per-file `excluded_reason`.

---

## D-04 — Embeddings & Semantic Search (PRD §16 Q4)

Embeddings are **disabled in the MVP**. `SCHEMA.sql` includes the `embeddings` table and the retrieval pipeline exposes an optional `SemanticRetriever` interface, but no runtime path depends on embeddings. Search and Q&A retrieval rely on exact path/symbol lookup, dependency neighbourhood traversal, PostgreSQL `tsvector` full-text search, and commit/diff search.

---

## D-05 — Caching, Retention & Deletion (PRD §16 Q5)

- **Snapshot caching:** Keyed immutably by `(repository_id, commit_sha)`. Duplicate submissions for the same repo and commit SHA reuse the existing `ready` or `partial` snapshot without re-cloning.
- **Retention purge:** Cached public snapshots unused for 30 days (`last_accessed_at`) are eligible for automated cleanup.
- **Deletion & removal:** `DELETE /api/repositories/{id}` is protected by an admin token in MVP (until user accounts exist). A public "Request removal" endpoint (`POST /api/removal-requests`) and UI flow on `/limits` allows repository owners to request removal.

---

## D-06 — Reliably Validated Graph Edges (PRD §16 Q6)

Every edge stores `evidence_type`, `source_path`, `source_line_start`, `source_line_end`, `resolution_status` (`direct_static | heuristic | unresolved`), `confidence`, and `parser_version`:

- **Python (`direct_static`):** `contains` (directory/file), `defines` (file->class/function, class->method), `imports` (resolved to in-repo `.py` modules/packages), direct static `calls` to symbols imported or defined in the same module.
- **Python (`heuristic`):** `tested_by` / `possible_test_for` inferred from test file naming (`test_*.py`, `*_test.py`, `tests/`) paired with static imports of target modules.
- **TypeScript / JavaScript (`direct_static`):** `contains`, `defines`, `imports` (relative imports, index barrel files, and `tsconfig.json` `paths` aliases when readable in-repo), barrel `reexport` links, direct static `calls`.
- **TypeScript / JavaScript (`heuristic`):** `tested_by` / `possible_test_for` from `*.test.*` / `*.spec.*` / `__tests__/` paired with imports.
- **Always `unresolved`:** Dynamic `importlib.import_module(...)`, `__import__(...)`, `getattr(...)`, `eval(...)`, `exec(...)`, `require(variable)`, dynamic `import(expr)`, decorator/string-based DI, and monkey patching.

---

## D-07 — Benchmark Repository Set (PRD §16 Q7)

### Synthetic Fixtures (`tests/fixtures/`)
1. `fixture_py_basic` — HEAD `d413d62c1cf0003b0a1dd7767ae5d2c8fc996d50` (3 commits, Python classes/methods, pytest tests, `importlib` unresolved edge)
2. `fixture_ts_basic` — HEAD `6ad3511cf70eb72a5ac66273fcf66cbddd123559` (2 commits, TS barrel export, TSX component, Vitest tests, `legacy_store.ts -> session_store.ts` rename)
3. `fixture_broken_syntax` — HEAD `22c3e2cb71c3b827e4dd484e8a84bb14018ae356` (1 commit, syntax error -> `partial`, binary blob, >1 MB oversized file, git-ignored `.env` secret, prompt-injection comment)

### Real Public Repositories (verified 2026-12-19)
1. **Python:** `github.com/encode/httpx` (`BSD-3-Clause`, branch `master`, SHA `e347fb5e93b91f7cf63a575f595f33db8d90fe20`, `1,529` commits, `125` files, `~9.0 MB`, includes file renames)
2. **TypeScript:** `github.com/pmndrs/zustand` (`MIT`, branch `main`, SHA `e76346b36c1e29e4de747996748fda3b22cda6d9`, `1,396` commits, `101` files, `~8.3 MB`, includes file renames)
3. **Mixed (Python + TypeScript):** `github.com/fastapi/full-stack-fastapi-template` (`MIT`, branch `master`, SHA `a79cf1cd4c4b3884b24a9361844726736ae423fb`, `1,563` commits, `254` files, `~7.4 MB`, includes file renames)
