"""Tests for repository introduction builder and HTML/Markdown sanitization."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi.testclient import TestClient

from commit_archaeology.api import app as app_module
from commit_archaeology.api import introduction as intro_module
from commit_archaeology.api.introduction import (
    _clean_inline_markdown,
    _condense_readme,
    _strip_unsafe_html,
    get_repository_readme,
)


def test_condense_readme_preserves_meaning_and_skips_install() -> None:
    readme = """# Flask

[![Build](https://img.shields.io/badge/build-passing-green)](https://example.com)

Flask is a lightweight WSGI web application framework for Python.

It is designed to make getting started quick and easy, with the ability to scale up to complex applications.

## Features

- Built-in development server and fast debugger
- Integrated support for unit testing
- RESTful request dispatching

## Installation

- Run `pip install Flask`
"""
    res = _condense_readme(
        owner="pallets",
        repo_name="flask",
        readme_text=readme,
        readme_path="README.md",
        entry_points=[{"file": "app.py", "path": "src/flask/app.py", "role": "20 incoming, 12 outgoing"}],
    )
    assert res is not None
    assert res["repository_name"] == "pallets/flask"
    assert res["source_type"] == "readme"
    assert "lightweight WSGI web application framework" in res["short_description"]
    assert "scale up to complex applications" in res["purpose"]
    assert len(res["main_functionality"]) == 3
    assert all("pip install" not in b for b in res["main_functionality"])
    assert len(res["entry_points"]) == 1


def test_clean_inline_markdown_strips_xss_and_javascript_links() -> None:
    malicious = (
        '<script>alert("xss")</script>'
        '<img src=x onerror="alert(1)" />'
        '[Click me](javascript:alert(1)) '
        '[Safe link](https://example.com/docs)'
    )
    cleaned = _clean_inline_markdown(malicious)
    assert "<script" not in cleaned.lower()
    assert "<img" not in cleaned.lower()
    assert "onerror" not in cleaned.lower()
    assert "javascript:" not in cleaned.lower()
    assert "Click me" in cleaned
    assert "[Safe link](https://example.com/docs)" in cleaned


def test_condense_readme_skips_preheading_install_leadin_for_purpose() -> None:
    readme = """# HTTPX

HTTPX is a fully featured HTTP client for Python 3, which provides sync and async APIs.

Install HTTPX using pip:

```bash
$ pip install httpx
```

It supports HTTP/1.1 and HTTP/2 and provides a standard synchronous interface as well as async support.
"""
    res = _condense_readme(
        owner="encode",
        repo_name="httpx",
        readme_text=readme,
        readme_path="README.md",
        entry_points=[],
    )
    assert res is not None
    assert "fully featured HTTP client" in res["short_description"]
    assert "Install HTTPX using pip:" not in res["purpose"]
    assert "pip install" not in res["purpose"]
    assert "HTTP/1.1 and HTTP/2" in res["purpose"]


def test_strip_unsafe_html_removes_scripts_styles_comments_and_tags() -> None:
    raw = (
        "# Title\n"
        "<!-- secret comment -->\n"
        "<script>window.evil = true; alert('xss');</script>\n"
        "<style>body { color: red; }</style>\n"
        "<img src=x onerror=alert(1) />\n"
        "Safe **markdown** paragraph.\n"
    )
    cleaned = _strip_unsafe_html(raw)
    assert "secret comment" not in cleaned
    assert "<script" not in cleaned.lower()
    assert "window.evil" not in cleaned
    assert "<style" not in cleaned.lower()
    assert "color: red" not in cleaned
    assert "<img" not in cleaned.lower()
    assert "Safe **markdown** paragraph." in cleaned


class _FakeCursor:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def __enter__(self) -> _FakeCursor:
        return self

    def __exit__(self, *args: Any) -> None:
        return None

    def execute(self, _sql: str, _params: Any = None) -> None:
        return None

    def fetchall(self) -> list[dict[str, Any]]:
        return self._rows


class _FakeConn:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self._rows = rows

    def __enter__(self) -> _FakeConn:
        return self

    def __exit__(self, *args: Any) -> None:
        return None

    def cursor(self) -> _FakeCursor:
        return _FakeCursor(self._rows)


def test_get_repository_readme_sanitizes_and_respects_boundaries(monkeypatch: Any) -> None:
    snap_id = uuid.uuid4()
    repo_row = {
        "id": uuid.uuid4(),
        "owner": "encode",
        "name": "httpx",
        "url": "https://github.com/encode/httpx",
    }
    snap_row = {"id": snap_id, "commit_sha": "a" * 40, "status": "ready"}
    fake_rows = [
        {
            "path": "docs/README.md",
            "content_text": "# Nested docs should be ignored",
            "size_bytes": 32,
            "is_binary": False,
            "excluded_reason": None,
        },
        {
            "path": "README.md",
            "content_text": "# HTTPX\n<!-- comment --><script>alert(1)</script>\nHello **world**.",
            "size_bytes": 68,
            "is_binary": False,
            "excluded_reason": None,
        },
    ]

    monkeypatch.setattr(
        intro_module,
        "resolve_repository_and_snapshot",
        lambda _db, _ident, sha=None, require_ready=True: (repo_row, snap_row),
    )
    monkeypatch.setattr(intro_module, "connect_db", lambda _db: _FakeConn(fake_rows))

    result = get_repository_readme("encode", "httpx", db_url="postgresql://fake")
    assert result == {
        "repository_name": "encode/httpx",
        "commit_sha": "a" * 40,
        "readme_path": "README.md",
        "content": "# HTTPX\n\nHello **world**.",
        "source_url": f"https://github.com/encode/httpx/blob/{'a' * 40}/README.md",
        "truncated": False,
    }


def test_get_repository_readme_returns_nulls_when_missing(monkeypatch: Any) -> None:
    repo_row = {
        "id": uuid.uuid4(),
        "owner": "encode",
        "name": "httpx",
        "url": "https://github.com/encode/httpx",
    }
    snap_row = {"id": uuid.uuid4(), "commit_sha": "b" * 40, "status": "ready"}

    monkeypatch.setattr(
        intro_module,
        "resolve_repository_and_snapshot",
        lambda _db, _ident, sha=None, require_ready=True: (repo_row, snap_row),
    )
    monkeypatch.setattr(intro_module, "connect_db", lambda _db: _FakeConn([]))

    result = get_repository_readme("encode", "httpx", db_url="postgresql://fake")
    assert result == {
        "repository_name": "encode/httpx",
        "commit_sha": "b" * 40,
        "readme_path": None,
        "content": None,
        "source_url": None,
        "truncated": False,
    }


def test_api_by_name_readme_endpoint(monkeypatch: Any) -> None:
    expected = {
        "repository_name": "encode/httpx",
        "commit_sha": "c" * 40,
        "readme_path": "README.md",
        "content": "# HTTPX",
        "source_url": f"https://github.com/encode/httpx/blob/{'c' * 40}/README.md",
        "truncated": False,
    }
    captured: dict[str, Any] = {}

    def _fake_get_readme(owner: str, repo: str, sha: str | None = None, *, db_url: str | None = None) -> dict[str, Any]:
        captured["owner"] = owner
        captured["repo"] = repo
        captured["sha"] = sha
        return expected

    monkeypatch.setattr(app_module, "get_repository_readme", _fake_get_readme)
    monkeypatch.setattr(app_module, "connect_db", lambda _db: _FakeConn([]))
    monkeypatch.setattr(app_module, "ensure_schema", lambda _conn: None)
    monkeypatch.setattr(app_module, "recover_stalled_jobs", lambda _db: None)

    client = TestClient(app_module.create_app())
    resp = client.get(f"/api/repositories/by-name/encode/httpx/readme?sha={'c' * 40}")
    assert resp.status_code == 200
    assert resp.json() == expected
    assert captured == {"owner": "encode", "repo": "httpx", "sha": "c" * 40}
