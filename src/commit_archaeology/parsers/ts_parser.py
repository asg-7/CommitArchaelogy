"""Deterministic Tree-sitter parser for TypeScript, TSX, and JavaScript."""

from __future__ import annotations

import tree_sitter_javascript
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser

from commit_archaeology.parsers.models import (
    ParsedCall,
    ParsedImport,
    ParsedSymbol,
    ParseResult,
    UnresolvedRef,
)

TS_LANGUAGE = Language(tree_sitter_typescript.language_typescript())
TSX_LANGUAGE = Language(tree_sitter_typescript.language_tsx())
JS_LANGUAGE = Language(tree_sitter_javascript.language())


def _node_text(node: Node, src: bytes) -> str:
    return src[node.start_byte : node.end_byte].decode("utf-8", errors="replace")


def _strip_quotes(raw: str) -> str:
    if len(raw) >= 2 and raw[0] in ("'", '"', "`") and raw[-1] == raw[0]:
        return raw[1:-1]
    return raw


def _find_first_error(node: Node) -> tuple[int, str] | None:
    if node.is_error or node.is_missing:
        return (node.start_point[0] + 1, f"Syntax error near line {node.start_point[0] + 1}")
    for child in node.children:
        if child.has_error or child.is_error or child.is_missing:
            found = _find_first_error(child)
            if found is not None:
                return found
    return None


def _get_language(language: str) -> Language:
    if language == "typescript":
        return TS_LANGUAGE
    if language == "tsx":
        return TSX_LANGUAGE
    return JS_LANGUAGE


