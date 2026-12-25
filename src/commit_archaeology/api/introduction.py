"""Build a compact, safe repository introduction from README or verified metadata."""

from __future__ import annotations

import json
import re
import uuid
from typing import Any

from commit_archaeology.db import connect_db

_README_CANDIDATES = (
    "readme.md",
    "readme.markdown",
    "readme.rst",
    "readme.txt",
    "readme",
)

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_HTML_COMMENT_RE = re.compile(r"<!--[\s\S]*?-->")
_BADGE_LINE_RE = re.compile(r"^\s*(?:!\[[^\]]*\]\([^)]*\)|\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\))\s*$")
_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
_HEADING_RE = re.compile(r"^#{1,6}\s+(.+?)\s*#*\s*$")
_BULLET_RE = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+(.+)$")


def _strip_unsafe_html(text: str) -> str:
    """Remove HTML comments and tags so untrusted README HTML never renders."""
    cleaned = _HTML_COMMENT_RE.sub("", text)
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    return cleaned


def _clean_inline_markdown(text: str) -> str:
    """Strip images and unsafe URLs while keeping safe readable markdown."""
    text = _strip_unsafe_html(text)
    text = _IMAGE_RE.sub("", text)

    def _safe_link(match: re.Match[str]) -> str:
        label = match.group(1).strip()
        url = match.group(2).strip()
        if url.lower().startswith(("http://", "https://")):
            return f"[{label}]({url})"
        return label

    text = _LINK_RE.sub(_safe_link, text)
    return re.sub(r"\s+", " ", text).strip()


def _condense_readme(
    *,
    owner: str,
    repo_name: str,
    readme_text: str,
    readme_path: str,
    entry_points: list[dict[str, str]],
) -> dict[str, Any] | None:
    """Condense an existing README into a short, structured introduction."""
    raw = _HTML_COMMENT_RE.sub("", readme_text)
    lines = raw.splitlines()

    paragraphs: list[str] = []
    bullets: list[str] = []
    current_para: list[str] = []
    in_code_fence = False
    skip_section = False

    skip_headings = {
        "installation",
        "install",
        "setup",
        "getting started",
        "quick start",
        "contributing",
        "license",
        "changelog",
        "acknowledgements",
        "acknowledgments",
        "sponsors",
        "table of contents",
    }

    def flush_para() -> None:
        if current_para:
            joined = _clean_inline_markdown(" ".join(current_para))
            current_para.clear()
            if joined and len(joined) >= 15:
                paragraphs.append(joined)

    for raw_line in lines[:300]:
        stripped = raw_line.strip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_code_fence = not in_code_fence
            flush_para()
            continue
        if in_code_fence:
            continue
        if not stripped:
            flush_para()
            continue
        if _BADGE_LINE_RE.match(stripped) or stripped.startswith("<"):
            # Skip badge-only lines and raw HTML blocks
            if stripped.startswith("<") and not stripped.endswith(">"):
                continue
            continue
        if set(stripped) <= {"-", "=", "*", "_"} and len(stripped) >= 3:
            flush_para()
            continue

        heading_match = _HEADING_RE.match(stripped)
        if heading_match:
            flush_para()
            heading_text = _clean_inline_markdown(heading_match.group(1)).lower()
            skip_section = any(h in heading_text for h in skip_headings)
            continue

        if skip_section:
            continue

        bullet_match = _BULLET_RE.match(stripped)
        if bullet_match:
            flush_para()
            item = _clean_inline_markdown(bullet_match.group(1))
            if item and len(item) >= 8 and len(bullets) < 5:
                bullets.append(item[:220])
            continue

        cleaned_line = _clean_inline_markdown(stripped)
        if cleaned_line:
            current_para.append(cleaned_line)

    flush_para()

    if not paragraphs and not bullets:
        return None

    short_description = paragraphs[0][:280] if paragraphs else bullets[0][:280]
    purpose = (
        paragraphs[1][:380]
        if len(paragraphs) > 1
        else (paragraphs[0][:380] if paragraphs else "")
    )

    return {
        "repository_name": f"{owner}/{repo_name}",
        "short_description": short_description,
        "purpose": purpose,
        "main_functionality": bullets[:4],
        "entry_points": entry_points[:5],
        "source_type": "readme",
        "source_label": "From repository README",
        "readme_path": readme_path,
        "notice": None,
    }


