# Commit Archaeology — API Specification (`API_SPEC.md`)

**Version:** 1.0 (Stage 0) · **Base Path:** `/api` · **Content-Type:** `application/json` (and `text/event-stream` for streaming Q&A)

---

## 1. Global API Conventions

1. **Request ID:** Every response includes `X-Request-ID` header and `request_id` in error bodies.
2. **Typed Error Envelope:** Every non-2xx error returns:
   ```json
   {
     "code": "string",
     "message": "string",
     "request_id": "string",
     "hint": "string"
   }
   ```
3. **Pagination:** Collection endpoints accept `limit` (default `50`, max `200`) and `offset` (default `0`), returning `{ "items": [...], "total": int, "limit": int, "offset": int, "has_more": bool }`.
4. **Idempotency:** `POST /api/repositories` and `POST /api/repositories/{id}/refresh` are idempotent per `(canonical_name, commit_sha)`.
5. **No Secrets in Responses:** Provider keys, environment variable names, internal stack traces, or host filesystem paths never appear in any response body.

---

## 2. Error Code Taxonomy (Complete & Stable)

| Code | HTTP | Message Template | Hint |
| --- | --- | --- | --- |
| `invalid_url` | 400 | `That isn’t a GitHub repository address. Use the form github.com/owner/repo.` | `Provide a URL such as https://github.com/owner/repo or owner/repo.` |
| `unsupported_host` | 400 | `Host "{host}" is not supported. Only public github.com repositories can be indexed.` | `Use a repository hosted on https://github.com.` |
| `repository_not_found_or_private` | 404 | `We couldn’t read {canonical_name}. It may be private, renamed or deleted.` | `Verify the repository exists on GitHub and is publicly accessible.` |
| `repository_too_large` | 422 | `Repository {canonical_name} exceeds pre-index limits ({reason}).` | `Only public repositories within configured file and size caps can be indexed.` |
| `index_in_progress` | 202 | `Indexing is already running for {canonical_name} at {commit_sha}.` | `Poll GET /api/repositories/{id} for stage progress.` |
| `index_failed` | 422 | `Indexing failed during stage "{stage}": {reason}.` | `Review the failed stage details and retry via POST /api/repositories/{id}/refresh.` |
| `index_not_ready` | 409 | `Snapshot {commit_sha} is currently "{status}" and not ready for queries.` | `Wait until status reaches "ready" or "partial".` |
| `snapshot_not_found` | 404 | `Repository or snapshot "{identifier}" was not found.` | `Submit the repository via POST /api/repositories first.` |
| `revision_not_indexed` | 404 | `Revision "{sha}" has never been indexed for this repository.` | `Only indexed snapshots can be compared or queried.` |
| `validation_error` | 422 | `Invalid value for field "{field}": {detail}.` | `Check the request parameters and try again.` |
| `question_unsupported` | 422 | `This question asks about runtime or unsupported information outside static evidence.` | `Ask about indexed files, symbols, static dependencies, or commit history.` |
| `llm_unavailable` | 503 | `Evidence only, no written answer. The language model is unavailable.` | `Inspect the retrieved evidence records returned in the payload.` |
| `rate_limited` | 429 | `Rate limit exceeded. Retry in {retry_after} seconds.` | `Wait for the retry_after window before sending another request.` |
| `internal_error` | 500 | `An unexpected server error occurred (request {request_id}).` | `Retry the request or reference the request_id when reporting.` |

---

## 3. Endpoints

### 3.1 `GET /api/health`
Returns service health and database readiness (no secrets).
- **200:** `{ "status": "ok", "database": "connected", "parser_version": "ts-0.27.0" }`

### 3.2 `GET /api/repositories`
Lists indexed public/demo repositories (`limit`, `offset`, optional `demo_only=true`).
- **200:** Paginated list of `RepositorySummary` (`id`, `canonical_name`, `owner`, `name`, `default_branch`, `latest_sha`, `is_demo`, `snapshot_status`, `files_parsed`, `symbols_count`, `commits_count`, `indexed_at`, `stage_timings`).

### 3.3 `POST /api/repositories`
Submit a public GitHub repository URL for indexing.
- **Request:** `{ "url": "string" }`
- **201 (Created / Queued)** or **200 (Existing Ready/Partial Snapshot)** or **202 (`index_in_progress`)**:
  ```json
  {
    "repository_id": "uuid",
    "snapshot_id": "uuid",
    "job_id": "uuid",
    "canonical_name": "github.com/owner/repo",
    "commit_sha": "40-char-sha",
    "branch": "main",
    "status": "queued | fetching | parsing | graphing | ready | partial",
    "reused": true
  }
  ```