def parse_ts_js(
    path: str,
    language: str,
    content_bytes: bytes,
    is_test_file: bool = False,
) -> ParseResult:
    parser = Parser(_get_language(language))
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

    def _extract_import_names(import_node: Node) -> list[str]:
        names: list[str] = []
        for ch in import_node.children:
            if ch.type == "import_clause":
                for sub in ch.children:
                    if sub.type == "identifier":
                        names.append(_node_text(sub, content_bytes))
                    elif sub.type == "named_imports":
                        for spec in sub.children:
                            if spec.type == "import_specifier":
                                nm = spec.child_by_field_name("name")
                                if nm is not None:
                                    names.append(_node_text(nm, content_bytes))
                    elif sub.type == "namespace_import":
                        names.append(_node_text(sub, content_bytes))
            elif ch.type == "export_clause":
                for spec in ch.children:
                    if spec.type == "export_specifier":
                        nm = spec.child_by_field_name("name")
                        if nm is not None:
                            names.append(_node_text(nm, content_bytes))
        return names

    def walk(node: Node, scope: list[str], inside_class: bool, exported: bool) -> None:
        ntype = node.type

        if ntype == "comment":
            comments.append(_node_text(node, content_bytes).strip("/ *"))
            return

        if ntype == "import_statement":
            src_node = node.child_by_field_name("source")
            if src_node is not None:
                spec = _strip_quotes(_node_text(src_node, content_bytes))
                imports.append(
                    ParsedImport(
                        module_spec=spec,
                        imported_names=_extract_import_names(node),
                        line_start=node.start_point[0] + 1,
                        line_end=node.end_point[0] + 1,
                        is_relative=spec.startswith("."),
                    )
                )
            return

        if ntype == "export_statement":
            src_node = node.child_by_field_name("source")
            if src_node is not None:
                spec = _strip_quotes(_node_text(src_node, content_bytes))
                imports.append(
                    ParsedImport(
                        module_spec=spec,
                        imported_names=_extract_import_names(node),
                        line_start=node.start_point[0] + 1,
                        line_end=node.end_point[0] + 1,
                        is_relative=spec.startswith("."),
                        is_reexport=True,
                    )
                )
            for ch in node.children:
                walk(ch, scope, inside_class, True)
            return

        if ntype == "class_declaration":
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
                        is_exported=exported,
                    )
                )
                if body_node is not None:
                    for ch in body_node.children:
                        walk(ch, [*scope, cname], True, False)
            return

        if ntype == "method_definition":
            name_node = node.child_by_field_name("name")
            params_node = node.child_by_field_name("parameters")
            body_node = node.child_by_field_name("body")
            if name_node is not None:
                mname = _node_text(name_node, content_bytes)
                qname = ".".join([*scope, mname])
                ptxt = _node_text(params_node, content_bytes) if params_node is not None else "()"
                symbols.append(
                    ParsedSymbol(
                        qualified_name=qname,
                        name=mname,
                        kind="method",
                        line_start=node.start_point[0] + 1,
                        line_end=node.end_point[0] + 1,
                        col_start=node.start_point[1],
                        col_end=node.end_point[1],
                        signature=f"{mname}{ptxt}",
                        is_exported=False,
                    )
                )
                if body_node is not None:
                    for ch in body_node.children:
                        walk(ch, [*scope, mname], False, False)
            return

        if ntype in ("function_declaration", "generator_function_declaration"):
            name_node = node.child_by_field_name("name")
            params_node = node.child_by_field_name("parameters")
            body_node = node.child_by_field_name("body")
            if name_node is not None:
                fname = _node_text(name_node, content_bytes)
                qname = ".".join([*scope, fname])
                ptxt = _node_text(params_node, content_bytes) if params_node is not None else "()"
                symbols.append(
                    ParsedSymbol(
                        qualified_name=qname,
                        name=fname,
                        kind="function",
                        line_start=node.start_point[0] + 1,
                        line_end=node.end_point[0] + 1,
                        col_start=node.start_point[1],
                        col_end=node.end_point[1],
                        signature=f"function {fname}{ptxt}",
                        is_exported=exported,
                    )
                )
                if body_node is not None:
                    for ch in body_node.children:
                        walk(ch, [*scope, fname], False, False)
            return

        if ntype in ("lexical_declaration", "variable_declaration"):
            for ch in node.children:
                if ch.type == "variable_declarator":
                    name_node = ch.child_by_field_name("name")
                    val_node = ch.child_by_field_name("value")
                    if name_node is not None and val_node is not None and val_node.type in (
                        "arrow_function",
                        "function_expression",
                    ):
                        vname = _node_text(name_node, content_bytes)
                        qname = ".".join([*scope, vname])
                        params_node = val_node.child_by_field_name("parameters")
                        ptxt = _node_text(params_node, content_bytes) if params_node is not None else "()"
                        symbols.append(
                            ParsedSymbol(
                                qualified_name=qname,
                                name=vname,
                                kind="function",
                                line_start=node.start_point[0] + 1,
                                line_end=node.end_point[0] + 1,
                                col_start=node.start_point[1],
                                col_end=node.end_point[1],
                                signature=f"const {vname} = {ptxt} => ...",
                                is_exported=exported,
                            )
                        )
                        body_node = val_node.child_by_field_name("body")
                        if body_node is not None:
                            walk(body_node, [*scope, vname], False, False)
                        continue
                    walk(ch, scope, inside_class, exported)
            return

        if ntype in ("jsx_opening_element", "jsx_self_closing_element"):
            tag_node = node.child_by_field_name("name")
            if tag_node is not None:
                tag_name = _node_text(tag_node, content_bytes)
                # Uppercase JSX tags represent React components rather than intrinsic HTML elements
                if tag_name and tag_name[0].isupper():
                    calls.append(
                        ParsedCall(
                            caller_qualified_name=".".join(scope) if scope else None,
                            callee_name=tag_name,
                            line_start=node.start_point[0] + 1,
                            line_end=node.end_point[0] + 1,
                            ref_kind="renders",
                        )
                    )

        if ntype == "call_expression":
            func_node = node.child_by_field_name("function")
            args_node = node.child_by_field_name("arguments")
            if func_node is not None:
                callee = _node_text(func_node, content_bytes)
                ls = node.start_point[0] + 1
                le = node.end_point[0] + 1
                if is_test_file and callee in ("test", "it") and args_node is not None:
                    first_str = _first_string_arg(args_node, content_bytes)
                    if first_str:
                        symbols.append(
                            ParsedSymbol(
                                qualified_name=first_str,
                                name=first_str,
                                kind="test_candidate",
                                line_start=ls,
                                line_end=le,
                                col_start=node.start_point[1],
                                col_end=node.end_point[1],
                                signature=f'{callee}("{first_str}")',
                                is_test=True,
                            )
                        )
                elif callee == "require" and args_node is not None:
                    arg = _first_string_arg(args_node, content_bytes)
                    if arg is not None:
                        imports.append(
                            ParsedImport(
                                module_spec=arg,
                                imported_names=[],
                                line_start=ls,
                                line_end=le,
                                is_relative=arg.startswith("."),
                            )
                        )
                    else:
                        unresolved.append(
                            UnresolvedRef(
                                evidence_type="dynamic_require",
                                target_label="unresolved:require",
                                reason="Dynamic require(expression) cannot be statically resolved",
                                line_start=ls,
                                line_end=le,
                            )
                        )
                elif func_node.type == "import" and args_node is not None:
                    arg = _first_string_arg(args_node, content_bytes)
                    if arg is not None:
                        imports.append(
                            ParsedImport(
                                module_spec=arg,
                                imported_names=[],
                                line_start=ls,
                                line_end=le,
                                is_relative=arg.startswith("."),
                            )
                        )
                    else:
                        unresolved.append(
                            UnresolvedRef(
                                evidence_type="dynamic_import",
                                target_label="unresolved:import",
                                reason="Dynamic import(expression) cannot be statically resolved",
                                line_start=ls,
                                line_end=le,
                            )
                        )
                elif callee == "eval":
                    unresolved.append(
                        UnresolvedRef(
                            evidence_type="eval_exec",
                            target_label="unresolved:eval",
                            reason="eval(...) cannot be statically resolved",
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

        for ch in node.children:
            walk(ch, scope, inside_class, False)

    walk(root, [], False, False)

    return ParseResult(
        path=path,
        language=language,
        parse_status=parse_status,
        parse_error=parse_error,
        parse_error_line=parse_error_line,
        symbols=symbols,
        imports=imports,
        calls=calls,
        unresolved=unresolved,
        comments_text="\n".join(c for c in comments if c),
    )


def _first_string_arg(args_node: Node, src: bytes) -> str | None:
    for ch in args_node.children:
        if ch.type == "string":
            return _strip_quotes(_node_text(ch, src))
        if ch.type not in ("(", ")", ","):
            return None
    return None
