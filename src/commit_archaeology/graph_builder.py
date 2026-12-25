"""Deterministic symbol IDs, import/call resolution, and provenance edge builder."""

from __future__ import annotations

import json
import posixpath
import uuid
from dataclasses import dataclass
from typing import Any

from commit_archaeology.parsers.models import ParseResult

NAMESPACE_CA = uuid.UUID("6e30f185-6967-346e-7bf6-db97ba978748")


def det_uuid(*parts: object) -> uuid.UUID:
    key = "::".join(str(p) for p in parts)
    return uuid.uuid5(NAMESPACE_CA, key)


@dataclass(frozen=True)
class FileRecordInput:
    file_id: uuid.UUID
    path: str
    language: str | None
    size_bytes: int
    line_count: int
    is_test: bool
    is_binary: bool
    excluded_reason: str | None
    parse_status: str
    parse_error: str | None
    parse_error_line: int | None
    parser_version: str
    blob_sha: str | None
    content_text: str | None


@dataclass(frozen=True)
class SymbolRecordInput:
    symbol_id: uuid.UUID
    file_id: uuid.UUID
    stable_symbol_key: str
    path: str
    qualified_name: str
    name: str
    kind: str
    line_start: int
    line_end: int
    col_start: int
    col_end: int
    signature: str | None
    docstring: str | None
    is_exported: bool
    is_test: bool
    parser_version: str


@dataclass(frozen=True)
class SymbolRefInput:
    ref_id: uuid.UUID
    source_file_id: uuid.UUID
    source_symbol_id: uuid.UUID | None
    target_name: str
    target_symbol_id: uuid.UUID | None
    line_start: int
    line_end: int
    col_start: int
    col_end: int
    ref_kind: str
    resolution_status: str
    reason: str | None
    parser_version: str


@dataclass(frozen=True)
class EdgeInput:
    edge_id: uuid.UUID
    source_node_type: str
    source_node_id: str
    source_label: str
    target_node_type: str
    target_node_id: str
    target_label: str
    edge_type: str
    evidence_type: str
    source_path: str
    source_line_start: int
    source_line_end: int
    resolution_status: str
    confidence: float
    unresolved_reason: str | None
    parser_version: str


def parse_tsconfig_paths(tsconfig_text: str | None) -> dict[str, list[str]]:
    if not tsconfig_text:
        return {}
    try:
        # Strip // line comments simply if present
        cleaned_lines = [
            ln for ln in tsconfig_text.splitlines() if not ln.lstrip().startswith("//")
        ]
        data = json.loads("\n".join(cleaned_lines))
        paths = data.get("compilerOptions", {}).get("paths", {})
        if isinstance(paths, dict):
            return {str(k): [str(x) for x in v] for k, v in paths.items() if isinstance(v, list)}
    except Exception:
        return {}
    return {}


def _resolve_python_import(
    source_path: str,
    module_spec: str,
    is_relative: bool,
    relative_level: int,
    known_paths: set[str],
) -> str | None:
    if is_relative:
        cur_dir = posixpath.dirname(source_path)
        for _ in range(max(0, relative_level - 1)):
            cur_dir = posixpath.dirname(cur_dir)
        mod_rel = module_spec.replace(".", "/") if module_spec else ""
        base = posixpath.normpath(posixpath.join(cur_dir, mod_rel)) if mod_rel else cur_dir
        candidates = [f"{base}.py", posixpath.join(base, "__init__.py")]
        for cand in candidates:
            if cand in known_paths:
                return cand
        return None

    mod_path = module_spec.replace(".", "/")
    candidates = [
        f"{mod_path}.py",
        posixpath.join(mod_path, "__init__.py"),
        f"src/{mod_path}.py",
        f"src/{mod_path}/__init__.py",
    ]
    for cand in candidates:
        if cand in known_paths:
            return cand
    return None