- **Errors:** `invalid_url` (400), `unsupported_host` (400), `repository_not_found_or_private` (404), `repository_too_large` (422), `rate_limited` (429).

### 3.4 `GET /api/repositories/{id}`
Get repository metadata, latest (or `?sha=`) snapshot status, stage timings, counters, language breakdown, and overview summary.
- `{id}` accepts either repository UUID or `owner/repo` slug via query/path resolution (`/api/repositories/by-name/{owner}/{repo}` also supported as alias).
- **200:**
  ```json
  {
    "repository": {
      "id": "uuid",
      "canonical_name": "github.com/owner/repo",
      "owner": "owner",
      "name": "repo",
      "url": "https://github.com/owner/repo",
      "default_branch": "main",
      "latest_sha": "sha"
    },
    "snapshot": {
      "id": "uuid",
      "commit_sha": "sha",
      "branch": "main",
      "status": "ready",
      "partial_reason": null,
      "error_code": null,
      "error_stage": null,
      "error_message": null,
      "files_total": 42,
      "files_parsed": 38,
      "files_partial": 1,
      "files_excluded": 3,
      "symbols_count": 194,
      "edges_count": 210,
      "commits_count": 240,
      "stage_timings": { "fetching_ms": 840, "parsing_ms": 520, "graphing_ms": 190 },
      "exclusion_reasons": { "binary": 1, "secret_file": 1, "size_limit": 1 },
      "parser_version": "ts-0.27.0",
      "created_at": "iso8601",
      "completed_at": "iso8601"
    },
    "overview": {
      "languages": [{ "language": "python", "files": 30, "lines": 2100, "share": 0.78 }],
      "central_modules": [{ "node_id": "id", "path": "src/app.py", "in_degree": 14, "out_degree": 6, "definition": "..." }],
      "recently_changed": [{ "path": "src/app.py", "commit_sha": "sha", "authored_at": "iso8601", "commits_in_window": 8 }]
    }
  }
  ```

### 3.5 `GET /api/repositories/{id}/tree`
Returns indexed file inventory & directory tree (`?sha=&q=&limit=&offset=`).
- **200:** `{ "snapshot_id": "uuid", "commit_sha": "sha", "items": [{ "id": "uuid", "path": "src/main.py", "language": "python", "size_bytes": 1240, "line_count": 48, "is_test": false, "is_binary": false, "excluded_reason": null, "parse_status": "parsed", "parse_error": null, "parse_error_line": null }], "total": 42, "limit": 50, "offset": 0, "has_more": false }`

### 3.6 `GET /api/repositories/{id}/files/content`
Returns file source text and symbols for a specific `?path=` (or `?file_id=`) and optional `?sha=`.
- **200:** `{ "file": { ... }, "content": "string | null", "symbols": [...] }`

### 3.7 `GET /api/repositories/{id}/symbols`
Search or list symbols (`?q=&kind=&path=&sha=&limit=&offset=`). Also serves unified search when `scope=all` (`files`, `symbols`, `commits`).
- **200:** Paginated list of `SymbolItem` with `id`, `file_id`, `path`, `qualified_name`, `name`, `kind`, `line_start`, `line_end`, `signature`, `docstring`, `is_exported`, `is_test`, `commit_sha`, `parser_version`.

### 3.8 `GET /api/repositories/{id}/search`
Unified search across files, symbols, and commits (`?q=&type=all|file|symbol|commit&sha=&limit=&offset=`).
- **200:** `{ "commit_sha": "sha", "query": "...", "files": [...], "symbols": [...], "commits": [...] }`

### 3.9 `GET /api/repositories/{id}/graph`
Depth-bounded neighbourhood dependency graph (`?center_id=&center_path=&depth=1&edge_class=&node_type=&directory=&sha=`).
- `depth` clamped to `1..3` (default `1`). Never returns the entire repository graph unbounded.
- **200:**
  ```json
  {
    "snapshot_id": "uuid",
    "commit_sha": "sha",
    "center_node_id": "string",
    "depth": 1,
    "truncated_count": 12,
    "nodes": [{ "id": "string", "node_type": "file|class|function|method|test_candidate", "label": "string", "path": "string", "line_start": 1, "line_end": 10 }],
    "edges": [{
      "id": "uuid",
      "source_node_id": "string",
      "target_node_id": "string",
      "source_label": "string",
      "target_label": "string",
      "edge_type": "imports|defines|calls|references|tested_by|possible_test_for|contains",
      "evidence_type": "ast_import|ast_call|test_naming_import|dynamic_importlib",
      "source_path": "string",
      "source_line_start": 4,
      "source_line_end": 4,
      "resolution_status": "direct_static|heuristic|unresolved",
      "confidence": 1.0,
      "unresolved_reason": null,
      "parser_version": "ts-0.27.0"
    }]
  }
  ```

