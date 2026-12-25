"""Tests for repository introduction builder and HTML/Markdown sanitization."""

from __future__ import annotations

from commit_archaeology.api.introduction import _clean_inline_markdown, _condense_readme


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
