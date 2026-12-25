# Commit Archaeology

**Live Deployment:** https://frontend-roan-phi-37.vercel.app

Commit Archaeology turns a public GitHub repository into an inspectable map of its current structure, its Git history, and answers that cite the exact file, symbol, and commit behind every claim.

**Repository code is never executed.** Parsing, dependency graph construction, Git history ingestion, search, and impact traversal are strictly deterministic and run with zero LLM keys configured.

## Architecture & Documentation

- [DECISIONS.md](DECISIONS.md) — Pinned Tree-sitter versions, D-02a clone hardening, operational limits, and D-07 benchmark set.
- [SCHEMA.sql](SCHEMA.sql) — PostgreSQL schema enforcing SHA-keyed immutable snapshots and edge provenance.
- [API_SPEC.md](API_SPEC.md) — Typed API contracts and complete 14-code error taxonomy.
- [SECURITY.md](SECURITY.md) — Threat model covering SSRF, DNS rebinding, clone hardening, path traversal, and prompt injection.
- [LIMITS.md](LIMITS.md) — Honest static-analysis boundaries and snapshot caps (`/limits`).
- [evals/RESULTS.md](evals/RESULTS.md) — Grounded Q&A retrieval & citation-validator benchmark results.
- [design/PROVENANCE.md](design/PROVENANCE.md) — Provenance trace for every demo figure on the marketing site.

## Local Development

### 1. Python Indexer & FastAPI Backend

```bash
python -m venv .venv
.venv/Scripts/activate  # or source .venv/bin/activate
pip install -e ".[dev]"

# Index any local Git repository into PostgreSQL (or embedded pgserver://.pgdata)
archaeology index tests/fixtures/fixture_py_basic --db pgserver://.pgdata

# Start the API server
archaeology serve --host 127.0.0.1 --port 8000
```

### 2. Next.js Frontend

```bash
cd frontend
npm ci
API_ORIGIN=http://127.0.0.1:8000 npm run dev
```

### 3. Tests & Evals

```bash
pytest -v
python evals/run_eval.py --ci
ruff check src tests evals
mypy src
cd frontend && npx playwright test
```

## Hardening and investigations

The repository graph opens with a contextual inspector for historical context and change investigation. A compact introduction appears below the graph and uses the repository README when available.

See [Final hardening report](FINAL_HARDENING_REPORT.md) and [Security implementation audit](SECURITY_IMPLEMENTATION_AUDIT.md) for verification results and remaining limitations. Snapshot-scoped historical manifests are captured during new indexing. Older snapshots may require reindexing to support dependency upgrade history.

For a full hosted installation, run the Python API and worker with PostgreSQL and configure the frontend API_ORIGIN to the trusted backend origin. Without it the frontend uses a limited GitHub REST fallback. The local staging check is available with `python scripts/verify_local_staging.py` after building the frontend.
