# Commit Archaeology

Explore a repository through its code relationships and Git history. Commit Archaeology builds a navigable dependency graph from source files, then connects selected components to the commits and evidence behind them.

[Open the live site](https://frontend-roan-phi-37.vercel.app) · [Explore an example](https://frontend-roan-phi-37.vercel.app/r/encode/httpx)

![Repository graph](design/screens/readme-graph.png)

## What you can explore

- **Structure** shows files and their directed relationships. Names, folders and directional flow are visible when the graph opens. Select a file or connection to inspect its evidence.
- **Why does this exist?** traces the available history of a component and surfaces related changes and discussion evidence.
- **What happens if I change this?** identifies direct dependants, possible downstream impact and relevant tests. Dependency history can also reveal previous reverts or follow-up fixes.
- **Repository introductions** summarize the README below the graph, with a labelled metadata-based summary when a README is unavailable.

The indexer reads repository content without executing it. Python, TypeScript and JavaScript are parsed with Tree-sitter. Static analysis cannot resolve every runtime relationship, so unresolved and heuristic connections are identified separately.

## Run locally

Requirements are Git, Python 3.11 or newer and Node.js 22. The development install includes an embedded PostgreSQL option for local use. A separate PostgreSQL instance can also be configured through `DATABASE_URL`.

### Backend

Create and activate a virtual environment, then install the project.

**PowerShell**

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
```

**macOS or Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e ".[dev]"
```

Index a local Git repository and start the API from the project root.

```bash
archaeology index . --name local/commit-archaeology
archaeology serve --host 127.0.0.1 --port 8000
```

The default database is `pgserver://.pgdata`. To use your own PostgreSQL server, set `DATABASE_URL` before running the commands. The API is available at [localhost:8000](http://127.0.0.1:8000), with interactive documentation at [localhost:8000/docs](http://127.0.0.1:8000/docs).

### Frontend

In a second terminal, install the frontend dependencies and point the development server at the API.

**PowerShell**

```powershell
cd frontend
npm ci
$env:API_ORIGIN = "http://127.0.0.1:8000"
npm run dev
```

**macOS or Linux**

```bash
cd frontend
npm ci
API_ORIGIN=http://127.0.0.1:8000 npm run dev
```

Open [localhost:3000](http://127.0.0.1:3000) to submit a public GitHub repository, or visit [the locally indexed graph](http://127.0.0.1:3000/r/local/commit-archaeology).

The hosted frontend can also serve a limited GitHub REST fallback. Full indexing, historical analysis and snapshot persistence require the Python API and PostgreSQL.

## Project layout

| Path | Purpose |
| --- | --- |
| `frontend/` | Next.js application, graph explorer and repository interface |
| `src/commit_archaeology/` | FastAPI service, Git ingestion, parsers and investigation logic |
| `SCHEMA.sql` | PostgreSQL schema for snapshots, source records and evidence |
| `tests/` | Backend tests and Git fixtures |
| `evals/` | Retrieval and investigation evaluation cases |
| `scripts/` | Local indexing and verification utilities |

## Checks

Run backend checks from the project root with the virtual environment active.

```bash
pytest -q
ruff check src tests evals
mypy src
python evals/run_eval.py --ci
```

Run frontend checks from `frontend/`.

```bash
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npx playwright test
```

Some legacy browser tests still target the previous landing page. Current graph interaction tests can be run separately with `npx playwright test tests/hardening.spec.ts`.

## Documentation

- [Security model](SECURITY.md) covers repository handling and trust boundaries.
- [Analysis limits](LIMITS.md) describes supported languages, resource caps and static analysis limitations.
- [API reference](API_SPEC.md) documents the service endpoints.
- [Architecture decisions](DECISIONS.md) records implementation choices.
- [Verification report](FINAL_HARDENING_REPORT.md) and [security audit](SECURITY_IMPLEMENTATION_AUDIT.md) record the latest checks and remaining deployment limitations.