### 3.10 `GET /api/repositories/{id}/commits`
Paginated commit timeline (`?author=&path=&since=&until=&sha=&limit=&offset=`).
- **200:** Paginated `CommitSummary` list (`sha`, `parent_shas`, `author_name`, `author_email`, `authored_at`, `message`, `files_changed_count`, `insertions`, `deletions`, `touched_paths` / `renames_count`).

### 3.11 `GET /api/commits/{sha}`
Commit detail (`?repository_id=` optional when SHA is unambiguous).
- **200:** Commit metadata + `files` (`path`, `old_path`, `change_type`, `insertions`, `deletions`, `is_binary`) + `linked_symbols` (where span mapping is reliable).

### 3.12 `GET /api/files/{id}/history`
Commit history for a specific indexed file ID (`?limit=&offset=`), including rename lineage (`old_path -> path`).
- **200:** Paginated list of commit-file entries for that file.

### 3.13 `GET /api/repositories/{id}/compare`
Compare two **indexed** snapshots (`?base_sha=&head_sha=`). Returns `revision_not_indexed` (404) if either SHA was never indexed.
- **200:** `{ "base_sha": "sha1", "head_sha": "sha2", "files_added": [...], "files_removed": [...], "files_changed": [...], "symbols_added": [...], "symbols_removed": [...] }`

### 3.14 `POST /api/repositories/{id}/questions`
Grounded Q&A over an indexed snapshot (`?stream=true|false` or SSE via `Accept: text/event-stream`).
- **Request:** `{ "question": "string", "sha": "optional-sha", "session_id": "optional-uuid" }`
- **Response schema (final JSON or SSE `done` event):**
  ```json
  {
    "message_id": "uuid",
    "session_id": "uuid",
    "commit_sha": "sha",
    "status": "answered | insufficient_evidence | evidence_only | unsupported",
    "direct_answer": "string",
    "evidence": [
      {
        "citation_index": 1,
        "record_type": "file | symbol | commit | edge",
        "record_id": "string",
        "path": "string",
        "line_start": 1,
        "line_end": 12,
        "commit_sha": "sha",
        "snippet": "string",
        "edge_class": "direct_static | heuristic | unresolved | null"
      }
    ],
    "relevant_files_and_symbols": [...],
    "relevant_commits": [...],
    "limitations": "string",
    "suggested_next_inspection": ["string"],
    "citation_validation": { "total_citations": 3, "valid_citations": 3, "stripped_invalid": 0 },
    "tokens_used": { "prompt": 1200, "completion": 250 }
  }
  ```
- **No-LLM Fallback:** When LLM provider is disabled or unavailable, returns HTTP `200` (with `status: "evidence_only"`, `direct_answer: "Evidence only, no written answer. The language model is unavailable, so these are the records we found."`, and populated `evidence`) OR HTTP `503` if explicitly strict, while always supplying retrieved evidence.

### 3.15 `GET /api/repositories/{id}/questions`
List previously asked questions for this repository (`?limit=&offset=`), URL-addressable.

### 3.16 `POST /api/repositories/{id}/impact`
Change impact analysis (`[P1]`).
- **Request:** `{ "target_type": "file | symbol | diff", "target": "string", "depth": 2, "sha": "optional-sha" }`
- **200:**
  - `direct_dependants`
  - `transitive_dependants` (to requested `depth`, max 3)
  - `test_candidates` (with `confidence` and `evidence_type`)
  - `recent_commits`
  - `unresolved_edges` ("What this cannot see")
  - `suggested_manual_checks` (no breakage percentage)

### 3.17 `GET /api/repositories/{id}/signals`
Evolution & health investigation signals (`[P1]`).
- **200:** `{ "commit_sha": "sha", "window_commits": 500, "signals": { "high_churn": { "definition": "...", "window": "...", "limitations": "...", "rows": [...] }, "high_centrality": {...}, "untested_files": {...}, "frequent_reverts": {...}, "concentrated_activity": {...} } }`

### 3.18 `POST /api/repositories/{id}/refresh`
Checks GitHub for new default-branch commits; reuses existing snapshot if SHA unchanged, otherwise queues a new snapshot job.

### 3.19 `DELETE /api/repositories/{id}`
Removes repository and cascades dependent snapshot data (admin-protected in MVP via `X-Admin-Token`).

### 3.20 `POST /api/removal-requests`
Public endpoint for repository owners to request snapshot removal.
