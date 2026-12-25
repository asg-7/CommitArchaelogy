"""Shared parser output dataclasses."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class ParsedSymbol:
    qualified_name: str
    name: str
    kind: str  # module | class | function | method | test_candidate | export
    line_start: int
    line_end: int
    col_start: int
    col_end: int
    signature: str | None = None
    docstring: str | None = None
    is_exported: bool = False
    is_test: bool = False


@dataclass(frozen=True)
class ParsedImport:
    module_spec: str
    imported_names: list[str]
    line_start: int
    line_end: int
    is_relative: bool = False
    relative_level: int = 0
    is_reexport: bool = False


@dataclass(frozen=True)
class ParsedCall:
    caller_qualified_name: str | None
    callee_name: str
    line_start: int
    line_end: int
    ref_kind: str = "call"  # call | renders


@dataclass(frozen=True)
class UnresolvedRef:
    evidence_type: str  # dynamic_importlib | dynamic_import | dynamic_require | dynamic_getattr | eval_exec
    target_label: str
    reason: str
    line_start: int
    line_end: int


@dataclass
class ParseResult:
    path: str
    language: str
    parse_status: str  # parsed | partial
    parse_error: str | None = None
    parse_error_line: int | None = None
    symbols: list[ParsedSymbol] = field(default_factory=list)
    imports: list[ParsedImport] = field(default_factory=list)
    calls: list[ParsedCall] = field(default_factory=list)
    unresolved: list[UnresolvedRef] = field(default_factory=list)
    comments_text: str = ""
