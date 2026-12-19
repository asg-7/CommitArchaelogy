"""Deterministic Tree-sitter parser for Python."""

from __future__ import annotations

import tree_sitter_python
from tree_sitter import Language, Node, Parser

from commit_archaeology.parsers.models import (
    ParsedCall,
    ParsedImport,
    ParsedSymbol,
    ParseResult,
    UnresolvedRef,
)

PY_LANGUAGE = Language(tree_sitter_python.language())


def _node_text(node: Node, src: bytes) -> str:
    return src[node.start_byte : node.end_byte].decode("utf-8", errors="replace")


def _extract_docstring(body_node: Node | None, src: bytes) -> str | None:
    if body_node is None:
        return None
    for child in body_node.children:
        if child.type == "expression_statement":
            for sub in child.children:
                if sub.type == "string":
                    raw = _node_text(sub, src).strip()
                    for quote in ('"""', "'''", '"', "'"):
                        if raw.startswith(quote) and raw.endswith(quote) and len(raw) >= 2 * len(quote):
                            return raw[len(quote) : -len(quote)].strip()
                    return raw
            return None
        if child.type not in ("comment",):
            return None
    return None


def _find_first_error(node: Node) -> tuple[int, str] | None:
    if node.is_error or node.is_missing:
        return (node.start_point[0] + 1, f"Syntax error near line {node.start_point[0] + 1}")
    for child in node.children:
        if child.has_error or child.is_error or child.is_missing:
            found = _find_first_error(child)
            if found is not None:
                return found
    return None


