"""File filtering, language detection, and untrusted path/secret guards."""

from __future__ import annotations

import fnmatch
import posixpath
import re
from dataclasses import dataclass

SECRET_FILENAMES = {
    ".env",
    ".npmrc",
    ".pypirc",
    ".netrc",
    "id_rsa",
    "id_ed25519",
    "id_ecdsa",
    "id_dsa",
    ".htpasswd",
    "credentials.json",
    "secrets.json",
}

SECRET_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".jks", ".keystore")

EXCLUDED_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "env",
    "__pycache__",
    "dist",
    "build",
    "out",
    ".next",
    ".nuxt",
    ".svelte-kit",
    "vendor",
    "coverage",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    "target",
}

GENERATED_FILE_PATTERNS = (
    "*.min.js",
    "*.min.css",
    "*.bundle.js",
    "*.chunk.js",
    "*.map",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "uv.lock",
    "Pipfile.lock",
)

BINARY_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".bmp",
    ".tiff",
    ".bin",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
    ".wasm",
    ".zip",
    ".tar",
    ".gz",
    ".bz2",
    ".xz",
    ".7z",
    ".pdf",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".eot",
    ".mp3",
    ".mp4",
    ".mov",
    ".avi",
    ".sqlite",
    ".db",
    ".pyc",
    ".pyo",
    ".class",
    ".jar",
}

LANGUAGE_BY_EXT = {
    ".py": "python",
    ".pyi": "python",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
}

CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")


@dataclass(frozen=True)
class FileDecision:
    path: str
    language: str | None
    is_test: bool
    excluded_reason: str | None


def is_unsafe_repo_path(path: str) -> bool:
    """Reject traversal, absolute paths, backslashes, NUL or control characters."""
    if not path or path.startswith("/") or "\\" in path:
        return True
    if CONTROL_CHAR_RE.search(path):
        return True
    parts = path.split("/")
    return any(part in ("", ".", "..") for part in parts)


def is_secret_path(path: str) -> bool:
    """Detect common credential and secret filenames."""
    base = posixpath.basename(path)
    lower = base.lower()
    if (lower in SECRET_FILENAMES or lower.startswith((".env.", "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa"))
        or lower == ".envrc" or path.lower().endswith((".aws/credentials", ".docker/config.json"))):
        return True
    if any(lower.endswith(sfx) for sfx in SECRET_SUFFIXES):
        return True
    return False


def is_test_path(path: str) -> bool:
    """Heuristic detection for test files."""
    lower = path.lower()
    parts = lower.split("/")
    base = parts[-1]
    if any(p in ("tests", "test", "__tests__", "spec") for p in parts[:-1]):
        return True
    if base.startswith("test_") or base.endswith("_test.py"):
        return True
    for marker in (".test.", ".spec."):
        if marker in base:
            return True
    return False


def detect_language(path: str) -> str | None:
    _, ext = posixpath.splitext(path.lower())
    return LANGUAGE_BY_EXT.get(ext)


def is_binary_bytes(data: bytes) -> bool:
    """Detect binary content by NUL byte or invalid UTF-8 ratio."""
    sample = data[:8192]
    if b"\x00" in sample:
        return True
    try:
        sample.decode("utf-8")
        return False
    except UnicodeDecodeError:
        return True


def classify_tree_entry(path: str, git_mode: str) -> FileDecision:
    """Classify a Git tree entry before reading its blob."""
    if git_mode == "120000":
        return FileDecision(path=path, language=None, is_test=False, excluded_reason="symlink")
    if git_mode == "160000":
        return FileDecision(path=path, language=None, is_test=False, excluded_reason="submodule")
    if is_unsafe_repo_path(path):
        return FileDecision(path=path, language=None, is_test=False, excluded_reason="unsafe_path")

    parts = path.split("/")
    if any(part in EXCLUDED_DIRS for part in parts[:-1]):
        return FileDecision(path=path, language=None, is_test=False, excluded_reason="vendor_or_dep")

    base = parts[-1]
    if is_secret_path(path):
        return FileDecision(path=path, language=None, is_test=False, excluded_reason="secret_file")

    for pat in GENERATED_FILE_PATTERNS:
        if fnmatch.fnmatch(base.lower(), pat):
            return FileDecision(path=path, language=None, is_test=False, excluded_reason="generated_or_lock")

    _, ext = posixpath.splitext(base.lower())
    if ext in BINARY_EXTENSIONS:
        return FileDecision(path=path, language=None, is_test=False, excluded_reason="binary")

    lang = detect_language(path)
    return FileDecision(
        path=path,
        language=lang,
        is_test=is_test_path(path),
        excluded_reason=None,
    )
