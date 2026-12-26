"""FastAPI application implementing API_SPEC.md."""

from __future__ import annotations

import hmac
import threading
import time
import uuid
from collections import defaultdict, deque
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC
from typing import Any

from fastapi import FastAPI, Header, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from commit_archaeology.api.errors import ApiError, api_error_handler, get_request_id
from commit_archaeology.api.github_client import GitHubRepoMeta, fetch_github_repo_metadata
from commit_archaeology.api.introduction import build_repository_introduction, get_repository_readme
from commit_archaeology.api.queries import (
    build_overview_payload,
    compute_impact_analysis,
    compute_signals,
    query_architecture_graph,
    query_graph_neighbourhood,
    query_search,
    resolve_repository_and_snapshot,
)
from commit_archaeology.config import DEFAULT_PARSER_VERSION, Settings, get_settings
from commit_archaeology.db import connect_db, ensure_schema
from commit_archaeology.git_ingest import (
    CanonicalRepoUrl,
    UrlValidationError,
    clone_repository,
    validate_and_canonicalize_github_url,
)
from commit_archaeology.worker import CloneFn, enqueue_index_job, launch_job_async, recover_stalled_jobs


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit_per_min: int) -> None:
        with self._lock:
            self._check_locked(key, limit_per_min)

    def _check_locked(self, key: str, limit_per_min: int) -> None:
        now = time.monotonic()
        if len(self._hits) > 10000:
            for stale in [k for k, v in self._hits.items() if not v or now - v[-1] > 60]:
                del self._hits[stale]
        q = self._hits[key]
        while q and now - q[0] > 60.0:
            q.popleft()
        if len(q) >= limit_per_min:
            retry_after = max(1, int(60 - (now - q[0])))
            raise ApiError(
                429,
                "rate_limited",
                f"Rate limit exceeded. Retry in {retry_after} seconds.",
                "Wait for the retry_after window before sending another request.",
                headers={"Retry-After": str(retry_after)},
                extra={"retry_after": retry_after},
            )
        q.append(now)

    def reset(self) -> None:
        self._hits.clear()


class SubmitRepoRequest(BaseModel):
    url: str = Field(..., min_length=1)


class ImpactRequest(BaseModel):
    target_type: str = Field(..., pattern="^(file|symbol|diff)$")
    target: str = Field(..., min_length=1)
    depth: int = Field(default=2, ge=1, le=3)
    sha: str | None = None


class QuestionRequest(BaseModel):
    question: str = Field(..., min_length=1)
    sha: str | None = None
    session_id: str | None = None


class RemovalRequest(BaseModel):
    canonical_name: str = Field(..., min_length=3)
    requester_contact: str | None = None
    reason: str = Field(..., min_length=3)


MetadataFetcher = Callable[[CanonicalRepoUrl], GitHubRepoMeta]


