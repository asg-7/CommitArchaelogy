"""Bot account detection for filtering non-human repository activity."""

from __future__ import annotations

import re

# Known bot logins (lowercased) without the [bot] suffix.
KNOWN_BOT_LOGINS: frozenset[str] = frozenset(
    {
        "dependabot",
        "dependabot-preview",
        "renovate",
        "renovate-bot",
        "github-actions",
        "greenkeeper",
        "snyk-bot",
        "codecov",
        "codecov-io",
        "coveralls",
        "allcontributors",
        "mergify",
        "pre-commit-ci",
        "stale",
        "release-please",
        "semantic-release-bot",
        "depfu",
        "pyup-bot",
        "imgbot",
        "netlify",
        "vercel",
        "sonarcloud",
        "linter-bot",
        "autofix-ci",
        "kodiakhq",
        "bors",
        "merlin",
        "probot",
        "github-merge-queue",
        "sweep-ai",
        "copilot-swe-agent",
    }
)

_BOT_EMAIL_PATTERN = re.compile(
    r"(\[bot\]|noreply\.github\.com.*bot|dependabot|renovate|github-actions|"
    r"snyk-bot|greenkeeper|codecov|pre-commit-ci|release-please|"
    r"semantic-release|bot@|@.*-bot\.)",
    re.IGNORECASE,
)

_BOT_NAME_PATTERN = re.compile(
    r"(\[bot\]$|\(bot\)$|^bot$|\bdependabot\b|\brenovate\b|\bgithub-actions\b|"
    r"\bpre-commit-ci\b|\brelease-please\b|\bsemantic-release\b)",
    re.IGNORECASE,
)


def is_bot_login(login: str | None) -> bool:
    """Return True if a GitHub login belongs to a bot account."""
    if not login:
        return False
    normalized = login.strip().lower()
    if not normalized:
        return False
    if normalized.endswith("[bot]") or normalized.endswith("-bot"):
        return True
    base = normalized[:-5] if normalized.endswith("[bot]") else normalized
    return base in KNOWN_BOT_LOGINS


def is_bot_author(
    name: str | None = None,
    email: str | None = None,
    login: str | None = None,
) -> bool:
    """Return True if an author (commit or PR/issue) looks like a bot."""
    if is_bot_login(login):
        return True
    if name:
        cleaned = name.strip()
        if is_bot_login(cleaned) or _BOT_NAME_PATTERN.search(cleaned):
            return True
    if email and _BOT_EMAIL_PATTERN.search(email.strip()):
        return True
    return False
