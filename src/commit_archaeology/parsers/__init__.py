"""Tree-sitter parsers for Python, TypeScript, TSX, and JavaScript."""

from __future__ import annotations

from commit_archaeology.parsers.models import ParseResult
from commit_archaeology.parsers.py_parser import parse_python
from commit_archaeology.parsers.ts_parser import parse_ts_js


def parse_source(path: str, language: str, content_bytes: bytes, is_test_file: bool = False) -> ParseResult:
    """Dispatch parsing by language without ever executing source code."""
    if language == "python":
        return parse_python(path, content_bytes, is_test_file=is_test_file)
    if language in ("typescript", "tsx", "javascript"):
        return parse_ts_js(path, language, content_bytes, is_test_file=is_test_file)
    return ParseResult(path=path, language=language, parse_status="parsed")