def _resolve_ts_import(
    source_path: str,
    module_spec: str,
    known_paths: set[str],
    tsconfig_paths: dict[str, list[str]],
) -> str | None:
    bases: list[str] = []
    if module_spec.startswith("."):
        cur_dir = posixpath.dirname(source_path)
        bases.append(posixpath.normpath(posixpath.join(cur_dir, module_spec)))
    else:
        for pattern, targets in tsconfig_paths.items():
            if pattern.endswith("/*") and module_spec.startswith(pattern[:-1]):
                rest = module_spec[len(pattern) - 1 :]
                for tgt in targets:
                    if tgt.endswith("/*"):
                        bases.append(posixpath.normpath(tgt[:-1] + rest))
            elif pattern == module_spec and targets:
                bases.append(posixpath.normpath(targets[0]))

    exts = ("", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")
    for base in bases:
        for ext in exts:
            cand = f"{base}{ext}"
            if cand in known_paths:
                return cand
        for idx_ext in (".ts", ".tsx", ".js", ".jsx"):
            cand = posixpath.join(base, f"index{idx_ext}")
            if cand in known_paths:
                return cand
    return None


def build_graph_artifacts(
    canonical_name: str,
    snapshot_id: uuid.UUID,
    file_records: list[FileRecordInput],
    parse_results: dict[str, ParseResult],
    parser_version: str,
    tsconfig_text: str | None = None,
) -> tuple[list[SymbolRecordInput], list[SymbolRefInput], list[EdgeInput]]:
    """Build deterministic symbols, references, and provenance-annotated edges."""
    file_by_path: dict[str, FileRecordInput] = {f.path: f for f in file_records}
    known_paths = set(file_by_path.keys())
    tsconfig_paths = parse_tsconfig_paths(tsconfig_text)

    symbols_out: list[SymbolRecordInput] = []
    refs_out: list[SymbolRefInput] = []
    edges_out: list[EdgeInput] = []
    seen_sym_ids: set[uuid.UUID] = set()
    seen_ref_ids: set[uuid.UUID] = set()
    seen_edge_ids: set[uuid.UUID] = set()

    def add_symbol(srec: SymbolRecordInput) -> None:
        if srec.symbol_id not in seen_sym_ids:
            seen_sym_ids.add(srec.symbol_id)
            symbols_out.append(srec)

    def add_ref(ref: SymbolRefInput) -> None:
        if ref.ref_id not in seen_ref_ids:
            seen_ref_ids.add(ref.ref_id)
            refs_out.append(ref)

    def add_edge(edge: EdgeInput) -> None:
        if edge.edge_id not in seen_edge_ids:
            seen_edge_ids.add(edge.edge_id)
            edges_out.append(edge)

    # Indexes for symbol lookup
    symbols_by_file_and_name: dict[tuple[str, str], SymbolRecordInput] = {}
    symbols_by_file_and_qname: dict[tuple[str, str], SymbolRecordInput] = {}
    dir_seen: set[str] = set()

    # 1. Directory contains file + File defines symbol
    for f in sorted(file_records, key=lambda x: x.path):
        parent_dir = posixpath.dirname(f.path) or "."
        if parent_dir not in dir_seen:
            dir_seen.add(parent_dir)
        dir_id = f"dir:{parent_dir}"
        add_edge(
            EdgeInput(
                edge_id=det_uuid(snapshot_id, "edge", "contains", dir_id, f.file_id),
                source_node_type="directory",
                source_node_id=dir_id,
                source_label=parent_dir,
                target_node_type="file",
                target_node_id=str(f.file_id),
                target_label=f.path,
                edge_type="contains",
                evidence_type="git_tree",
                source_path=f.path,
                source_line_start=1,
                source_line_end=1,
                resolution_status="direct_static",
                confidence=1.0,
                unresolved_reason=None,
                parser_version=parser_version,
            )
        )

        pr = parse_results.get(f.path)
        if not pr:
            continue

        for sym in pr.symbols:
            skey = f"{canonical_name}::{f.path}::{sym.qualified_name}::{sym.kind}"
            sym_id = det_uuid(snapshot_id, "sym", skey, sym.line_start)
            srec = SymbolRecordInput(
                symbol_id=sym_id,
                file_id=f.file_id,
                stable_symbol_key=skey,
                path=f.path,
                qualified_name=sym.qualified_name,
                name=sym.name,
                kind=sym.kind,
                line_start=sym.line_start,
                line_end=sym.line_end,
                col_start=sym.col_start,
                col_end=sym.col_end,
                signature=sym.signature,
                docstring=sym.docstring,
                is_exported=sym.is_exported,
                is_test=sym.is_test,
                parser_version=parser_version,
            )
            add_symbol(srec)
            symbols_by_file_and_name[(f.path, sym.name)] = srec
            symbols_by_file_and_qname[(f.path, sym.qualified_name)] = srec

            add_edge(
                EdgeInput(
                    edge_id=det_uuid(snapshot_id, "edge", "defines", f.file_id, sym_id),
                    source_node_type="file",
                    source_node_id=str(f.file_id),
                    source_label=f.path,
                    target_node_type=sym.kind,
                    target_node_id=str(sym_id),
                    target_label=sym.qualified_name,
                    edge_type="defines",
                    evidence_type="ast_definition",
                    source_path=f.path,
                    source_line_start=sym.line_start,
                    source_line_end=sym.line_end,
                    resolution_status="direct_static",
                    confidence=1.0,
                    unresolved_reason=None,
                    parser_version=parser_version,
                )
            )

    # 2. Imports, re-exports, calls, heuristic test links, and unresolved edges
    imported_files_by_source: dict[str, set[str]] = {}
    imported_symbol_map: dict[tuple[str, str], SymbolRecordInput] = {}

    for path in sorted(parse_results.keys()):
        pr = parse_results[path]
        f = file_by_path[path]
        imported_targets = imported_files_by_source.setdefault(path, set())

        for imp in pr.imports:
            target_path: str | None = None
            if pr.language == "python":
                target_path = _resolve_python_import(
                    path,
                    imp.module_spec,
                    imp.is_relative,
                    imp.relative_level,
                    known_paths,
                )
            else:
                target_path = _resolve_ts_import(
                    path,
                    imp.module_spec,
                    known_paths,
                    tsconfig_paths,
                )

            if target_path is not None:
                tgt_file = file_by_path[target_path]
                imported_targets.add(target_path)
                ev_type = "ast_reexport" if imp.is_reexport else "ast_import"
                add_edge(
                    EdgeInput(
                        edge_id=det_uuid(
                            snapshot_id, "edge", "imports", f.file_id, tgt_file.file_id, imp.line_start
                        ),
                        source_node_type="file",
                        source_node_id=str(f.file_id),
                        source_label=f.path,
                        target_node_type="file",
                        target_node_id=str(tgt_file.file_id),
                        target_label=tgt_file.path,
                        edge_type="imports",
                        evidence_type=ev_type,
                        source_path=f.path,
                        source_line_start=imp.line_start,
                        source_line_end=imp.line_end,
                        resolution_status="direct_static",
                        confidence=1.0,
                        unresolved_reason=None,
                        parser_version=parser_version,
                    )
                )
                for nm in imp.imported_names:
                    tgt_sym = symbols_by_file_and_name.get((target_path, nm))
                    if tgt_sym is not None:
                        imported_symbol_map[(path, nm)] = tgt_sym
                        add_ref(
                            SymbolRefInput(
                                ref_id=det_uuid(
                                    snapshot_id, "ref", f.file_id, tgt_sym.symbol_id, imp.line_start, nm
                                ),
                                source_file_id=f.file_id,
                                source_symbol_id=None,
                                target_name=nm,
                                target_symbol_id=tgt_sym.symbol_id,
                                line_start=imp.line_start,
                                line_end=imp.line_end,
                                col_start=0,
                                col_end=0,
                                ref_kind="reexport" if imp.is_reexport else "import",
                                resolution_status="direct_static",
                                reason=None,
                                parser_version=parser_version,
                            )
                        )

                # Heuristic tested_by / possible_test_for when a test file imports a non-test file
                if f.is_test and not tgt_file.is_test:
                    add_edge(
                        EdgeInput(
                            edge_id=det_uuid(
                                snapshot_id, "edge", "tested_by", tgt_file.file_id, f.file_id
                            ),
                            source_node_type="file",
                            source_node_id=str(tgt_file.file_id),
                            source_label=tgt_file.path,
                            target_node_type="file",
                            target_node_id=str(f.file_id),
                            target_label=f.path,
                            edge_type="tested_by",
                            evidence_type="test_import_pairing",
                            source_path=f.path,
                            source_line_start=imp.line_start,
                            source_line_end=imp.line_end,
                            resolution_status="heuristic",
                            confidence=0.85,
                            unresolved_reason=None,
                            parser_version=parser_version,
                        )
                    )

        # Static direct calls within same module or imported symbols
        for call in pr.calls:
            caller_sym = (
                symbols_by_file_and_qname.get((path, call.caller_qualified_name))
                if call.caller_qualified_name
                else None
            )
            callee_base = call.callee_name.split(".")[-1]
            tgt_sym = symbols_by_file_and_name.get((path, callee_base)) or imported_symbol_map.get(
                (path, callee_base)
            )
            if tgt_sym is not None and (caller_sym is None or tgt_sym.symbol_id != caller_sym.symbol_id):
                src_type = caller_sym.kind if caller_sym else "file"
                src_id = str(caller_sym.symbol_id if caller_sym else f.file_id)
                src_lbl = caller_sym.qualified_name if caller_sym else f.path
                edge_type = "renders" if call.ref_kind == "renders" else "calls"
                ev_type = "ast_jsx" if call.ref_kind == "renders" else "ast_call"
                add_edge(
                    EdgeInput(
                        edge_id=det_uuid(
                            snapshot_id, "edge", edge_type, src_id, tgt_sym.symbol_id, call.line_start
                        ),
                        source_node_type=src_type,
                        source_node_id=src_id,
                        source_label=src_lbl,
                        target_node_type=tgt_sym.kind,
                        target_node_id=str(tgt_sym.symbol_id),
                        target_label=f"{tgt_sym.path}:{tgt_sym.qualified_name}",
                        edge_type=edge_type,
                        evidence_type=ev_type,
                        source_path=f.path,
                        source_line_start=call.line_start,
                        source_line_end=call.line_end,
                        resolution_status="direct_static",
                        confidence=0.95,
                        unresolved_reason=None,
                        parser_version=parser_version,
                    )
                )
                add_ref(
                    SymbolRefInput(
                        ref_id=det_uuid(
                            snapshot_id, "ref_call", f.file_id, src_id, tgt_sym.symbol_id, call.line_start
                        ),
                        source_file_id=f.file_id,
                        source_symbol_id=caller_sym.symbol_id if caller_sym else None,
                        target_name=call.callee_name,
                        target_symbol_id=tgt_sym.symbol_id,
                        line_start=call.line_start,
                        line_end=call.line_end,
                        col_start=0,
                        col_end=0,
                        ref_kind=call.ref_kind,
                        resolution_status="direct_static",
                        reason=None,
                        parser_version=parser_version,
                    )
                )

        # Unresolved dynamic edges (never dropped!)
        for unres in pr.unresolved:
            unres_id = f"unresolved:{f.path}:{unres.line_start}:{unres.evidence_type}"
            is_imp = "import" in unres.evidence_type or "require" in unres.evidence_type
            add_edge(
                EdgeInput(
                    edge_id=det_uuid(snapshot_id, "edge", "unresolved", unres_id),
                    source_node_type="file",
                    source_node_id=str(f.file_id),
                    source_label=f.path,
                    target_node_type="unresolved",
                    target_node_id=unres_id,
                    target_label=unres.target_label,
                    edge_type="imports" if is_imp else "calls",
                    evidence_type=unres.evidence_type,
                    source_path=f.path,
                    source_line_start=unres.line_start,
                    source_line_end=unres.line_end,
                    resolution_status="unresolved",
                    confidence=0.0,
                    unresolved_reason=unres.reason,
                    parser_version=parser_version,
                )
            )
            add_ref(
                SymbolRefInput(
                    ref_id=det_uuid(snapshot_id, "ref_unres", unres_id),
                    source_file_id=f.file_id,
                    source_symbol_id=None,
                    target_name=unres.target_label,
                    target_symbol_id=None,
                    line_start=unres.line_start,
                    line_end=unres.line_end,
                    col_start=0,
                    col_end=0,
                    ref_kind="dynamic",
                    resolution_status="unresolved",
                    reason=unres.reason,
                    parser_version=parser_version,
                )
            )

    # 3. Filename-based heuristic tested_by fallback when no import edge already links them
    non_test_by_stem: dict[str, list[FileRecordInput]] = {}
    for f in file_records:
        if not f.is_test and f.parse_status in ("parsed", "partial"):
            stem = posixpath.splitext(posixpath.basename(f.path))[0]
            non_test_by_stem.setdefault(stem, []).append(f)

    for f in file_records:
        if not f.is_test:
            continue
        base = posixpath.basename(f.path)
        stem = base
        for pat in (".test.", ".spec."):
            if pat in stem:
                stem = stem.split(pat, 1)[0]
                break
        else:
            stem = posixpath.splitext(stem)[0]
            if stem.startswith("test_"):
                stem = stem[len("test_") :]
            elif stem.endswith("_test"):
                stem = stem[: -len("_test")]

        for tgt_file in non_test_by_stem.get(stem, []):
            eid = det_uuid(snapshot_id, "edge", "tested_by", tgt_file.file_id, f.file_id)
            if eid not in seen_edge_ids:
                add_edge(
                    EdgeInput(
                        edge_id=eid,
                        source_node_type="file",
                        source_node_id=str(tgt_file.file_id),
                        source_label=tgt_file.path,
                        target_node_type="file",
                        target_node_id=str(f.file_id),
                        target_label=f.path,
                        edge_type="possible_test_for",
                        evidence_type="test_naming_match",
                        source_path=f.path,
                        source_line_start=1,
                        source_line_end=1,
                        resolution_status="heuristic",
                        confidence=0.65,
                        unresolved_reason=None,
                        parser_version=parser_version,
                    )
                )

    return symbols_out, refs_out, edges_out


def summarize_edges_by_class(edges: list[EdgeInput]) -> dict[str, Any]:
    counts = {"direct_static": 0, "heuristic": 0, "unresolved": 0}
    for e in edges:
        counts[e.resolution_status] = counts.get(e.resolution_status, 0) + 1
    return counts