def create_app(
    *,
    settings: Settings | None = None,
    metadata_fetcher: MetadataFetcher | None = None,
    clone_fn: CloneFn = clone_repository,
    sync_worker: bool = False,
) -> FastAPI:
    cfg = settings or get_settings()
    fetch_meta = metadata_fetcher or (lambda c: fetch_github_repo_metadata(c))
    limiter = RateLimiter()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        with connect_db(cfg.database_url) as conn:
            ensure_schema(conn)
        recover_stalled_jobs(cfg.database_url)
        yield

    app = FastAPI(title="Commit Archaeology API", version="0.1.0", lifespan=lifespan)

    @app.middleware("http")
    async def by_name_rewrite_middleware(request: Request, call_next: Any) -> Any:
        # Normalize /api/repositories/by-name/{owner}/{repo}[/rest] -> /api/repositories/{owner}::{repo}[/rest]
        path = request.scope.get("path", "")
        prefix = "/api/repositories/by-name/"
        if path.startswith(prefix):
            parts = path[len(prefix) :].split("/", 2)
            if len(parts) >= 2 and parts[0] and parts[1]:
                rest = f"/{parts[2]}" if len(parts) == 3 and parts[2] else ""
                new_path = f"/api/repositories/{parts[0]}::{parts[1]}{rest}"
                request.scope["path"] = new_path
                request.scope["raw_path"] = new_path.encode("utf-8")
        return await call_next(request)

    app.state.settings = cfg
    app.state.limiter = limiter
    app.state.fetch_meta = fetch_meta
    app.state.clone_fn = clone_fn
    app.state.sync_worker = sync_worker

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins_list,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next: Any) -> Any:
        rid = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = rid
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Request-ID"] = rid
        return response

    app.add_exception_handler(ApiError, api_error_handler)  # type: ignore[arg-type]

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        rid = get_request_id(request)
        errs = exc.errors()
        first = errs[0] if errs else {}
        loc = ".".join(str(x) for x in first.get("loc", ["body"]))
        detail = str(first.get("msg", "Invalid parameter"))
        return JSONResponse(
            status_code=422,
            headers={"X-Request-ID": rid},
            content={
                "code": "validation_error",
                "message": f'Invalid value for field "{loc}": {detail}.',
                "request_id": rid,
                "hint": "Check the request parameters and try again.",
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, _exc: Exception) -> JSONResponse:
        rid = get_request_id(request)
        return JSONResponse(
            status_code=500,
            headers={"X-Request-ID": rid},
            content={
                "code": "internal_error",
                "message": f"An unexpected server error occurred (request {rid}).",
                "request_id": rid,
                "hint": "Retry the request or reference the request_id when reporting.",
            },
        )

    @app.get("/api/health")
    def health() -> dict[str, str]:
        with connect_db(cfg.database_url) as conn:
            conn.execute("SELECT 1").fetchone()
        return {
            "status": "ok",
            "database": "connected",
            "parser_version": DEFAULT_PARSER_VERSION,
        }

    @app.get("/api/repositories")
    def list_repositories(
        demo_only: bool = Query(default=False),
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        where = "WHERE r.is_demo = TRUE" if demo_only else ""
        with connect_db(cfg.database_url) as conn:
            total_row = conn.execute(f"SELECT COUNT(*)::int AS cnt FROM repositories r {where}").fetchone()
            total = int(total_row["cnt"]) if total_row else 0
            rows = conn.execute(
                f"""
                SELECT r.id::text AS id, r.canonical_name, r.owner, r.name, r.url,
                       r.default_branch, r.latest_sha, r.is_demo,
                       s.id::text AS snapshot_id, s.status AS snapshot_status,
                       s.files_parsed, s.symbols_count, s.edges_count, s.commits_count,
                       s.stage_timings_json, s.completed_at
                FROM repositories r
                LEFT JOIN LATERAL (
                    SELECT * FROM repository_snapshots rs
                    WHERE rs.repository_id = r.id
                    ORDER BY CASE WHEN rs.status IN ('ready', 'partial') THEN 0 ELSE 1 END,
                             rs.created_at DESC
                    LIMIT 1
                ) s ON TRUE
                {where}
                ORDER BY r.is_demo DESC, r.updated_at DESC
                LIMIT %s OFFSET %s
                """,
                (limit, offset),
            ).fetchall()
            items = []
            for r in rows:
                d = dict(r)
                if d.get("completed_at"):
                    d["completed_at"] = d["completed_at"].isoformat()
                items.append(d)
            return {
                "items": items,
                "total": total,
                "limit": limit,
                "offset": offset,
                "has_more": offset + len(items) < total,
            }

    @app.post("/api/repositories")
    def submit_repository(req: SubmitRepoRequest, request: Request) -> JSONResponse:
        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"submit:{client_ip}", cfg.rate_limit_submit_per_min)

        try:
            canon = validate_and_canonicalize_github_url(req.url)
        except UrlValidationError as err:
            raise ApiError(400, err.code, err.message, err.hint) from err

        meta = app.state.fetch_meta(canon)
        job_info = enqueue_index_job(
            db_url=cfg.database_url,
            canonical_name=canon.canonical_name,
            owner=canon.owner,
            repo_name=canon.repo,
            https_url=canon.https_url,
            default_branch=meta.default_branch,
            commit_sha=meta.head_sha,
        )

        rid = get_request_id(request)
        if job_info["in_progress"]:
            return JSONResponse(
                status_code=202,
                headers={"X-Request-ID": rid},
                content={
                    "code": "index_in_progress",
                    "message": f"Indexing is already running for {canon.canonical_name} at {meta.head_sha}.",
                    "request_id": rid,
                    "hint": "Poll GET /api/repositories/{id} for stage progress.",
                    **job_info,
                },
            )

        if job_info["reused"]:
            return JSONResponse(
                status_code=200,
                headers={"X-Request-ID": rid},
                content=job_info,
            )

        with connect_db(cfg.database_url) as conn:
            conn.execute(
                "INSERT INTO usage_events (id, repository_id, snapshot_id, event_type) "
                "VALUES (%s, %s, %s, 'repo_submitted')",
                (uuid.uuid4(), uuid.UUID(job_info["repository_id"]), uuid.UUID(job_info["snapshot_id"])),
            )
            conn.commit()

        if app.state.sync_worker:
            from commit_archaeology.worker import run_index_job

            run_index_job(
                job_id=uuid.UUID(job_info["job_id"]),
                snapshot_id=uuid.UUID(job_info["snapshot_id"]),
                repository_id=uuid.UUID(job_info["repository_id"]),
                canonical_name=canon.canonical_name,
                clone_url=canon.clone_url,
                https_url=canon.https_url,
                db_url=cfg.database_url,
                clone_fn=app.state.clone_fn,
            )
        else:
            launch_job_async(
                job_id=uuid.UUID(job_info["job_id"]),
                snapshot_id=uuid.UUID(job_info["snapshot_id"]),
                repository_id=uuid.UUID(job_info["repository_id"]),
                canonical_name=canon.canonical_name,
                clone_url=canon.clone_url,
                https_url=canon.https_url,
                db_url=cfg.database_url,
                clone_fn=app.state.clone_fn,
            )

        return JSONResponse(
            status_code=201,
            headers={"X-Request-ID": rid},
            content=job_info,
        )

    @app.get("/api/repositories/by-name/{owner}/{repo}")
    def get_repository_by_name(
        owner: str,
        repo: str,
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        return _get_repo_detail(cfg.database_url, f"{owner}/{repo}", sha)

    @app.get("/api/repositories/{repo_id}")
    def get_repository(
        repo_id: str,
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        return _get_repo_detail(cfg.database_url, repo_id, sha)

    def _get_repo_detail(db_url: str, identifier: str, sha: str | None) -> dict[str, Any]:
        repo, snap = resolve_repository_and_snapshot(db_url, identifier, sha=sha, require_ready=False)
        with connect_db(db_url) as conn:
            job = conn.execute(
                "SELECT * FROM index_jobs WHERE snapshot_id = %s ORDER BY created_at DESC LIMIT 1",
                (snap["id"],),
            ).fetchone()

        overview = (
            build_overview_payload(db_url, snap["id"])
            if snap["status"] in ("ready", "partial")
            else {"languages": [], "central_modules": [], "recently_changed": []}
        )

        return {
            "repository": {
                "id": str(repo["id"]),
                "canonical_name": repo["canonical_name"],
                "owner": repo["owner"],
                "name": repo["name"],
                "url": repo["url"],
                "default_branch": repo["default_branch"],
                "latest_sha": repo["latest_sha"],
            },
            "snapshot": {
                "id": str(snap["id"]),
                "commit_sha": snap["commit_sha"],
                "branch": snap["branch"],
                "status": snap["status"],
                "partial_reason": snap["partial_reason"],
                "error_code": snap["error_code"],
                "error_stage": snap["error_stage"],
                "error_message": snap["error_message"],
                "files_total": snap["files_total"],
                "files_parsed": snap["files_parsed"],
                "files_partial": snap["files_partial"],
                "files_excluded": snap["files_excluded"],
                "symbols_count": snap["symbols_count"],
                "edges_count": snap["edges_count"],
                "commits_count": snap["commits_count"],
                "stage_timings": snap["stage_timings_json"],
                "exclusion_reasons": snap["exclusion_reasons_json"],
                "parser_version": snap["parser_version"],
                "created_at": snap["created_at"].isoformat() if snap["created_at"] else None,
                "completed_at": snap["completed_at"].isoformat() if snap["completed_at"] else None,
                "job_counters": job["counters_json"] if job else {},
            },
            "overview": overview,
        }

    @app.get("/api/repositories/{repo_id}/tree")
    def get_tree(
        repo_id: str,
        sha: str | None = Query(default=None),
        q: str | None = Query(default=None),
        limit: int = Query(default=200, ge=1, le=500),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        _repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        with connect_db(cfg.database_url) as conn:
            if q:
                pat = f"%{q.strip()}%"
                total_r = conn.execute(
                    "SELECT COUNT(*)::int AS cnt FROM files WHERE snapshot_id = %s AND path ILIKE %s",
                    (snap["id"], pat),
                ).fetchone()
                rows = conn.execute(
                    """
                    SELECT id::text AS id, path, language, size_bytes, line_count, is_test,
                           is_binary, excluded_reason, parse_status, parse_error, parse_error_line
                    FROM files
                    WHERE snapshot_id = %s AND path ILIKE %s
                    ORDER BY path ASC
                    LIMIT %s OFFSET %s
                    """,
                    (snap["id"], pat, limit, offset),
                ).fetchall()
            else:
                total_r = conn.execute(
                    "SELECT COUNT(*)::int AS cnt FROM files WHERE snapshot_id = %s",
                    (snap["id"],),
                ).fetchone()
                rows = conn.execute(
                    """
                    SELECT id::text AS id, path, language, size_bytes, line_count, is_test,
                           is_binary, excluded_reason, parse_status, parse_error, parse_error_line
                    FROM files
                    WHERE snapshot_id = %s
                    ORDER BY path ASC
                    LIMIT %s OFFSET %s
                    """,
                    (snap["id"], limit, offset),
                ).fetchall()
            total = int(total_r["cnt"]) if total_r else 0
            items = [dict(r) for r in rows]
            return {
                "snapshot_id": str(snap["id"]),
                "commit_sha": snap["commit_sha"],
                "items": items,
                "total": total,
                "limit": limit,
                "offset": offset,
                "has_more": offset + len(items) < total,
            }

    @app.get("/api/repositories/{repo_id}/files/content")
    def get_file_content(
        repo_id: str,
        path: str | None = Query(default=None),
        file_id: str | None = Query(default=None),
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        if not path and not file_id:
            raise ApiError(
                422,
                "validation_error",
                'Invalid value for field "path": provide either path or file_id.',
                "Specify ?path=src/app.py or ?file_id=<uuid>.",
            )
        _repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        with connect_db(cfg.database_url) as conn:
            if file_id:
                frow = conn.execute(
                    "SELECT * FROM files WHERE snapshot_id = %s AND id::text = %s",
                    (snap["id"], file_id),
                ).fetchone()
            else:
                frow = conn.execute(
                    "SELECT * FROM files WHERE snapshot_id = %s AND path = %s",
                    (snap["id"], path),
                ).fetchone()
            if not frow:
                raise ApiError(
                    404,
                    "snapshot_not_found",
                    f'File "{path or file_id}" was not found in snapshot {snap["commit_sha"][:8]}.',
                    "Choose a file from GET /api/repositories/{id}/tree.",
                )
            syms = conn.execute(
                """
                SELECT id::text AS id, qualified_name, name, kind, line_start, line_end,
                       signature, docstring, is_exported, is_test, parser_version
                FROM symbols
                WHERE file_id = %s
                ORDER BY line_start ASC
                """,
                (frow["id"],),
            ).fetchall()
            edges = conn.execute(
                """
                SELECT id::text AS id, source_node_type, source_node_id, source_label,
                       target_node_type, target_node_id, target_label, edge_type,
                       evidence_type, source_path, source_line_start, source_line_end,
                       resolution_status, confidence, unresolved_reason, parser_version
                FROM dependency_edges
                WHERE snapshot_id = %s
                  AND (source_node_id = %s OR target_node_id = %s OR source_path = %s)
                  AND edge_type != 'contains'
                ORDER BY source_line_start ASC
                """,
                (snap["id"], str(frow["id"]), str(frow["id"]), frow["path"]),
            ).fetchall()
            return {
                "commit_sha": snap["commit_sha"],
                "file": {
                    "id": str(frow["id"]),
                    "path": frow["path"],
                    "language": frow["language"],
                    "size_bytes": frow["size_bytes"],
                    "line_count": frow["line_count"],
                    "is_test": frow["is_test"],
                    "is_binary": frow["is_binary"],
                    "excluded_reason": frow["excluded_reason"],
                    "parse_status": frow["parse_status"],
                    "parse_error": frow["parse_error"],
                    "parse_error_line": frow["parse_error_line"],
                    "parser_version": frow["parser_version"],
                },
                "content": frow["content_text"],
                "symbols": [dict(s) for s in syms],
                "edges": [dict(e) for e in edges],
            }

    @app.get("/api/repositories/{repo_id}/symbols")
    def get_symbols(
        repo_id: str,
        q: str | None = Query(default=None),
        kind: str | None = Query(default=None),
        path: str | None = Query(default=None),
        sha: str | None = Query(default=None),
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        _repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        clauses = ["snapshot_id = %s"]
        params: list[Any] = [snap["id"]]
        if q:
            pat = f"%{q.strip()}%"
            clauses.append("(name ILIKE %s OR qualified_name ILIKE %s OR path ILIKE %s)")
            params.extend([pat, pat, pat])
        if kind:
            clauses.append("kind = %s")
            params.append(kind)
        if path:
            clauses.append("path = %s")
            params.append(path)
        where_sql = " AND ".join(clauses)
        with connect_db(cfg.database_url) as conn:
            total_r = conn.execute(
                f"SELECT COUNT(*)::int AS cnt FROM symbols WHERE {where_sql}",
                params,
            ).fetchone()
            rows = conn.execute(
                f"""
                SELECT id::text AS id, file_id::text AS file_id, path, qualified_name, name, kind,
                       line_start, line_end, signature, docstring, is_exported, is_test, parser_version
                FROM symbols
                WHERE {where_sql}
                ORDER BY path ASC, line_start ASC
                LIMIT %s OFFSET %s
                """,
                [*params, limit, offset],
            ).fetchall()
            total = int(total_r["cnt"]) if total_r else 0
            items = [{**dict(r), "commit_sha": snap["commit_sha"]} for r in rows]
            return {
                "commit_sha": snap["commit_sha"],
                "items": items,
                "total": total,
                "limit": limit,
                "offset": offset,
                "has_more": offset + len(items) < total,
            }

    @app.get("/api/repositories/{repo_id}/search")
    def search_repo(
        repo_id: str,
        q: str = Query(default=""),
        doc_type: str = Query(default="all", alias="type", pattern="^(all|file|symbol|commit)$"),
        sha: str | None = Query(default=None),
        limit: int = Query(default=25, ge=1, le=100),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        res = query_search(cfg.database_url, snap["id"], snap["commit_sha"], q, doc_type, limit, offset)
        with connect_db(cfg.database_url) as conn:
            conn.execute(
                "INSERT INTO usage_events (id, repository_id, snapshot_id, event_type) "
                "VALUES (%s, %s, %s, 'search_performed')",
                (uuid.uuid4(), repo["id"], snap["id"]),
            )
            conn.commit()
        return res

    @app.get("/api/repositories/{repo_id}/graph")
    def get_graph(
        repo_id: str,
        center_id: str | None = Query(default=None),
        center_path: str | None = Query(default=None),
        depth: int = Query(default=1, ge=1, le=3),
        edge_class: str | None = Query(default=None, pattern="^(direct_static|heuristic|unresolved)$"),
        node_type: str | None = Query(default=None),
        directory: str | None = Query(default=None),
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        payload = query_graph_neighbourhood(
            cfg.database_url,
            snap["id"],
            snap["commit_sha"],
            center_id=center_id,
            center_path=center_path,
            depth=depth,
            edge_class=edge_class,
            node_type=node_type,
            directory=directory,
        )
        with connect_db(cfg.database_url) as conn:
            conn.execute(
                "INSERT INTO usage_events (id, repository_id, snapshot_id, event_type) "
                "VALUES (%s, %s, %s, 'graph_explored')",
                (uuid.uuid4(), repo["id"], snap["id"]),
            )
            conn.commit()
        return payload

    @app.get("/api/repositories/{repo_id}/architecture")
    def get_architecture(
        repo_id: str,
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        return query_architecture_graph(
            cfg.database_url,
            snap["id"],
            snap["commit_sha"],
            repo_url=str(repo["url"]),
            owner=str(repo["owner"]),
            repo_name=str(repo["name"]),
        )

    @app.get("/api/repositories/{repo_id}/introduction")
    def get_introduction(
        repo_id: str,
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        with connect_db(cfg.database_url) as conn:
            rows = conn.execute(
                """SELECT path FROM files WHERE snapshot_id = %s AND parse_status IN ('parsed','partial')
                   ORDER BY path LIMIT 2500""",
                (snap["id"],),
            ).fetchall()
        names = {
            "main.py",
            "__main__.py",
            "cli.py",
            "app.py",
            "main.ts",
            "main.tsx",
            "index.ts",
            "index.tsx",
            "page.tsx",
            "route.ts",
            "server.ts",
            "server.js",
        }
        entry_points = [
            {"file": str(r["path"]).rsplit("/", 1)[-1], "path": str(r["path"]), "role": "Conventional entry filename"}
            for r in rows
            if str(r["path"]).rsplit("/", 1)[-1].lower() in names
        ][:5]
        return build_repository_introduction(
            cfg.database_url,
            snap["id"],
            owner=str(repo["owner"]),
            repo_name=str(repo["name"]),
            entry_points=entry_points,
        )

    @app.get("/api/repositories/by-name/{owner}/{repo}/readme")
    def get_readme_by_name(
        owner: str,
        repo: str,
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        return get_repository_readme(owner, repo, sha=sha, db_url=cfg.database_url)

    @app.get("/api/repositories/{repo_id}/readme")
    def get_readme(
        repo_id: str,
        sha: str | None = Query(default=None),
    ) -> dict[str, Any]:
        if "::" in repo_id:
            owner, _, repo_name = repo_id.partition("::")
            return get_repository_readme(owner, repo_name, sha=sha, db_url=cfg.database_url)
        repo_row, _snap = resolve_repository_and_snapshot(
            cfg.database_url, repo_id, sha=sha, require_ready=True
        )
        return get_repository_readme(
            str(repo_row["owner"]),
            str(repo_row["name"]),
            sha=sha,
            db_url=cfg.database_url,
        )

    @app.get("/api/repositories/{repo_id}/commits")
    def get_commits(
        repo_id: str,
        author: str | None = Query(default=None),
        path: str | None = Query(default=None),
        since: str | None = Query(default=None),
        until: str | None = Query(default=None),
        sha: str | None = Query(default=None),
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
        oldest_first: bool = Query(default=False),
    ) -> dict[str, Any]:
        _repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        clauses = ["c.snapshot_id = %s"]
        params: list[Any] = [snap["id"]]
        if author:
            clauses.append("(c.author_name ILIKE %s OR c.author_email ILIKE %s)")
            params.extend([f"%{author}%", f"%{author}%"])
        if since:
            clauses.append("c.authored_at >= %s::timestamptz")
            params.append(since)
        if until:
            clauses.append("c.authored_at <= %s::timestamptz")
            params.append(until)
        if path:
            clauses.append(
                "EXISTS (SELECT 1 FROM commit_files cf WHERE cf.commit_id = c.id "
                "AND (cf.path = %s OR cf.old_path = %s))"
            )
            params.extend([path, path])
        where_sql = " AND ".join(clauses)
        with connect_db(cfg.database_url) as conn:
            total_r = conn.execute(
                f"SELECT COUNT(*)::int AS cnt FROM commits c WHERE {where_sql}",
                params,
            ).fetchone()
            direction = "ASC" if oldest_first else "DESC"
            rows = conn.execute(
                f"""
                SELECT c.id::text AS id, c.sha, c.parent_shas_json, c.author_name, c.author_email,
                       c.authored_at, c.committer_name, c.committer_at, c.message,
                       c.files_changed_count, c.insertions, c.deletions,
                       COALESCE(
                           (SELECT json_agg(json_build_object(
                               'path', cf.path,
                               'old_path', cf.old_path,
                               'change_type', cf.change_type,
                               'insertions', cf.insertions,
                               'deletions', cf.deletions
                           ) ORDER BY cf.path)
                            FROM commit_files cf WHERE cf.commit_id = c.id),
                           '[]'::json
                       ) AS files
                FROM commits c
                WHERE {where_sql}
                ORDER BY c.authored_at {direction}, c.sha {direction}
                LIMIT %s OFFSET %s
                """,
                [*params, limit, offset],
            ).fetchall()
            total = int(total_r["cnt"]) if total_r else 0
            items = []
            for r in rows:
                d = dict(r)
                d["parent_shas"] = d.pop("parent_shas_json")
                d["authored_at"] = d["authored_at"].isoformat() if d["authored_at"] else None
                d["committer_at"] = d["committer_at"].isoformat() if d["committer_at"] else None
                items.append(d)
            return {
                "commit_sha": snap["commit_sha"],
                "items": items,
                "total": total,
                "limit": limit,
                "offset": offset,
                "has_more": offset + len(items) < total,
            }

    @app.get("/api/commits/{sha}")
    def get_commit_detail(
        sha: str,
        repository_id: str | None = Query(default=None),
    ) -> dict[str, Any]:
        with connect_db(cfg.database_url) as conn:
            if repository_id:
                repo, snap = resolve_repository_and_snapshot(cfg.database_url, repository_id, require_ready=True)
                crow = conn.execute(
                    "SELECT * FROM commits WHERE snapshot_id = %s AND sha = %s",
                    (snap["id"], sha),
                ).fetchone()
            else:
                crow = conn.execute(
                    "SELECT * FROM commits WHERE sha = %s ORDER BY authored_at DESC LIMIT 1",
                    (sha,),
                ).fetchone()
            if not crow:
                raise ApiError(
                    404,
                    "snapshot_not_found",
                    f'Commit "{sha}" was not found in indexed history.',
                    "Verify the commit SHA belongs to an indexed repository.",
                )
            files = conn.execute(
                """
                SELECT path, old_path, change_type, insertions, deletions, is_binary
                FROM commit_files
                WHERE commit_id = %s
                ORDER BY path ASC
                """,
                (crow["id"],),
            ).fetchall()
            touched_paths = [f["path"] for f in files]
            linked_syms: list[dict[str, Any]] = []
            if touched_paths:
                srows = conn.execute(
                    """
                    SELECT id::text AS id, path, qualified_name, kind, line_start, line_end
                    FROM symbols
                    WHERE snapshot_id = %s AND path = ANY(%s)
                    ORDER BY path ASC, line_start ASC
                    LIMIT 40
                    """,
                    (crow["snapshot_id"], touched_paths),
                ).fetchall()
                linked_syms = [dict(s) for s in srows]
            return {
                "sha": crow["sha"],
                "parent_shas": crow["parent_shas_json"],
                "author_name": crow["author_name"],
                "author_email": crow["author_email"],
                "authored_at": crow["authored_at"].isoformat() if crow["authored_at"] else None,
                "committer_name": crow["committer_name"],
                "committer_at": crow["committer_at"].isoformat() if crow["committer_at"] else None,
                "message": crow["message"],
                "files_changed_count": crow["files_changed_count"],
                "insertions": crow["insertions"],
                "deletions": crow["deletions"],
                "files": [dict(f) for f in files],
                "linked_symbols": linked_syms,
            }

    @app.get("/api/files/{file_id}/history")
    def get_file_history(
        file_id: str,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        with connect_db(cfg.database_url) as conn:
            frow = conn.execute("SELECT * FROM files WHERE id::text = %s", (file_id,)).fetchone()
            if not frow:
                raise ApiError(
                    404,
                    "snapshot_not_found",
                    f'File "{file_id}" was not found.',
                    "Provide a valid indexed file UUID.",
                )
            # Follow rename chain simply via path/old_path match
            rows = conn.execute(
                """
                SELECT c.sha, c.author_name, c.authored_at, c.message,
                       cf.path, cf.old_path, cf.change_type, cf.insertions, cf.deletions
                FROM commit_files cf
                JOIN commits c ON c.id = cf.commit_id
                WHERE cf.snapshot_id = %s
                  AND (cf.path = %s OR cf.old_path = %s)
                ORDER BY c.authored_at DESC
                LIMIT %s OFFSET %s
                """,
                (frow["snapshot_id"], frow["path"], frow["path"], limit, offset),
            ).fetchall()
            items = [
                {
                    **dict(r),
                    "authored_at": r["authored_at"].isoformat() if r["authored_at"] else None,
                }
                for r in rows
            ]
            return {
                "file_id": file_id,
                "path": frow["path"],
                "items": items,
                "total": len(items),
                "limit": limit,
                "offset": offset,
                "has_more": False,
            }

    @app.get("/api/repositories/{repo_id}/compare")
    def compare_revisions(
        repo_id: str,
        base_sha: str = Query(..., min_length=4),
        head_sha: str = Query(..., min_length=4),
    ) -> dict[str, Any]:
        _repo, base_snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=base_sha, require_ready=True)
        _repo2, head_snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=head_sha, require_ready=True)
        with connect_db(cfg.database_url) as conn:
            base_files = {
                r["path"]: r["blob_sha"]
                for r in conn.execute(
                    "SELECT path, blob_sha FROM files WHERE snapshot_id = %s",
                    (base_snap["id"],),
                ).fetchall()
            }
            head_files = {
                r["path"]: r["blob_sha"]
                for r in conn.execute(
                    "SELECT path, blob_sha FROM files WHERE snapshot_id = %s",
                    (head_snap["id"],),
                ).fetchall()
            }
            added = sorted(p for p in head_files if p not in base_files)
            removed = sorted(p for p in base_files if p not in head_files)
            changed = sorted(p for p in head_files if p in base_files and head_files[p] != base_files[p])

            base_syms = {
                (r["path"], r["qualified_name"], r["kind"])
                for r in conn.execute(
                    "SELECT path, qualified_name, kind FROM symbols WHERE snapshot_id = %s",
                    (base_snap["id"],),
                ).fetchall()
            }
            head_syms = {
                (r["path"], r["qualified_name"], r["kind"])
                for r in conn.execute(
                    "SELECT path, qualified_name, kind FROM symbols WHERE snapshot_id = %s",
                    (head_snap["id"],),
                ).fetchall()
            }
            syms_added = [{"path": p, "qualified_name": q, "kind": k} for p, q, k in sorted(head_syms - base_syms)]
            syms_removed = [{"path": p, "qualified_name": q, "kind": k} for p, q, k in sorted(base_syms - head_syms)]

            return {
                "base_sha": base_snap["commit_sha"],
                "head_sha": head_snap["commit_sha"],
                "files_added": added,
                "files_removed": removed,
                "files_changed": changed,
                "symbols_added": syms_added,
                "symbols_removed": syms_removed,
            }

    @app.post("/api/repositories/{repo_id}/impact")
    def impact_analysis(repo_id: str, req: ImpactRequest) -> dict[str, Any]:
        repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=req.sha, require_ready=True)
        res = compute_impact_analysis(
            cfg.database_url,
            snap["id"],
            snap["commit_sha"],
            req.target_type,
            req.target,
            req.depth,
        )
        with connect_db(cfg.database_url) as conn:
            conn.execute(
                "INSERT INTO usage_events (id, repository_id, snapshot_id, event_type) "
                "VALUES (%s, %s, %s, 'impact_run')",
                (uuid.uuid4(), repo["id"], snap["id"]),
            )
            conn.commit()
        return res

    @app.get("/api/repositories/{repo_id}/signals")
    def get_signals(repo_id: str, sha: str | None = Query(default=None)) -> dict[str, Any]:
        _repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        return compute_signals(cfg.database_url, snap["id"], snap["commit_sha"])

    def _resolve_repo_for_verdict(
        repo_url: str | None, repo_id: str | None, sha: str | None
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        target_key = repo_id
        if not target_key and repo_url:
            try:
                canon = validate_and_canonicalize_github_url(repo_url)
                target_key = canon.canonical_name
            except UrlValidationError as exc:
                raise ApiError(
                    400,
                    "VERDICT_TARGET_INVALID",
                    str(exc),
                    "Provide a valid public GitHub repository URL.",
                ) from exc
        if not target_key:
            raise ApiError(
                400,
                "VERDICT_TARGET_INVALID",
                "Either repo_url or repo_id is required.",
                "Provide a GitHub repository URL or repository ID.",
            )
        try:
            return resolve_repository_and_snapshot(cfg.database_url, target_key, sha=sha, require_ready=False)
        except ApiError as exc:
            if exc.status_code == 404:
                raise ApiError(
                    409,
                    "VERDICT_REPO_NOT_INGESTED",
                    f"Repository {target_key} has not been indexed yet.",
                    "Submit the repository via POST /api/repositories first.",
                ) from exc
            raise

    @app.post("/v1/verdicts/repo-liveness")
    @app.post("/api/verdicts/repo-liveness")
    def repo_liveness_verdict(payload: dict[str, Any], request: Request) -> dict[str, Any]:
        from dataclasses import asdict

        from commit_archaeology.api.queries import (
            query_issues,
            query_pull_requests,
            query_releases,
        )
        from commit_archaeology.verdicts.liveness import LivenessEngine

        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"verdict:{client_ip}", cfg.rate_limit_ask_per_min)

        engine = LivenessEngine()
        # Direct payload mode (used by unit tests and offline evaluation)
        if any(k in payload for k in ("commits", "pull_requests", "issues", "releases")):
            verdict = engine.compute(
                payload,
                request={
                    "repo_url": str(payload.get("repo_url", "")),
                    "snapshot_sha": str(payload.get("snapshot_sha", "")),
                },
            )
            return asdict(verdict)

        repo, snap = _resolve_repo_for_verdict(
            payload.get("repo_url"), payload.get("repo_id"), payload.get("snapshot_sha") or payload.get("sha")
        )
        with connect_db(cfg.database_url) as conn:
            commit_rows = conn.execute(
                """
                SELECT sha, author_name, author_email, authored_at, message
                FROM commits
                WHERE snapshot_id = %s
                ORDER BY authored_at DESC
                """,
                (snap["id"],),
            ).fetchall()
            prs = query_pull_requests(cfg.database_url, repo["id"], limit=500)
            issues = query_issues(cfg.database_url, repo["id"], limit=500)
            releases = query_releases(cfg.database_url, repo["id"], limit=100)
            comments = conn.execute(
                """
                SELECT parent_type, parent_number, author_login, author_association, body, created_at
                FROM comment
                WHERE repo_id = %s
                """,
                (repo["id"],),
            ).fetchall()

        repo_index = {
            "commits": [
                {
                    "sha": r["sha"],
                    "author_name": r["author_name"],
                    "author_email": r["author_email"],
                    "committed_at": r["authored_at"].isoformat()
                    if hasattr(r["authored_at"], "isoformat")
                    else str(r["authored_at"]),
                    "message": r["message"],
                }
                for r in commit_rows
            ],
            "pull_requests": prs,
            "issues": issues,
            "releases": releases,
            "comments": comments,
            "archived": bool(payload.get("archived", False)),
        }
        verdict = engine.compute(
            repo_index,
            request={
                "repo_url": repo.get("url", ""),
                "snapshot_sha": snap["commit_sha"],
            },
        )
        return asdict(verdict)

    @app.post("/v1/verdicts/rejected-idea")
    @app.post("/api/verdicts/rejected-idea")
    def rejected_idea_verdict(payload: dict[str, Any], request: Request) -> dict[str, Any]:
        from dataclasses import asdict

        from commit_archaeology.verdicts.rejected_idea import RejectedIdeaEngine, RejectedIdeaRequest

        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"verdict:{client_ip}", cfg.rate_limit_ask_per_min)

        target = payload.get("target")
        if isinstance(target, dict):
            kind = str(target.get("kind", "idea"))
            value = str(target.get("value", "")).strip()
            if not value or len(value) > 500:
                raise ApiError(
                    400,
                    "VERDICT_TARGET_INVALID",
                    "target.value must be non-empty and at most 500 characters.",
                    "Provide a valid file path, symbol, or idea description.",
                )
            paths = [value.lstrip("./")] if kind == "file" else []
            idea = value
        else:
            idea = str(payload.get("idea", "")).strip()
            if not idea or len(idea) > 500:
                raise ApiError(
                    400,
                    "VERDICT_TARGET_INVALID",
                    "idea must be non-empty and at most 500 characters.",
                    "Provide a valid file path, symbol, or idea description.",
                )
            paths = [str(p) for p in payload.get("paths", [])]

        repo, snap = _resolve_repo_for_verdict(
            payload.get("repo_url"), payload.get("repo_id"), payload.get("snapshot_sha") or payload.get("sha")
        )
        engine = RejectedIdeaEngine()
        with connect_db(cfg.database_url) as conn:
            verdict = engine.compute_from_db(
                conn,
                repo["id"],
                RejectedIdeaRequest(
                    idea=idea,
                    paths=paths,
                    repo_id=str(repo["id"]),
                    snapshot_sha=snap["commit_sha"],
                ),
                snapshot_sha=snap["commit_sha"],
                repo_url=repo.get("url", ""),
            )
        return asdict(verdict)

    @app.post("/v1/verdicts/dependency-upgrade")
    @app.post("/api/verdicts/dependency-upgrade")
    def dependency_upgrade_verdict(payload: dict[str, Any], request: Request) -> dict[str, Any]:
        from dataclasses import asdict
        from datetime import datetime

        from commit_archaeology.verdicts.dependency_upgrade.engine import DependencyUpgradeEngine

        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"verdict:{client_ip}", cfg.rate_limit_ask_per_min)

        packages: list[str] = []
        if payload.get("dependency"):
            packages = [str(payload["dependency"]).strip()]
        elif isinstance(payload.get("packages"), list):
            packages = [str(p).strip() for p in payload["packages"] if str(p).strip()]

        if not packages:
            raise ApiError(
                400,
                "VERDICT_TARGET_INVALID",
                "dependency (or packages) is required.",
                "Provide the dependency name to check.",
            )

        repo, snap = _resolve_repo_for_verdict(
            payload.get("repo_url"), payload.get("repo_id"), payload.get("snapshot_sha") or payload.get("sha")
        )
        with connect_db(cfg.database_url) as conn:
            engine = DependencyUpgradeEngine(conn)
            verdict = engine.compute(
                str(repo["id"]),
                packages[:10],
                snapshot_id=snap["id"],
                snapshot_sha=snap["commit_sha"],
                target_version=payload.get("target_version"),
                repo_url=repo["url"],
            )

        out = asdict(verdict)
        out["snapshot_sha"] = snap["commit_sha"]
        out["computed_at"] = datetime.now(UTC).isoformat()
        if payload.get("target_version"):
            out.setdefault("caveats", []).append(
                f"Target version {payload['target_version']} noted; historical bumps are the only signal."
            )
        return out

    @app.post("/api/repositories/{repo_id}/questions")
    def ask_question(
        repo_id: str,
        req: QuestionRequest,
        request: Request,
    ) -> JSONResponse:
        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"ask:{client_ip}", cfg.rate_limit_ask_per_min)
        repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=req.sha, require_ready=True)

        # Wired in full in Stage 5; import lazily so Stage 2 remains modular
        from commit_archaeology.qa.pipeline import answer_repository_question

        result = answer_repository_question(
            db_url=cfg.database_url,
            repository_id=repo["id"],
            snapshot_id=snap["id"],
            commit_sha=snap["commit_sha"],
            question=req.question,
            session_id=req.session_id,
            settings=cfg,
        )
        rid = get_request_id(request)
        if result["status"] == "unsupported":
            raise ApiError(
                422,
                "question_unsupported",
                "This question asks about runtime or unsupported information outside static evidence.",
                "Ask about indexed files, symbols, static dependencies, or commit history.",
            )
        if result["status"] == "evidence_only" and request.headers.get("X-Strict-LLM") == "true":
            return JSONResponse(
                status_code=503,
                headers={"X-Request-ID": rid},
                content={
                    "code": "llm_unavailable",
                    "message": "Evidence only, no written answer. The language model is unavailable.",
                    "request_id": rid,
                    "hint": "Inspect the retrieved evidence records returned in the payload.",
                    **result,
                },
            )
        return JSONResponse(status_code=200, headers={"X-Request-ID": rid}, content=result)

    @app.get("/api/repositories/{repo_id}/questions")
    def list_questions(
        repo_id: str,
        sha: str | None = Query(default=None),
        limit: int = Query(default=30, ge=1, le=100),
        offset: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        _repo, snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, sha=sha, require_ready=True)
        with connect_db(cfg.database_url) as conn:
            total_r = conn.execute(
                "SELECT COUNT(*)::int AS cnt FROM chat_messages WHERE snapshot_id = %s",
                (snap["id"],),
            ).fetchone()
            rows = conn.execute(
                """
                SELECT id::text AS id, session_id::text AS session_id, question, status, answer_json, created_at
                FROM chat_messages
                WHERE snapshot_id = %s
                ORDER BY created_at DESC
                LIMIT %s OFFSET %s
                """,
                (snap["id"], limit, offset),
            ).fetchall()
            total = int(total_r["cnt"]) if total_r else 0
            items = []
            for r in rows:
                d = dict(r)
                d["created_at"] = d["created_at"].isoformat() if d["created_at"] else None
                items.append(d)
            return {
                "commit_sha": snap["commit_sha"],
                "items": items,
                "total": total,
                "limit": limit,
                "offset": offset,
                "has_more": offset + len(items) < total,
            }

    @app.post("/api/repositories/{repo_id}/refresh")
    def refresh_repository(repo_id: str, request: Request) -> JSONResponse:
        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"refresh:{client_ip}", cfg.rate_limit_submit_per_min)
        repo, _snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, require_ready=False)
        try:
            canon = validate_and_canonicalize_github_url(repo["url"])
        except UrlValidationError as err:
            raise ApiError(400, err.code, err.message, err.hint) from err

        meta = app.state.fetch_meta(canon)
        job_info = enqueue_index_job(
            db_url=cfg.database_url,
            canonical_name=canon.canonical_name,
            owner=canon.owner,
            repo_name=canon.repo,
            https_url=canon.https_url,
            default_branch=meta.default_branch,
            commit_sha=meta.head_sha,
        )
        rid = get_request_id(request)
        if not job_info["reused"]:
            kw: dict[str, Any] = {
                "job_id": uuid.UUID(job_info["job_id"]),
                "snapshot_id": uuid.UUID(job_info["snapshot_id"]),
                "repository_id": uuid.UUID(job_info["repository_id"]),
                "canonical_name": canon.canonical_name,
                "clone_url": canon.clone_url,
                "https_url": canon.https_url,
                "db_url": cfg.database_url,
                "clone_fn": app.state.clone_fn,
            }
            if app.state.sync_worker:
                from commit_archaeology.worker import run_index_job

                run_index_job(**kw)
            else:
                launch_job_async(**kw)
        return JSONResponse(
            status_code=200 if job_info["reused"] else 202,
            headers={"X-Request-ID": rid},
            content=job_info,
        )

    @app.delete("/api/repositories/{repo_id}")
    def delete_repository(
        repo_id: str,
        x_admin_token: str | None = Header(default=None),
    ) -> dict[str, Any]:
        if not cfg.admin_token or not x_admin_token or not hmac.compare_digest(x_admin_token, cfg.admin_token):
            raise ApiError(
                403 if x_admin_token else 401,
                "validation_error",
                'Invalid value for field "X-Admin-Token": admin authorization required.',
                "Provide a valid X-Admin-Token header.",
            )
        repo, _snap = resolve_repository_and_snapshot(cfg.database_url, repo_id, require_ready=False)
        with connect_db(cfg.database_url) as conn:
            conn.execute("DELETE FROM repositories WHERE id = %s", (repo["id"],))
            conn.commit()
        return {"deleted": True, "canonical_name": repo["canonical_name"]}

    @app.post("/api/removal-requests")
    def request_removal(req: RemovalRequest, request: Request) -> dict[str, Any]:
        client_ip = request.client.host if request.client else "unknown"
        limiter.check(f"removal:{client_ip}", cfg.rate_limit_submit_per_min)
        rid = uuid.uuid4()
        with connect_db(cfg.database_url) as conn:
            row = conn.execute(
                "SELECT id FROM repositories WHERE lower(canonical_name) = lower(%s)",
                (req.canonical_name.strip(),),
            ).fetchone()
            conn.execute(
                """
                INSERT INTO removal_requests (id, repository_id, canonical_name, requester_contact, reason)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (rid, row["id"] if row else None, req.canonical_name.strip(), req.requester_contact, req.reason),
            )
            conn.commit()
        return {"request_id": str(rid), "status": "pending", "canonical_name": req.canonical_name.strip()}

    return app


app = create_app()
