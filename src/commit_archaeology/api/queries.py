"""PostgreSQL query functions for API endpoints (overview, search, graph, history, impact, signals)."""

from __future__ import annotations

import uuid
from typing import Any

from commit_archaeology.api.errors import ApiError
from commit_archaeology.db import connect_db


def resolve_repository_and_snapshot(
    db_url: str,
    repo_identifier: str,
    sha: str | None = None,
    require_ready: bool = False,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Resolve repository by UUID or `owner/repo` / `github.com/owner/repo` and its target snapshot."""
    repo_identifier = repo_identifier.replace("::", "/")
    with connect_db(db_url) as conn:
        repo: dict[str, Any] | None = None
        try:
            rid = uuid.UUID(repo_identifier)
            repo = conn.execute("SELECT * FROM repositories WHERE id = %s", (rid,)).fetchone()
        except ValueError:
            pass

        if repo is None:
            canon = repo_identifier.strip().lstrip("/")
            if not canon.startswith("github.com/") and not canon.startswith("local/") and not canon.startswith("test/"):
                canon = f"github.com/{canon}"
            repo = conn.execute(
                "SELECT * FROM repositories WHERE lower(canonical_name) = lower(%s)",
                (canon,),
            ).fetchone()
            if repo is None and "/" in repo_identifier:
                owner, _, name = repo_identifier.partition("/")
                repo = conn.execute(
                    "SELECT * FROM repositories WHERE lower(owner) = lower(%s) AND lower(name) = lower(%s)",
                    (owner, name),
                ).fetchone()

        if repo is None:
            raise ApiError(
                404,
                "snapshot_not_found",
                f'Repository or snapshot "{repo_identifier}" was not found.',
                "Submit the repository via POST /api/repositories first.",
            )

        if sha:
            snap = conn.execute(
                "SELECT * FROM repository_snapshots WHERE repository_id = %s AND commit_sha = %s",
                (repo["id"], sha),
            ).fetchone()
            if snap is None:
                raise ApiError(
                    404,
                    "revision_not_indexed",
                    f'Revision "{sha}" has never been indexed for this repository.',
                    "Only indexed snapshots can be compared or queried.",
                )
        else:
            snap = conn.execute(
                """
                SELECT * FROM repository_snapshots
                WHERE repository_id = %s
                ORDER BY
                    CASE WHEN status IN ('ready', 'partial') THEN 0 ELSE 1 END,
                    created_at DESC
                LIMIT 1
                """,
                (repo["id"],),
            ).fetchone()
            if snap is None:
                raise ApiError(
                    404,
                    "snapshot_not_found",
                    f'No snapshots exist for "{repo["canonical_name"]}".',
                    "Submit the repository via POST /api/repositories.",
                )

        if require_ready and snap["status"] not in ("ready", "partial"):
            if snap["status"] == "failed":
                raise ApiError(
                    422,
                    "index_failed",
                    (
                        f'Indexing failed during stage "{snap["error_stage"] or "unknown"}": '
                        f"{snap['error_message'] or 'error'}."
                    ),
                    "Review the failed stage details and retry via POST /api/repositories/{id}/refresh.",
                )
            raise ApiError(
                409,
                "index_not_ready",
                f'Snapshot {snap["commit_sha"]} is currently "{snap["status"]}" and not ready for queries.',
                'Wait until status reaches "ready" or "partial".',
            )

        conn.execute(
            "UPDATE repositories SET last_accessed_at = NOW() WHERE id = %s",
            (repo["id"],),
        )
        conn.commit()
        return dict(repo), dict(snap)


def build_overview_payload(db_url: str, snapshot_id: uuid.UUID) -> dict[str, Any]:
    with connect_db(db_url) as conn:
        lang_rows = conn.execute(
            """
            SELECT COALESCE(language, 'other') AS language,
                   COUNT(*)::int AS files,
                   COALESCE(SUM(line_count), 0)::int AS lines
            FROM files
            WHERE snapshot_id = %s AND parse_status != 'excluded'
            GROUP BY COALESCE(language, 'other')
            ORDER BY lines DESC, files DESC
            """,
            (snapshot_id,),
        ).fetchall()
        total_lines = sum(int(r["lines"]) for r in lang_rows) or 1
        languages = [
            {
                "language": r["language"],
                "files": int(r["files"]),
                "lines": int(r["lines"]),
                "share": round(int(r["lines"]) / total_lines, 4),
            }
            for r in lang_rows
        ]

        central_rows = conn.execute(
            """
            SELECT f.id::text AS node_id,
                   f.path,
                   COALESCE(inc.cnt, 0)::int AS in_degree,
                   COALESCE(outc.cnt, 0)::int AS out_degree
            FROM files f
            LEFT JOIN (
                SELECT target_node_id, COUNT(*) AS cnt
                FROM dependency_edges
                WHERE snapshot_id = %s AND edge_type IN ('imports', 'calls', 'references')
                GROUP BY target_node_id
            ) inc ON inc.target_node_id = f.id::text
            LEFT JOIN (
                SELECT source_node_id, COUNT(*) AS cnt
                FROM dependency_edges
                WHERE snapshot_id = %s AND edge_type IN ('imports', 'calls', 'references')
                GROUP BY source_node_id
            ) outc ON outc.source_node_id = f.id::text
            WHERE f.snapshot_id = %s AND f.parse_status IN ('parsed', 'partial')
            ORDER BY (COALESCE(inc.cnt, 0) + COALESCE(outc.cnt, 0)) DESC, f.path ASC
            LIMIT 10
            """,
            (snapshot_id, snapshot_id, snapshot_id),
        ).fetchall()
        central_modules = [
            {
                **dict(r),
                "definition": "In-degree + out-degree across static import/call edges in this snapshot",
            }
            for r in central_rows
        ]

        recent_rows = conn.execute(
            """
            SELECT cf.path,
                   MAX(c.authored_at) AS last_authored_at,
                   COUNT(DISTINCT cf.commit_sha)::int AS commits_in_window
            FROM commit_files cf
            JOIN commits c ON c.id = cf.commit_id
            WHERE cf.snapshot_id = %s
            GROUP BY cf.path
            ORDER BY last_authored_at DESC, commits_in_window DESC
            LIMIT 10
            """,
            (snapshot_id,),
        ).fetchall()

        return {
            "languages": languages,
            "central_modules": central_modules,
            "recently_changed": [
                {
                    "path": r["path"],
                    "last_authored_at": r["last_authored_at"].isoformat() if r["last_authored_at"] else None,
                    "commits_in_window": int(r["commits_in_window"]),
                }
                for r in recent_rows
            ],
        }


def query_search(
    db_url: str,
    snapshot_id: uuid.UUID,
    commit_sha: str,
    q: str,
    doc_type: str = "all",
    limit: int = 25,
    offset: int = 0,
) -> dict[str, Any]:
    term = q.strip()
    if not term:
        return {"commit_sha": commit_sha, "query": term, "files": [], "symbols": [], "commits": []}

    like_pat = f"%{term}%"
    with connect_db(db_url) as conn:
        files_out: list[dict[str, Any]] = []
        symbols_out: list[dict[str, Any]] = []
        commits_out: list[dict[str, Any]] = []

        if doc_type in ("all", "file"):
            rows = conn.execute(
                """
                SELECT f.id::text AS id, f.path, f.language, f.line_count, f.parse_status
                FROM files f
                LEFT JOIN search_documents sd
                  ON sd.snapshot_id = f.snapshot_id AND sd.doc_type = 'file' AND sd.ref_id = f.id::text
                WHERE f.snapshot_id = %s
                  AND (
                      f.path ILIKE %s
                      OR sd.tsv @@ plainto_tsquery('english', %s)
                  )
                ORDER BY
                    CASE WHEN f.path ILIKE %s THEN 0 ELSE 1 END,
                    f.path ASC
                LIMIT %s OFFSET %s
                """,
                (snapshot_id, like_pat, term, like_pat, limit, offset),
            ).fetchall()
            files_out = [{**dict(r), "commit_sha": commit_sha} for r in rows]

        if doc_type in ("all", "symbol"):
            rows = conn.execute(
                """
                SELECT id::text AS id, file_id::text AS file_id, path, qualified_name, name, kind,
                       line_start, line_end, signature, docstring, is_exported, is_test, parser_version
                FROM symbols
                WHERE snapshot_id = %s
                  AND (
                      name ILIKE %s
                      OR qualified_name ILIKE %s
                      OR path ILIKE %s
                      OR COALESCE(docstring, '') ILIKE %s
                  )
                ORDER BY
                    CASE WHEN lower(name) = lower(%s) THEN 0
                         WHEN name ILIKE %s THEN 1
                         ELSE 2 END,
                    path ASC, line_start ASC
                LIMIT %s OFFSET %s
                """,
                (snapshot_id, like_pat, like_pat, like_pat, like_pat, term, f"{term}%", limit, offset),
            ).fetchall()
            symbols_out = [{**dict(r), "commit_sha": commit_sha} for r in rows]

        if doc_type in ("all", "commit"):
            rows = conn.execute(
                """
                SELECT sha, author_name, authored_at, message, files_changed_count, insertions, deletions
                FROM commits
                WHERE snapshot_id = %s
                  AND (sha ILIKE %s OR message ILIKE %s OR author_name ILIKE %s)
                ORDER BY authored_at DESC
                LIMIT %s OFFSET %s
                """,
                (snapshot_id, f"{term}%", like_pat, like_pat, limit, offset),
            ).fetchall()
            commits_out = [
                {
                    **dict(r),
                    "authored_at": r["authored_at"].isoformat() if r["authored_at"] else None,
                    "commit_sha": commit_sha,
                }
                for r in rows
            ]

        return {
            "commit_sha": commit_sha,
            "query": term,
            "files": files_out,
            "symbols": symbols_out,
            "commits": commits_out,
        }


def query_graph_neighbourhood(
    db_url: str,
    snapshot_id: uuid.UUID,
    commit_sha: str,
    *,
    center_id: str | None = None,
    center_path: str | None = None,
    depth: int = 1,
    edge_class: str | None = None,
    node_type: str | None = None,
    directory: str | None = None,
    max_edges: int = 120,
) -> dict[str, Any]:
    depth = max(1, min(3, depth))
    with connect_db(db_url) as conn:
        # Resolve center node ID
        resolved_center: str | None = center_id
        if not resolved_center and center_path:
            frow = conn.execute(
                "SELECT id::text AS id FROM files WHERE snapshot_id = %s AND path = %s",
                (snapshot_id, center_path),
            ).fetchone()
            if frow:
                resolved_center = str(frow["id"])

        if not resolved_center:
            # Pick most connected parsed file as default focus
            top_row = conn.execute(
                """
                SELECT f.id::text AS id
                FROM files f
                LEFT JOIN dependency_edges e
                  ON e.snapshot_id = f.snapshot_id
                 AND (e.source_node_id = f.id::text OR e.target_node_id = f.id::text)
                WHERE f.snapshot_id = %s AND f.parse_status IN ('parsed', 'partial')
                GROUP BY f.id, f.path
                ORDER BY COUNT(e.id) DESC, f.path ASC
                LIMIT 1
                """,
                (snapshot_id,),
            ).fetchone()
            if top_row:
                resolved_center = str(top_row["id"])

        if not resolved_center:
            return {
                "snapshot_id": str(snapshot_id),
                "commit_sha": commit_sha,
                "center_node_id": "",
                "depth": depth,
                "truncated_count": 0,
                "nodes": [],
                "edges": [],
            }

        all_edges = conn.execute(
            """
            SELECT id::text AS id, source_node_type, source_node_id, source_label,
                   target_node_type, target_node_id, target_label, edge_type,
                   evidence_type, source_path, source_line_start, source_line_end,
                   resolution_status, confidence, unresolved_reason, parser_version
            FROM dependency_edges
            WHERE snapshot_id = %s
            ORDER BY source_path ASC, source_line_start ASC, id ASC
            """,
            (snapshot_id,),
        ).fetchall()

        # BFS up to bounded depth (excluding overly noisy 'contains' unless directly centered on dir)
        frontier: set[str] = {resolved_center}
        visited_nodes: set[str] = {resolved_center}
        collected_edges: list[dict[str, Any]] = []
        seen_edge_ids: set[str] = set()

        for _ in range(depth):
            next_frontier: set[str] = set()
            for e in all_edges:
                if e["edge_type"] == "contains" and not resolved_center.startswith("dir:"):
                    continue
                if edge_class and e["resolution_status"] != edge_class:
                    continue
                if directory and not str(e["source_path"]).startswith(directory):
                    continue
                if node_type and e["source_node_type"] != node_type and e["target_node_type"] != node_type:
                    continue

                sid = str(e["source_node_id"])
                tid = str(e["target_node_id"])
                if sid in frontier or tid in frontier:
                    eid = str(e["id"])
                    if eid not in seen_edge_ids:
                        seen_edge_ids.add(eid)
                        collected_edges.append(dict(e))
                    if sid in frontier and tid not in visited_nodes:
                        visited_nodes.add(tid)
                        next_frontier.add(tid)
                    if tid in frontier and sid not in visited_nodes:
                        visited_nodes.add(sid)
                        next_frontier.add(sid)
            frontier = next_frontier
            if not frontier:
                break

        truncated_count = max(0, len(collected_edges) - max_edges)
        visible_edges = collected_edges[:max_edges]

        node_map: dict[str, dict[str, Any]] = {}
        for e in visible_edges:
            sid = str(e["source_node_id"])
            tid = str(e["target_node_id"])
            if sid not in node_map:
                node_map[sid] = {
                    "id": sid,
                    "node_type": e["source_node_type"],
                    "label": e["source_label"],
                    "path": e["source_path"],
                    "is_center": sid == resolved_center,
                }
            if tid not in node_map:
                node_map[tid] = {
                    "id": tid,
                    "node_type": e["target_node_type"],
                    "label": e["target_label"],
                    "path": e["target_label"] if e["target_node_type"] == "file" else e["source_path"],
                    "is_center": tid == resolved_center,
                }

        if resolved_center not in node_map:
            frow = conn.execute(
                "SELECT id::text AS id, path FROM files WHERE snapshot_id = %s AND id::text = %s",
                (snapshot_id, resolved_center),
            ).fetchone()
            if frow:
                node_map[resolved_center] = {
                    "id": resolved_center,
                    "node_type": "file",
                    "label": frow["path"],
                    "path": frow["path"],
                    "is_center": True,
                }
            else:
                srow = conn.execute(
                    "SELECT id::text AS id, qualified_name, kind, path "
                    "FROM symbols WHERE snapshot_id = %s AND id::text = %s",
                    (snapshot_id, resolved_center),
                ).fetchone()
                if srow:
                    node_map[resolved_center] = {
                        "id": resolved_center,
                        "node_type": srow["kind"],
                        "label": srow["qualified_name"],
                        "path": srow["path"],
                        "is_center": True,
                    }

        return {
            "snapshot_id": str(snapshot_id),
            "commit_sha": commit_sha,
            "center_node_id": resolved_center,
            "depth": depth,
            "truncated_count": truncated_count,
            "nodes": list(node_map.values()),
            "edges": visible_edges,
        }


def query_architecture_graph(
    db_url: str,
    snapshot_id: uuid.UUID,
    commit_sha: str,
    *,
    repo_url: str,
    owner: str,
    repo_name: str,
) -> dict[str, Any]:
    with connect_db(db_url) as conn:
        files = conn.execute(
            """
            SELECT id::text AS id, path, language, line_count, is_test, parse_status
            FROM files
            WHERE snapshot_id = %s AND parse_status IN ('parsed', 'partial')
            ORDER BY path ASC
            """,
            (snapshot_id,),
        ).fetchall()

        raw_edges = conn.execute(
            """
            SELECT id::text AS id, source_node_type, source_node_id, source_label,
                   target_node_type, target_node_id, target_label, edge_type,
                   evidence_type, source_path, source_line_start, source_line_end,
                   resolution_status, confidence, unresolved_reason, parser_version
            FROM dependency_edges
            WHERE snapshot_id = %s AND edge_type <> 'contains'
            ORDER BY source_path ASC, source_line_start ASC, id ASC
            """,
            (snapshot_id,),
        ).fetchall()

        symbol_to_file = {
            str(r["id"]): str(r["file_id"])
            for r in conn.execute(
                "SELECT id::text AS id, file_id::text AS file_id FROM symbols WHERE snapshot_id = %s",
                (snapshot_id,),
            ).fetchall()
        }

    file_by_id: dict[str, dict[str, Any]] = {}
    file_by_path: dict[str, dict[str, Any]] = {}
    for f in files:
        fpath = str(f["path"])
        parts = fpath.split("/")
        group = parts[0] if len(parts) > 1 else "root"
        base_name = parts[-1]
        comp_name = base_name.rsplit(".", 1)[0] if "." in base_name else base_name
        comp: dict[str, Any] = {
            "id": str(f["id"]),
            "name": comp_name,
            "file_name": base_name,
            "path": fpath,
            "group": group,
            "node_type": "test" if f["is_test"] else "file",
            "language": f["language"] or "unknown",
            "line_count": int(f["line_count"] or 0),
            "github_url": f"{repo_url.rstrip('/')}/blob/{commit_sha}/{fpath}",
        }
        file_by_id[comp["id"]] = comp
        file_by_path[fpath] = comp

    connections: list[dict[str, Any]] = []
    seen_pairs: set[tuple[str, str, str]] = set()
    degree: dict[str, int] = {}

    unresolved: dict[str, int] = {}
    incoming_counts: dict[str, int] = {}
    outgoing_counts: dict[str, int] = {}
    for e in raw_edges:
        if e["resolution_status"] == "unresolved":
            path = str(e["source_path"])
            unresolved[path] = unresolved.get(path, 0) + 1
            continue
        sid = str(e["source_node_id"])
        tid = str(e["target_node_id"])
        src_comp = (
            file_by_path.get(str(e["source_path"]))
            or file_by_id.get(sid)
            or file_by_id.get(symbol_to_file.get(sid, ""))
        )
        tgt_comp = (
            file_by_id.get(tid)
            or file_by_id.get(symbol_to_file.get(tid, ""))
            or file_by_path.get(str(e["target_label"]))
        )
        if not src_comp or not tgt_comp or src_comp["id"] == tgt_comp["id"]:
            continue
        pair = (src_comp["id"], tgt_comp["id"], str(e["edge_type"]))
        if pair in seen_pairs:
            continue
        seen_pairs.add(pair)
        outgoing_counts[src_comp["id"]] = outgoing_counts.get(src_comp["id"], 0) + 1
        incoming_counts[tgt_comp["id"]] = incoming_counts.get(tgt_comp["id"], 0) + 1
        degree[src_comp["id"]] = degree.get(src_comp["id"], 0) + 1
        degree[tgt_comp["id"]] = degree.get(tgt_comp["id"], 0) + 1
        connections.append(
            {
                "id": str(e["id"]),
                "source_id": src_comp["id"],
                "target_id": tgt_comp["id"],
                "source_label": src_comp["name"],
                "target_label": tgt_comp["name"],
                "edge_type": e["edge_type"],
                "evidence_type": e["evidence_type"],
                "source_path": e["source_path"],
                "source_line_start": int(e["source_line_start"] or 1),
                "resolution_status": e["resolution_status"],
                "confidence": float(e["confidence"] or 0.0),
            }
        )

    def entry_reason(path: str) -> str | None:
        name = path.rsplit("/", 1)[-1].lower()
        if name in {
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
        }:
            return "Conventional entry filename"
        return None

    for comp in file_by_id.values():
        cid = comp["id"]
        comp["in_degree"] = incoming_counts.get(cid, 0)
        comp["out_degree"] = outgoing_counts.get(cid, 0)
        comp["unresolved_count"] = unresolved.get(comp["path"], 0)
        comp["entry_reason"] = entry_reason(comp["path"])
        comp["connectivity_status"] = (
            "connected"
            if degree.get(cid, 0)
            else "entry_point"
            if comp["entry_reason"]
            else "unresolved_only"
            if comp["unresolved_count"]
            else "isolated"
        )
        comp["isolation_reason"] = (
            None if degree.get(cid, 0) else "No supported static relationship was found in this snapshot."
        )

    groups_map: dict[str, dict[str, Any]] = {}
    for comp in file_by_id.values():
        gname = comp["group"]
        if gname not in groups_map:
            groups_map[gname] = {"name": gname, "component_ids": [], "edge_count": 0}
        groups_map[gname]["component_ids"].append(comp["id"])
    for conn_item in connections:
        sc = file_by_id.get(conn_item["source_id"])
        if sc and sc["group"] in groups_map:
            groups_map[sc["group"]]["edge_count"] += 1

    ranked = sorted(
        file_by_id.values(),
        key=lambda c: (-degree.get(c["id"], 0), c["path"]),
    )
    entry_points = [
        {"file": c["file_name"], "path": c["path"], "role": c["entry_reason"]} for c in ranked if c["entry_reason"]
    ][:10]
    langs = sorted({c["language"] for c in file_by_id.values() if c["language"] != "unknown"})
    lang_str = ", ".join(langs[:3]) if langs else "source"
    entry_names = ", ".join(ep["file"] for ep in entry_points[:3]) or "core modules"
    summary_text = (
        f"{owner}/{repo_name} is a {lang_str} codebase organized into "
        f"{len(groups_map)} module groups and {len(file_by_id)} parsed components. "
        f"Possible entry points include {entry_names}. The map contains "
        f"{len(connections)} statically extracted relationships."
    )

    return {
        "snapshot_id": str(snapshot_id),
        "commit_sha": commit_sha,
        "repository_url": repo_url,
        "components": list(file_by_id.values()),
        "connections": connections,
        "groups": list(groups_map.values()),
        "summary": {
            "text": summary_text,
            "entry_points": entry_points,
            "components_count": len(file_by_id),
            "connections_count": len(connections),
        },
    }


def compute_impact_analysis(
    db_url: str,
    snapshot_id: uuid.UUID,
    commit_sha: str,
    target_type: str,
    target: str,
    depth: int = 2,
) -> dict[str, Any]:
    """Deterministic change impact analysis (FR-10) without a fabricated breakage percentage."""
    depth = max(1, min(3, depth))
    with connect_db(db_url) as conn:
        target_ids: set[str] = set()
        target_paths: set[str] = set()

        if target_type == "file":
            frow = conn.execute(
                "SELECT id::text AS id, path FROM files WHERE snapshot_id = %s AND (path = %s OR id::text = %s)",
                (snapshot_id, target, target),
            ).fetchone()
            if frow:
                target_ids.add(str(frow["id"]))
                target_paths.add(str(frow["path"]))
                sym_rows = conn.execute(
                    "SELECT id::text AS id FROM symbols WHERE snapshot_id = %s AND file_id::text = %s",
                    (snapshot_id, frow["id"]),
                ).fetchall()
                target_ids.update(str(sr["id"]) for sr in sym_rows)
        elif target_type == "symbol":
            srows = conn.execute(
                "SELECT id::text AS id, path FROM symbols "
                "WHERE snapshot_id = %s AND (qualified_name = %s OR name = %s OR id::text = %s)",
                (snapshot_id, target, target, target),
            ).fetchall()
            for sr in srows:
                target_ids.add(str(sr["id"]))
                target_paths.add(str(sr["path"]))
        elif target_type == "diff":
            # Parse unified diff +++ b/path or --- a/path lines
            for ln in target.splitlines():
                if ln.startswith("+++ b/") or ln.startswith("--- a/"):
                    p = ln[6:].strip()
                    frow = conn.execute(
                        "SELECT id::text AS id, path FROM files WHERE snapshot_id = %s AND path = %s",
                        (snapshot_id, p),
                    ).fetchone()
                    if frow:
                        target_ids.add(str(frow["id"]))
                        target_paths.add(str(frow["path"]))

        if not target_ids and not target_paths:
            raise ApiError(
                404,
                "snapshot_not_found",
                f'Target "{target}" was not found in snapshot {commit_sha[:8]}.',
                "Choose a valid file path or symbol qualified name from the repository.",
            )

        all_edges = conn.execute(
            """
            SELECT id::text AS id, source_node_type, source_node_id, source_label,
                   target_node_type, target_node_id, target_label, edge_type,
                   evidence_type, source_path, source_line_start, source_line_end,
                   resolution_status, confidence, unresolved_reason, parser_version
            FROM dependency_edges
            WHERE snapshot_id = %s
            """,
            (snapshot_id,),
        ).fetchall()

        direct_dependants: list[dict[str, Any]] = []
        transitive_dependants: list[dict[str, Any]] = []
        test_candidates: list[dict[str, Any]] = []
        unresolved_edges: list[dict[str, Any]] = []

        # Reverse traversal: who imports/calls/references target_ids?
        frontier = set(target_ids)
        seen_dep_ids: set[str] = set(target_ids)

        for hop in range(1, depth + 1):
            next_frontier: set[str] = set()
            for e in all_edges:
                if e["resolution_status"] == "unresolved":
                    if str(e["source_node_id"]) in target_ids or str(e["source_path"]) in target_paths:
                        unresolved_edges.append(dict(e))
                    continue

                if e["edge_type"] in ("tested_by", "possible_test_for") and (str(e["source_node_id"]) in target_ids):
                    test_candidates.append(
                        {
                            "test_path": e["target_label"],
                            "confidence": e["confidence"],
                            "resolution_status": e["resolution_status"],
                            "evidence_type": e["evidence_type"],
                            "source_path": e["source_path"],
                            "source_line_start": e["source_line_start"],
                        }
                    )
                    continue

                if e["edge_type"] in ("imports", "calls", "references") and str(e["target_node_id"]) in frontier:
                    sid = str(e["source_node_id"])
                    if sid not in seen_dep_ids:
                        seen_dep_ids.add(sid)
                        next_frontier.add(sid)
                        item = {
                            "node_id": sid,
                            "node_type": e["source_node_type"],
                            "label": e["source_label"],
                            "path": e["source_path"],
                            "line_start": e["source_line_start"],
                            "edge_type": e["edge_type"],
                            "evidence_type": e["evidence_type"],
                            "resolution_status": e["resolution_status"],
                            "hop": hop,
                        }
                        if hop == 1:
                            direct_dependants.append(item)
                        else:
                            transitive_dependants.append(item)
            frontier = next_frontier
            if not frontier:
                break

        # Recent commits touching target_paths
        recent_commits: list[dict[str, Any]] = []
        if target_paths:
            crows = conn.execute(
                """
                SELECT DISTINCT c.sha, c.author_name, c.authored_at, c.message, cf.path, cf.change_type
                FROM commit_files cf
                JOIN commits c ON c.id = cf.commit_id
                WHERE cf.snapshot_id = %s AND cf.path = ANY(%s)
                ORDER BY c.authored_at DESC
                LIMIT 12
                """,
                (snapshot_id, list(target_paths)),
            ).fetchall()
            recent_commits = [
                {
                    **dict(r),
                    "authored_at": r["authored_at"].isoformat() if r["authored_at"] else None,
                }
                for r in crows
            ]

        checks = [f"Inspect {len(direct_dependants)} direct dependant(s) for signature or import compatibility."]
        if test_candidates:
            checks.append(
                f"Run or review {len(test_candidates)} linked test candidate(s) (heuristic static association)."
            )
        else:
            checks.append("No static test candidates were linked; verify test coverage manually.")
        if unresolved_edges:
            checks.append(
                f"Manually inspect {len(unresolved_edges)} unresolved dynamic edge(s) "
                "that static analysis cannot follow."
            )

        return {
            "commit_sha": commit_sha,
            "target_type": target_type,
            "target": target,
            "depth": depth,
            "direct_dependants": direct_dependants,
            "transitive_dependants": transitive_dependants,
            "test_candidates": test_candidates,
            "recent_commits": recent_commits,
            "unresolved_edges": unresolved_edges,
            "suggested_manual_checks": checks,
        }


def compute_signals(db_url: str, snapshot_id: uuid.UUID, commit_sha: str) -> dict[str, Any]:
    """Evolution & health investigation signals (FR-11 / FR-12) with explicit definitions & caveats."""
    with connect_db(db_url) as conn:
        total_commits = conn.execute(
            "SELECT COUNT(*)::int AS cnt FROM commits WHERE snapshot_id = %s",
            (snapshot_id,),
        ).fetchone()
        window_n = int(total_commits["cnt"]) if total_commits else 0

        churn_rows = conn.execute(
            """
            SELECT cf.path,
                   COUNT(DISTINCT cf.commit_sha)::int AS touch_count,
                   COALESCE(SUM(cf.insertions + cf.deletions), 0)::int AS lines_changed
            FROM commit_files cf
            WHERE cf.snapshot_id = %s
            GROUP BY cf.path
            ORDER BY touch_count DESC, lines_changed DESC
            LIMIT 15
            """,
            (snapshot_id,),
        ).fetchall()

        centrality_rows = conn.execute(
            """
            SELECT f.path,
                   COUNT(e.id)::int AS degree
            FROM files f
            JOIN dependency_edges e
              ON e.snapshot_id = f.snapshot_id
             AND e.edge_type IN ('imports', 'calls', 'references')
             AND (e.source_node_id = f.id::text OR e.target_node_id = f.id::text)
            WHERE f.snapshot_id = %s AND f.parse_status IN ('parsed', 'partial')
            GROUP BY f.path
            ORDER BY degree DESC, f.path ASC
            LIMIT 15
            """,
            (snapshot_id,),
        ).fetchall()

        untested_rows = conn.execute(
            """
            SELECT f.path, f.line_count
            FROM files f
            WHERE f.snapshot_id = %s
              AND f.is_test = FALSE
              AND f.parse_status IN ('parsed', 'partial')
              AND NOT EXISTS (
                  SELECT 1 FROM dependency_edges e
                  WHERE e.snapshot_id = f.snapshot_id
                    AND e.source_node_id = f.id::text
                    AND e.edge_type IN ('tested_by', 'possible_test_for')
              )
            ORDER BY f.line_count DESC, f.path ASC
            LIMIT 15
            """,
            (snapshot_id,),
        ).fetchall()

        revert_rows = conn.execute(
            """
            SELECT cf.path, COUNT(DISTINCT c.sha)::int AS revert_commits
            FROM commits c
            JOIN commit_files cf ON cf.commit_id = c.id
            WHERE c.snapshot_id = %s
              AND (lower(c.message) LIKE 'revert%%' OR lower(c.message) LIKE '%%revert %%')
            GROUP BY cf.path
            ORDER BY revert_commits DESC
            LIMIT 15
            """,
            (snapshot_id,),
        ).fetchall()

        conc_rows = conn.execute(
            """
            WITH path_authors AS (
                SELECT cf.path, c.author_name, COUNT(*)::int AS commits_by_author
                FROM commit_files cf
                JOIN commits c ON c.id = cf.commit_id
                WHERE cf.snapshot_id = %s
                GROUP BY cf.path, c.author_name
            ),
            path_totals AS (
                SELECT path, SUM(commits_by_author)::int AS total_commits
                FROM path_authors
                GROUP BY path
                HAVING SUM(commits_by_author) >= 2
            )
            SELECT DISTINCT ON (pa.path)
                   pa.path,
                   pa.author_name AS top_author,
                   pa.commits_by_author,
                   pt.total_commits,
                   ROUND(pa.commits_by_author::numeric / pt.total_commits, 3)::float AS share
            FROM path_authors pa
            JOIN path_totals pt ON pt.path = pa.path
            ORDER BY pa.path, pa.commits_by_author DESC
            """,
            (snapshot_id,),
        ).fetchall()
        conc_sorted = sorted(
            [dict(r) for r in conc_rows],
            key=lambda x: (-float(x["share"]), -int(x["total_commits"])),
        )[:15]

        return {
            "commit_sha": commit_sha,
            "window_commits": window_n,
            "signals": {
                "high_churn": {
                    "definition": "Distinct commits and total lines added/deleted per file path.",
                    "window": f"Up to last {window_n} indexed commits.",
                    "limitations": (
                        "Frequent edits can reflect active feature work or normal config updates, not poor quality."
                    ),
                    "rows": [dict(r) for r in churn_rows],
                },
                "high_centrality": {
                    "definition": "Count of direct static import, call, and reference edges connected to a file.",
                    "window": f"Snapshot {commit_sha[:8]}.",
                    "limitations": "Excludes dynamic runtime dependencies and external package edges.",
                    "rows": [dict(r) for r in centrality_rows],
                },
                "untested_files": {
                    "definition": "Non-test parsed files with no heuristic tested_by or possible_test_for edge.",
                    "window": f"Snapshot {commit_sha[:8]}.",
                    "limitations": (
                        "Integration or end-to-end tests that do not import a module directly will not appear here."
                    ),
                    "rows": [dict(r) for r in untested_rows],
                },
                "frequent_reverts": {
                    "definition": "Files touched by commits whose message indicates a revert.",
                    "window": f"Up to last {window_n} indexed commits.",
                    "limitations": (
                        "Heuristic match on commit messages; manual reverts without 'revert' in the message are missed."
                    ),
                    "rows": [dict(r) for r in revert_rows],
                },
                "concentrated_activity": {
                    "definition": (
                        "Share of commits to a file authored by its single most frequent committer "
                        "(paths with >= 2 commits)."
                    ),
                    "window": f"Up to last {window_n} indexed commits.",
                    "limitations": "Git author identity reflects commit metadata, not code review or domain ownership.",
                    "rows": conc_sorted,
                },
            },
        }


def query_pull_requests(
    db_url: str,
    repo_id: uuid.UUID,
    *,
    state: str | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    """Return ingested pull requests for a repository ordered by creation time descending."""
    with connect_db(db_url) as conn:
        if state in ("open", "closed"):
            rows = conn.execute(
                """
                SELECT id, repo_id, number, title, body, state, merged, merged_at, closed_at,
                       closed_reason, author_login, author_association, created_at
                FROM pull_request
                WHERE repo_id = %s AND state = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (repo_id, state, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, repo_id, number, title, body, state, merged, merged_at, closed_at,
                       closed_reason, author_login, author_association, created_at
                FROM pull_request
                WHERE repo_id = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (repo_id, limit),
            ).fetchall()
        return [dict(r) for r in rows]


def query_issues(
    db_url: str,
    repo_id: uuid.UUID,
    *,
    state: str | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    """Return ingested issues for a repository ordered by creation time descending."""
    with connect_db(db_url) as conn:
        if state:
            rows = conn.execute(
                """
                SELECT id, repo_id, number, title, body, state, author_login, created_at, closed_at
                FROM issue
                WHERE repo_id = %s AND state = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (repo_id, state, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, repo_id, number, title, body, state, author_login, created_at, closed_at
                FROM issue
                WHERE repo_id = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (repo_id, limit),
            ).fetchall()
        return [dict(r) for r in rows]


def query_releases(
    db_url: str,
    repo_id: uuid.UUID,
    *,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Return ingested releases for a repository ordered by published_at descending."""
    with connect_db(db_url) as conn:
        rows = conn.execute(
            """
            SELECT id, repo_id, tag, published_at
            FROM release
            WHERE repo_id = %s
            ORDER BY published_at DESC NULLS LAST, id DESC
            LIMIT %s
            """,
            (repo_id, limit),
        ).fetchall()
        return [dict(r) for r in rows]


def query_ingest_state(db_url: str, repo_id: uuid.UUID) -> dict[str, Any] | None:
    """Return the ingest_state cursor row for a repository, or None."""
    with connect_db(db_url) as conn:
        row = conn.execute(
            """
            SELECT repo_id, pr_cursor, issue_cursor, release_cursor, updated_at
            FROM ingest_state
            WHERE repo_id = %s
            """,
            (repo_id,),
        ).fetchone()
        return dict(row) if row is not None else None