def build_repository_introduction(
    db_url: str,
    snapshot_id: uuid.UUID,
    *,
    owner: str,
    repo_name: str,
    entry_points: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Build a compact introduction from README, or verified metadata/source evidence."""
    entries = entry_points or []
    with connect_db(db_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT path, left(content_text, 60000) AS content_text, language
                   FROM files WHERE snapshot_id = %s
                   AND lower(path) IN ('readme.md','readme.markdown','readme.rst','readme.txt',
                                       'readme','package.json','pyproject.toml')
                   ORDER BY path""", (snapshot_id,),
            )
            rows = cur.fetchall()
            count_row = conn.execute(
                """SELECT language, count(*) AS n FROM files WHERE snapshot_id = %s
                   AND language IS NOT NULL GROUP BY language""", (snapshot_id,),
            ).fetchall()

    readme_row: tuple[str, str] | None = None
    pkg_json_text: str | None = None
    pyproject_text: str | None = None
    languages: dict[str, int] = {}
    parsed_count = 0

    for row in rows:
        path = str(row["path"] or "")
        content = row["content_text"]
        lower = path.lower()
        if "/" not in path and lower in _README_CANDIDATES and isinstance(content, str) and content.strip():
            if readme_row is None:
                readme_row = (path, content)
        if lower == "package.json" and isinstance(content, str):
            pkg_json_text = content
        if lower == "pyproject.toml" and isinstance(content, str):
            pyproject_text = content

    for row in count_row:
        languages[str(row["language"])] = int(row["n"])
        parsed_count += int(row["n"])

    if readme_row is not None:
        condensed = _condense_readme(
            owner=owner,
            repo_name=repo_name,
            readme_text=readme_row[1],
            readme_path=readme_row[0],
            entry_points=entries,
        )
        if condensed is not None:
            return condensed

    # Fallback C: verified metadata & source-code evidence (never invent)
    manifest_desc = ""
    manifest_facts: list[str] = []
    if pkg_json_text:
        try:
            pkg = json.loads(pkg_json_text)
            if isinstance(pkg.get("description"), str) and pkg["description"].strip():
                manifest_desc = _clean_inline_markdown(pkg["description"].strip())
            if isinstance(pkg.get("main"), str) and pkg["main"].strip():
                manifest_facts.append(f"Package entry point declared in `package.json`: `{pkg['main'].strip()}`.")
            if isinstance(pkg.get("scripts"), dict) and pkg["scripts"]:
                script_names = ", ".join(f"`{k}`" for k in list(pkg["scripts"].keys())[:5])
                manifest_facts.append(f"Defines package scripts: {script_names}.")
        except Exception:
            pass

    if not manifest_desc and pyproject_text:
        m = re.search(r'(?m)^description\s*=\s*["\']([^"\']+)["\']', pyproject_text)
        if m:
            manifest_desc = _clean_inline_markdown(m.group(1).strip())

    top_langs = [k for k, _ in sorted(languages.items(), key=lambda kv: kv[1], reverse=True)[:3]]

    if manifest_desc or (parsed_count >= 2 and entries):
        short_desc = manifest_desc or (
            f"{repo_name} is a {', '.join(top_langs) or 'source'} repository with {parsed_count} indexed files."
        )
        purpose = (
            f"Based on verified repository metadata and {parsed_count} indexed source files"
            + (f" ({', '.join(top_langs)})" if top_langs else "")
            + (f", core modules center around `{entries[0]['path']}`." if entries else ".")
        )
        return {
            "repository_name": f"{owner}/{repo_name}",
            "short_description": short_desc[:280],
            "purpose": purpose[:380],
            "main_functionality": manifest_facts[:4],
            "entry_points": entries[:5],
            "source_type": "ai_generated_summary",
            "source_label": "AI-generated summary",
            "readme_path": None,
            "notice": (
                "No README was found; this summary was generated strictly from verified "
                "repository metadata and indexed source structure."
            ),
        }

    # Fallback E: insufficient evidence
    return {
        "repository_name": f"{owner}/{repo_name}",
        "short_description": "The repository purpose could not be determined reliably.",
        "purpose": (
            "No README was found, and the available repository metadata and source files do not "
            "contain enough verified evidence to summarize what this project does."
        ),
        "main_functionality": [],
        "entry_points": entries[:5],
        "source_type": "insufficient_evidence",
        "source_label": "Insufficient evidence",
        "readme_path": None,
        "notice": None,
    }
