-- Commit Archaeology — PostgreSQL Schema (Stage 0)
-- Enforces immutable snapshots keyed by commit SHA and provenance on every dependency edge.

-- 1. Repositories
CREATE TABLE IF NOT EXISTS repositories (
    id              UUID PRIMARY KEY,
    canonical_name  TEXT NOT NULL UNIQUE, -- e.g. 'github.com/owner/repo'
    owner           TEXT NOT NULL,
    name            TEXT NOT NULL,
    url             TEXT NOT NULL,
    default_branch  TEXT NOT NULL,
    latest_sha      TEXT,
    is_demo         BOOLEAN NOT NULL DEFAULT FALSE,
    last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Immutable Repository Snapshots keyed by (repository_id, commit_sha)
CREATE TABLE IF NOT EXISTS repository_snapshots (
    id                      UUID PRIMARY KEY,
    repository_id           UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    commit_sha              TEXT NOT NULL,
    branch                  TEXT NOT NULL,
    status                  TEXT NOT NULL CHECK (status IN (
                                'queued', 'fetching', 'parsing', 'graphing',
                                'embedding', 'ready', 'partial', 'failed'
                            )),
    partial_reason          TEXT,
    error_code              TEXT,
    error_stage             TEXT,
    error_message           TEXT,
    files_total             INTEGER NOT NULL DEFAULT 0,
    files_parsed            INTEGER NOT NULL DEFAULT 0,
    files_partial           INTEGER NOT NULL DEFAULT 0,
    files_excluded          INTEGER NOT NULL DEFAULT 0,
    symbols_count           INTEGER NOT NULL DEFAULT 0,
    edges_count             INTEGER NOT NULL DEFAULT 0,
    commits_count           INTEGER NOT NULL DEFAULT 0,
    stage_timings_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
    exclusion_reasons_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    parser_version          TEXT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at            TIMESTAMPTZ,
    UNIQUE (repository_id, commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_snapshots_repo_created
    ON repository_snapshots (repository_id, created_at DESC);

-- Prevent mutation of finalized snapshots (ready/partial) except last-access metadata on repositories
CREATE OR REPLACE FUNCTION prevent_finalized_snapshot_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status IN ('ready', 'partial') THEN
        IF NEW.commit_sha IS DISTINCT FROM OLD.commit_sha
           OR NEW.status IS DISTINCT FROM OLD.status
           OR NEW.files_parsed IS DISTINCT FROM OLD.files_parsed
           OR NEW.symbols_count IS DISTINCT FROM OLD.symbols_count
           OR NEW.edges_count IS DISTINCT FROM OLD.edges_count THEN
            RAISE EXCEPTION 'Finalized snapshot % is immutable for commit SHA %', OLD.id, OLD.commit_sha;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_snapshot ON repository_snapshots;
CREATE TRIGGER trg_immutable_snapshot
    BEFORE UPDATE ON repository_snapshots
    FOR EACH ROW
    EXECUTE FUNCTION prevent_finalized_snapshot_mutation();

-- 3. Index Jobs (observable background job queue & crash recovery)
CREATE TABLE IF NOT EXISTS index_jobs (
    id                  UUID PRIMARY KEY,
    repository_id       UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    commit_sha          TEXT NOT NULL,
    status              TEXT NOT NULL CHECK (status IN (
                            'queued', 'fetching', 'parsing', 'graphing',
                            'embedding', 'ready', 'partial', 'failed'
                        )),
    current_stage       TEXT NOT NULL DEFAULT 'queued',
    attempts            INTEGER NOT NULL DEFAULT 0,
    max_attempts        INTEGER NOT NULL DEFAULT 3,
    next_retry_at       TIMESTAMPTZ,
    error_code          TEXT,
    error_stage         TEXT,
    error_message       TEXT,
    stage_timings_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    counters_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at          TIMESTAMPTZ,
    finished_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_index_jobs_status_retry
    ON index_jobs (status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_index_jobs_snapshot
    ON index_jobs (snapshot_id);

-- 4. Files
CREATE TABLE IF NOT EXISTS files (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    path                TEXT NOT NULL,
    language            TEXT,
    size_bytes          INTEGER NOT NULL DEFAULT 0,
    line_count          INTEGER NOT NULL DEFAULT 0,
    is_test             BOOLEAN NOT NULL DEFAULT FALSE,
    is_binary           BOOLEAN NOT NULL DEFAULT FALSE,
    excluded_reason     TEXT,
    parse_status        TEXT NOT NULL CHECK (parse_status IN ('parsed', 'partial', 'excluded', 'unsupported')),
    parse_error         TEXT,
    parse_error_line    INTEGER,
    parser_version      TEXT NOT NULL,
    blob_sha            TEXT,
    content_text        TEXT,
    UNIQUE (snapshot_id, path)
);

CREATE INDEX IF NOT EXISTS idx_files_snapshot_path
    ON files (snapshot_id, path);

-- 5. Symbols (deterministic UUIDv5 id per snapshot + stable_symbol_key)
CREATE TABLE IF NOT EXISTS symbols (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    file_id             UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    stable_symbol_key   TEXT NOT NULL, -- repository_canonical::path::qualified_name::kind
    path                TEXT NOT NULL,
    qualified_name      TEXT NOT NULL,
    name                TEXT NOT NULL,
    kind                TEXT NOT NULL CHECK (kind IN ('module', 'class', 'function', 'method', 'test_candidate', 'export')),
    line_start          INTEGER NOT NULL,
    line_end            INTEGER NOT NULL,
    col_start           INTEGER NOT NULL DEFAULT 0,
    col_end             INTEGER NOT NULL DEFAULT 0,
    signature           TEXT,
    docstring           TEXT,
    is_exported         BOOLEAN NOT NULL DEFAULT FALSE,
    is_test             BOOLEAN NOT NULL DEFAULT FALSE,
    parser_version      TEXT NOT NULL,
    UNIQUE (snapshot_id, stable_symbol_key, line_start)
);

CREATE INDEX IF NOT EXISTS idx_symbols_snapshot_name
    ON symbols (snapshot_id, name);
CREATE INDEX IF NOT EXISTS idx_symbols_snapshot_qname
    ON symbols (snapshot_id, qualified_name);
CREATE INDEX IF NOT EXISTS idx_symbols_file
    ON symbols (file_id);

-- 6. Symbol References
CREATE TABLE IF NOT EXISTS symbol_references (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    source_file_id      UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    source_symbol_id    UUID REFERENCES symbols(id) ON DELETE CASCADE,
    target_name         TEXT NOT NULL,
    target_symbol_id    UUID REFERENCES symbols(id) ON DELETE SET NULL,
    line_start          INTEGER NOT NULL,
    line_end            INTEGER NOT NULL,
    col_start           INTEGER NOT NULL DEFAULT 0,
    col_end             INTEGER NOT NULL DEFAULT 0,
    ref_kind            TEXT NOT NULL CHECK (ref_kind IN ('import', 'call', 'reference', 'reexport', 'dynamic')),
    resolution_status   TEXT NOT NULL CHECK (resolution_status IN ('direct_static', 'heuristic', 'unresolved')),
    reason              TEXT,
    parser_version      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_symrefs_snapshot_target
    ON symbol_references (snapshot_id, target_symbol_id);

-- 7. Dependency Edges (provenance required on every edge per G-04)
CREATE TABLE IF NOT EXISTS dependency_edges (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    source_node_type    TEXT NOT NULL CHECK (source_node_type IN ('repository', 'directory', 'file', 'module', 'class', 'function', 'method', 'test_candidate')),
    source_node_id      TEXT NOT NULL,
    source_label        TEXT NOT NULL,
    target_node_type    TEXT NOT NULL CHECK (target_node_type IN ('repository', 'directory', 'file', 'module', 'class', 'function', 'method', 'test_candidate', 'external', 'unresolved')),
    target_node_id      TEXT NOT NULL,
    target_label        TEXT NOT NULL,
    edge_type           TEXT NOT NULL CHECK (edge_type IN ('contains', 'imports', 'defines', 'references', 'calls', 'tested_by', 'possible_test_for')),
    evidence_type       TEXT NOT NULL,
    source_path         TEXT NOT NULL,
    source_line_start   INTEGER NOT NULL DEFAULT 1,
    source_line_end     INTEGER NOT NULL DEFAULT 1,
    resolution_status   TEXT NOT NULL CHECK (resolution_status IN ('direct_static', 'heuristic', 'unresolved')),
    confidence          REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
    unresolved_reason   TEXT,
    parser_version      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_edges_snapshot_source
    ON dependency_edges (snapshot_id, source_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_snapshot_target
    ON dependency_edges (snapshot_id, target_node_id);
CREATE INDEX IF NOT EXISTS idx_edges_snapshot_status
    ON dependency_edges (snapshot_id, resolution_status);

-- 8. Commits
CREATE TABLE IF NOT EXISTS commits (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    sha                 TEXT NOT NULL,
    parent_shas_json    JSONB NOT NULL DEFAULT '[]'::jsonb,
    author_name         TEXT NOT NULL,
    author_email        TEXT NOT NULL,
    authored_at         TIMESTAMPTZ NOT NULL,
    committer_name      TEXT NOT NULL,
    committer_at        TIMESTAMPTZ NOT NULL,
    message             TEXT NOT NULL,
    files_changed_count INTEGER NOT NULL DEFAULT 0,
    insertions          INTEGER NOT NULL DEFAULT 0,
    deletions           INTEGER NOT NULL DEFAULT 0,
    UNIQUE (snapshot_id, sha)
);

CREATE INDEX IF NOT EXISTS idx_commits_snapshot_authored
    ON commits (snapshot_id, authored_at DESC);

-- 9. Commit Files
CREATE TABLE IF NOT EXISTS commit_files (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    commit_id           UUID NOT NULL REFERENCES commits(id) ON DELETE CASCADE,
    commit_sha          TEXT NOT NULL,
    path                TEXT NOT NULL,
    old_path            TEXT,
    change_type         TEXT NOT NULL CHECK (change_type IN ('added', 'modified', 'deleted', 'renamed', 'copied')),
    insertions          INTEGER NOT NULL DEFAULT 0,
    deletions           INTEGER NOT NULL DEFAULT 0,
    is_binary           BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_commit_files_snapshot_path
    ON commit_files (snapshot_id, path);
CREATE INDEX IF NOT EXISTS idx_commit_files_commit
    ON commit_files (commit_id);

-- 10. Search Documents (Full-text + exact lookup)
CREATE TABLE IF NOT EXISTS search_documents (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    doc_type            TEXT NOT NULL CHECK (doc_type IN ('file', 'symbol', 'commit')),
    ref_id              TEXT NOT NULL,
    path                TEXT,
    title               TEXT NOT NULL,
    body                TEXT NOT NULL,
    tsv                 TSVECTOR GENERATED ALWAYS AS (
                            setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                            setweight(to_tsvector('simple', coalesce(path, '')), 'B') ||
                            setweight(to_tsvector('english', coalesce(body, '')), 'C')
                        ) STORED
);

CREATE INDEX IF NOT EXISTS idx_search_docs_tsv
    ON search_documents USING GIN (tsv);
CREATE INDEX IF NOT EXISTS idx_search_docs_snapshot_type
    ON search_documents (snapshot_id, doc_type);

-- 11. Embeddings (Optional, disabled in MVP per D-04)
CREATE TABLE IF NOT EXISTS embeddings (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    search_document_id  UUID NOT NULL REFERENCES search_documents(id) ON DELETE CASCADE,
    commit_sha          TEXT NOT NULL,
    model_name          TEXT NOT NULL,
    dimensions          INTEGER NOT NULL,
    vector_json         JSONB NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Chat Sessions & Grounded Q&A
CREATE TABLE IF NOT EXISTS chat_sessions (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id                  UUID PRIMARY KEY,
    session_id          UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    question            TEXT NOT NULL,
    status              TEXT NOT NULL CHECK (status IN ('answered', 'insufficient_evidence', 'evidence_only', 'unsupported')),
    answer_json         JSONB NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Citations (strictly linked to retrieved record IDs)
CREATE TABLE IF NOT EXISTS citations (
    id                  UUID PRIMARY KEY,
    chat_message_id     UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    citation_index      INTEGER NOT NULL,
    record_type         TEXT NOT NULL CHECK (record_type IN ('file', 'symbol', 'commit', 'edge')),
    record_id           TEXT NOT NULL,
    path                TEXT,
    line_start          INTEGER,
    line_end            INTEGER,
    commit_sha          TEXT,
    snippet             TEXT,
    edge_class          TEXT CHECK (edge_class IN ('direct_static', 'heuristic', 'unresolved'))
);

-- 14. Analysis Reports (Overview, Impact, Signals)
CREATE TABLE IF NOT EXISTS analysis_reports (
    id                  UUID PRIMARY KEY,
    snapshot_id         UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
    report_type         TEXT NOT NULL CHECK (report_type IN ('overview', 'impact', 'signals')),
    target_key          TEXT NOT NULL,
    payload_json        JSONB NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (snapshot_id, report_type, target_key)
);

-- 15. Usage Events (Privacy-conscious: never stores source code or question text)
CREATE TABLE IF NOT EXISTS usage_events (
    id                  UUID PRIMARY KEY,
    repository_id       UUID REFERENCES repositories(id) ON DELETE SET NULL,
    snapshot_id         UUID REFERENCES repository_snapshots(id) ON DELETE SET NULL,
    event_type          TEXT NOT NULL CHECK (event_type IN (
                            'repo_submitted', 'index_completed', 'index_failed',
                            'search_performed', 'symbol_opened', 'graph_explored',
                            'question_asked', 'citation_opened', 'impact_run'
                        )),
    tokens_prompt       INTEGER NOT NULL DEFAULT 0,
    tokens_completion   INTEGER NOT NULL DEFAULT 0,
    latency_ms          INTEGER,
    metadata_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Removal Requests
CREATE TABLE IF NOT EXISTS removal_requests (
    id                  UUID PRIMARY KEY,
    repository_id       UUID REFERENCES repositories(id) ON DELETE SET NULL,
    canonical_name      TEXT NOT NULL,
    requester_contact   TEXT,
    reason              TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'rejected')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =====================================================================
-- Commit Archaeology v3.0 — Verdicts schema additions (VERDICTS.md §4.3)
-- =====================================================================

CREATE TABLE IF NOT EXISTS pull_request (
  id BIGSERIAL PRIMARY KEY,
  repo_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  number INT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL CHECK (state IN ('open','closed')),
  merged BOOLEAN NOT NULL DEFAULT false,
  merged_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  closed_reason TEXT,
  author_login TEXT NOT NULL,
  author_association TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (repo_id, number)
);

CREATE TABLE IF NOT EXISTS pr_file (
  pr_id BIGINT NOT NULL REFERENCES pull_request(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  additions INT,
  deletions INT,
  PRIMARY KEY (pr_id, path)
);

CREATE TABLE IF NOT EXISTS pr_commit (
  pr_id BIGINT NOT NULL REFERENCES pull_request(id) ON DELETE CASCADE,
  commit_sha TEXT NOT NULL,
  PRIMARY KEY (pr_id, commit_sha)
);

CREATE TABLE IF NOT EXISTS issue (
  id BIGSERIAL PRIMARY KEY,
  repo_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  number INT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL,
  author_login TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  UNIQUE (repo_id, number)
);

CREATE TABLE IF NOT EXISTS comment (
  id BIGSERIAL PRIMARY KEY,
  repo_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  parent_type TEXT NOT NULL CHECK (parent_type IN ('issue','pull_request')),
  parent_number INT NOT NULL,
  author_login TEXT NOT NULL,
  author_association TEXT,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS release (
  id BIGSERIAL PRIMARY KEY,
  repo_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  UNIQUE (repo_id, tag)
);

CREATE TABLE IF NOT EXISTS commit_revert (
  revert_sha TEXT NOT NULL,
  reverted_sha TEXT NOT NULL,
  repo_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (revert_sha, reverted_sha)
);

-- Snapshot-scoped historical manifest contents. Only indexed, bounded public source data.
CREATE TABLE IF NOT EXISTS snapshot_manifest_versions (
  snapshot_id UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
  commit_sha TEXT NOT NULL,
  path TEXT NOT NULL,
  content_text TEXT NOT NULL,
  PRIMARY KEY (snapshot_id, commit_sha, path)
);

CREATE TABLE IF NOT EXISTS manifest_dep (
  id BIGSERIAL PRIMARY KEY,
  commit_sha TEXT NOT NULL,
  manifest_path TEXT NOT NULL,
  ecosystem TEXT NOT NULL,
  dep_name TEXT NOT NULL,
  dep_version TEXT NOT NULL,
  UNIQUE (commit_sha, manifest_path, dep_name)
);

CREATE TABLE IF NOT EXISTS ingest_state (
  repo_id UUID PRIMARY KEY REFERENCES repositories(id) ON DELETE CASCADE,
  pr_cursor TEXT,
  issue_cursor TEXT,
  release_cursor TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS verdict_cache (
  id BIGSERIAL PRIMARY KEY,
  repo_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  snapshot_sha TEXT NOT NULL,
  feature TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  verdict_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repo_id, snapshot_sha, feature, input_hash)
);
