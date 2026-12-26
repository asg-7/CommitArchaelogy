"""GitHub repository metadata lookup and SSRF-safe HTTP client."""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from commit_archaeology.api.errors import ApiError
from commit_archaeology.git_ingest import CanonicalRepoUrl, resolve_and_verify_github_dns


@dataclass(frozen=True)
class GitHubRepoMeta:
    canonical_name: str
    default_branch: str
    head_sha: str
    size_kb: int
    is_private: bool


def fetch_github_repo_metadata(
    canon: CanonicalRepoUrl,
    client: httpx.Client | None = None,
) -> GitHubRepoMeta:
    """Validate public GitHub repo existence, default branch, and HEAD SHA without following off-host redirects."""
    resolve_and_verify_github_dns("api.github.com")

    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CommitArchaeology/0.1",
    }
    own_client = client is None
    http = client or httpx.Client(timeout=10.0, follow_redirects=False, trust_env=False)
    try:
        repo_api = f"https://api.github.com/repos/{canon.owner}/{canon.repo}"
        resp = http.get(repo_api, headers=headers, follow_redirects=False)

        if 300 <= resp.status_code < 400:
            raise ApiError(400, "unsupported_host", "Repository redirects are not followed.",
                           "Submit the canonical public GitHub repository URL.")

        if resp.status_code in (403, 429):
            retry_after = resp.headers.get("retry-after", "60")
            raise ApiError(
                429,
                "rate_limited",
                f"Rate limit exceeded. Retry in {retry_after} seconds.",
                "Wait for the retry_after window before sending another request.",
                headers={"Retry-After": str(retry_after)},
                extra={"retry_after": int(retry_after) if str(retry_after).isdigit() else 60},
            )

        if resp.status_code in (401, 404):
            raise ApiError(
                404,
                "repository_not_found_or_private",
                f"We couldn’t read {canon.canonical_name}. It may be private, renamed or deleted.",
                "Verify the repository exists on GitHub and is publicly accessible.",
            )

        if resp.status_code >= 400:
            raise ApiError(
                500,
                "internal_error",
                f"GitHub metadata request failed with status {resp.status_code}.",
                "Retry the request shortly.",
            )

        data = resp.json()
        if data.get("private", False):
            raise ApiError(
                404,
                "repository_not_found_or_private",
                f"We couldn’t read {canon.canonical_name}. It may be private, renamed or deleted.",
                "Only public repositories can be indexed.",
            )

        size_kb = int(data.get("size", 0))
        if size_kb > 250_000:
            raise ApiError(
                422,
                "repository_too_large",
                f"Repository {canon.canonical_name} exceeds pre-index limits ({size_kb} KB).",
                "Only public repositories within configured file and size caps can be indexed.",
            )

        default_branch = str(data.get("default_branch") or "main")

        branch_resp = http.get(
            f"https://api.github.com/repos/{canon.owner}/{canon.repo}/branches/{default_branch}",
            headers=headers,
            follow_redirects=False,
        )
        if 300 <= branch_resp.status_code < 400:
            raise ApiError(
                400,
                "unsupported_host",
                "Repository redirects are not followed.",
                "Submit the canonical public GitHub repository URL.",
            )
        if branch_resp.status_code == 200:
            bdata = branch_resp.json()
            head_sha = str(bdata.get("commit", {}).get("sha") or "")
        else:
            commits_resp = http.get(
                f"https://api.github.com/repos/{canon.owner}/{canon.repo}/commits/{default_branch}",
                headers=headers,
                follow_redirects=False,
            )
            if 300 <= commits_resp.status_code < 400:
                raise ApiError(
                    400,
                    "unsupported_host",
                    "Repository redirects are not followed.",
                    "Submit the canonical public GitHub repository URL.",
                )
            if commits_resp.status_code != 200:
                raise ApiError(
                    404,
                    "repository_not_found_or_private",
                    f"We couldn’t read {canon.canonical_name}. It may be private, renamed or deleted.",
                    "Ensure the repository has at least one commit on its default branch.",
                )
            head_sha = str(commits_resp.json().get("sha") or "")

        if not head_sha:
            raise ApiError(
                404,
                "repository_not_found_or_private",
                f"We couldn’t read {canon.canonical_name}. No commits were found.",
                "Only non-empty public repositories can be indexed.",
            )

        return GitHubRepoMeta(
            canonical_name=canon.canonical_name,
            default_branch=default_branch,
            head_sha=head_sha,
            size_kb=size_kb,
            is_private=False,
        )
    finally:
        if own_client:
            http.close()