def parse_python(path: str, content_bytes: bytes, is_test_file: bool = False) -> ParseResult:
    parser = Parser(PY_LANGUAGE)
    tree = parser.parse(content_bytes)
    root = tree.root_node

    parse_status = "parsed"
    parse_error: str | None = None
    parse_error_line: int | None = None
    if root.has_error:
        parse_status = "partial"
        err_info = _find_first_error(root)
        if err_info:
            parse_error_line, parse_error = err_info
        else:
            parse_error_line = 1
            parse_error = "Syntax error detected during parse"

    symbols: list[ParsedSymbol] = []
    imports: list[ParsedImport] = []
    calls: list[ParsedCall] = []
    unresolved: list[UnresolvedRef] = []
    comments: list[str] = []

    def walk(node: Node, scope: list[str], inside_class: bool) -> None:
        ntype = node.type

        if ntype == "comment":
            comments.append(_node_text(node, content_bytes).lstrip("# ").strip())
            return

        if ntype == "import_statement":
            for child in node.children:
                if child.type == "dotted_name":
                    mod = _node_text(child, content_bytes)
                    imports.append(
                        ParsedImport(
                            module_spec=mod,
                            imported_names=[],
                            line_start=node.start_point[0] + 1,
                            line_end=node.end_point[0] + 1,
                        )
                    )
                elif child.type == "aliased_import":
                    name_node = child.child_by_field_name("name")
                    if name_node is not None:
                        imports.append(
                            ParsedImport(
                                module_spec=_node_text(name_node, content_bytes),
                                imported_names=[],
                                line_start=node.start_point[0] + 1,
                                line_end=node.end_point[0] + 1,
                            )
                        )
            return

        if ntype == "import_from_statement":
            mod_node = node.child_by_field_name("module_name")
            raw_mod = _node_text(mod_node, content_bytes) if mod_node is not None else ""
            rel_level = 0
            for ch in raw_mod:
                if ch == ".":
                    rel_level += 1
                else:
                    break
            mod_spec = raw_mod.lstrip(".")
            imported_names: list[str] = []
            for child in node.children:
                if child == mod_node:
                    continue
                if child.type == "dotted_name":
                    imported_names.append(_node_text(child, content_bytes))
                elif child.type == "aliased_import":
                    nm = child.child_by_field_name("name")
                    if nm is not None:
                        imported_names.append(_node_text(nm, content_bytes))
                elif child.type == "relative_import":
                    txt = _node_text(child, content_bytes)
                    lvl = len(txt) - len(txt.lstrip("."))
                    rel_level = max(rel_level, lvl)
                    if txt.lstrip("."):
                        mod_spec = txt.lstrip(".")
            imports.append(
                ParsedImport(
                    module_spec=mod_spec,
                    imported_names=imported_names,
                    line_start=node.start_point[0] + 1,
                    line_end=node.end_point[0] + 1,
                    is_relative=rel_level > 0,
                    relative_level=rel_level,
                )
            )
            return

        if ntype == "class_definition":
            name_node = node.child_by_field_name("name")
            body_node = node.child_by_field_name("body")
            if name_node is not None:
                cname = _node_text(name_node, content_bytes)
                qname = ".".join([*scope, cname])
                symbols.append(
                    ParsedSymbol(
                        qualified_name=qname,
                        name=cname,
                        kind="class",
                        line_start=node.start_point[0] + 1,
                        line_end=node.end_point[0] + 1,
                        col_start=node.start_point[1],
                        col_end=node.end_point[1],
                        signature=f"class {cname}",
                        docstring=_extract_docstring(body_node, content_bytes),
                        is_exported=not cname.startswith("_"),
                        is_test=is_test_file and cname.startswith("Test"),
                    )
                )
                if body_node is not None:
                    for body_child in body_node.children:
                        walk(body_child, [*scope, cname], True)
            return

        if ntype in ("function_definition", "async_function_definition"):
            name_node = node.child_by_field_name("name")
            params_node = node.child_by_field_name("parameters")
            body_node = node.child_by_field_name("body")
            if name_node is not None:
                fname = _node_text(name_node, content_bytes)
                qname = ".".join([*scope, fname])
                is_test_sym = is_test_file and fname.startswith("test_")
                kind = "test_candidate" if is_test_sym else ("method" if inside_class else "function")
                params_txt = _node_text(params_node, content_bytes) if params_node is not None else "()"
                symbols.append(
                    ParsedSymbol(
                        qualified_name=qname,
                        name=fname,
                        kind=kind,
                        line_start=node.start_point[0] + 1,
                        line_end=node.end_point[0] + 1,
                        col_start=node.start_point[1],
                        col_end=node.end_point[1],
                        signature=f"def {fname}{params_txt}",
                        docstring=_extract_docstring(body_node, content_bytes),
                        is_exported=not fname.startswith("_"),
                        is_test=is_test_sym,
                    )
                )
                if body_node is not None:
                    for body_child in body_node.children:
                        walk(body_child, [*scope, fname], False)
            return

        if ntype == "call":
            func_node = node.child_by_field_name("function")
            if func_node is not None:
                callee = _node_text(func_node, content_bytes)
                ls = node.start_point[0] + 1
                le = node.end_point[0] + 1
                if callee in ("importlib.import_module", "import_module", "__import__"):
                    unresolved.append(
                        UnresolvedRef(
                            evidence_type="dynamic_importlib",
                            target_label=f"unresolved:{callee}",
                            reason=f"Dynamic import via {callee} cannot be statically resolved",
                            line_start=ls,
                            line_end=le,
                        )
                    )
                elif callee in ("getattr", "eval", "exec"):
                    unresolved.append(
                        UnresolvedRef(
                            evidence_type="dynamic_getattr" if callee == "getattr" else "eval_exec",
                            target_label=f"unresolved:{callee}",
                            reason=f"Dynamic call {callee}(...) cannot be statically resolved",
                            line_start=ls,
                            line_end=le,
                        )
                    )
                else:
                    calls.append(
                        ParsedCall(
                            caller_qualified_name=".".join(scope) if scope else None,
                            callee_name=callee,
                            line_start=ls,
                            line_end=le,
                        )
                    )

        for child in node.children:
            walk(child, scope, inside_class)

    walk(root, [], False)

    return ParseResult(
        path=path,
        language="python",
        parse_status=parse_status,
        parse_error=parse_error,
        parse_error_line=parse_error_line,
        symbols=symbols,
        imports=imports,
        calls=calls,
        unresolved=unresolved,
        comments_text="\n".join(c for c in comments if c),
    )
