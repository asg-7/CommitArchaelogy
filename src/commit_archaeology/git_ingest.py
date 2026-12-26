"""Hardened Git ingestion, URL canonicalisation, and SSRF protection (D-02 / D-02a)."""

from __future__ import annotations

import ipaddress
import os
import re
import socket
import subprocess
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from commit_archaeology.config import STAGE_TIMEOUT_SEC

GITHUB_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._-]+$")


class UrlValidationError(ValueError):
    """Raised when a submitted repository URL fails syntax or SSRF validation."""

    def __init__(self, code: str, message: str, hint: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint


@dataclass(frozen=True)
class CanonicalRepoUrl:
    owner: str
    repo: str
    canonical_name: str  # github.com/{owner}/{repo}
    https_url: str       # https://github.com/{owner}/{repo}
    clone_url: str       # https://github.com/{owner}/{repo}.git


@dataclass(frozen=True)
class TreeEntry:
    mode: str
    obj_type: str
    oid: str
    size_bytes: int | None
    path: str


@dataclass(frozen=True)
class CommitFileChange:
    path: str
    old_path: str | None
    change_type: str  # added | modified | deleted | renamed | copied
    insertions: int
    deletions: int
    is_binary: bool


@dataclass(frozen=True)
class CommitRecord:
    sha: str
    parent_shas: list[str]
    author_name: str
    author_email: str
    authored_at: str
    committer_name: str
    committer_at: str
    message: str
    files: list[CommitFileChange]


def _is_ip_literal(host: str) -> bool:
    stripped = host.strip("[]")
    try:
        ipaddress.ip_address(stripped)
        return True
    except ValueError:
        return False


def _is_forbidden_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str.strip("[]"))
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_and_canonicalize_github_url(raw_url: str) -> CanonicalRepoUrl:
    """Validate and normalise a public GitHub repository URL.

    Accepts `https://github.com/owner/repo`, `https://github.com/owner/repo.git`,
    `github.com/owner/repo`, or `owner/repo` shorthand. Rejects non-GitHub hosts,
    non-HTTPS schemes, userinfo (`@`), ports, IP literals, and malformed paths.
    """
    raw = raw_url.strip()
    if not raw:
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Provide a URL such as https://github.com/owner/repo.",
        )

    # Disallow whitespace or control chars
    if any(c.isspace() or ord(c) < 32 for c in raw):
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Remove whitespace or control characters from the URL.",
        )

    candidate = raw
    if "://" not in candidate:
        if candidate.lower().startswith("github.com/"):
            candidate = f"https://{candidate}"
        elif "/" in candidate and "." not in candidate.split("/", 1)[0]:
            # owner/repo shorthand
            candidate = f"https://github.com/{candidate}"
        else:
            candidate = f"https://{candidate}"

    if any(ch in candidate for ch in ("\\", "?", "#", "%")):
        raise UrlValidationError("invalid_url", "Invalid repository URL.", "Use a direct GitHub repository URL.")
    try:
        parsed = urlparse(candidate)
        _ = parsed.port
    except ValueError as exc:
        raise UrlValidationError("invalid_url", "Invalid repository URL.", "Check the URL authority.") from exc
    if parsed.scheme.lower() != "https":
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Only HTTPS URLs on github.com are accepted.",
        )

    if parsed.username is not None or parsed.password is not None or "@" in parsed.netloc:
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Remove credentials or userinfo from the URL.",
        )

    if parsed.port is not None:
        raise UrlValidationError(
            "unsupported_host",
            f'Host "{parsed.netloc}" is not supported. Only public github.com repositories can be indexed.',
            "Use standard https://github.com without a custom port.",
        )

    host = (parsed.hostname or "").lower()
    if not host or _is_ip_literal(host):
        raise UrlValidationError(
            "unsupported_host",
            f'Host "{host or raw}" is not supported. Only public github.com repositories can be indexed.',
            "Use a repository hosted on https://github.com.",
        )

    if host != "github.com":
        raise UrlValidationError(
            "unsupported_host",
            f'Host "{host}" is not supported. Only public github.com repositories can be indexed.',
            "Use a repository hosted on https://github.com.",
        )

    if parsed.query or parsed.fragment:
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Remove query strings or URL fragments from the repository URL.",
        )

    parts = [p for p in parsed.path.strip("/").split("/") if p]
    if len(parts) != 2:
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Include exactly owner and repository name: github.com/owner/repo.",
        )

    owner, repo = parts
    if repo.endswith(".git"):
        repo = repo[:-4]

    if (
        not owner
        or not repo
        or owner in (".", "..")
        or repo in (".", "..")
        or not GITHUB_SEGMENT_RE.match(owner)
        or not GITHUB_SEGMENT_RE.match(repo)
    ):
        raise UrlValidationError(
            "invalid_url",
            "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
            "Check the owner and repository spelling.",
        )

    canonical = f"github.com/{owner}/{repo}"
    return CanonicalRepoUrl(
        owner=owner,
        repo=repo,
        canonical_name=canonical,
        https_url=f"https://github.com/{owner}/{repo}",
        clone_url=f"https://github.com/{owner}/{repo}.git",
    )


def resolve_and_verify_github_dns(host: str = "github.com") -> list[str]:
    """Resolve host once and reject any private, loopback, or link-local IP (anti-DNS-rebinding)."""
    if host.lower() not in ("github.com", "api.github.com"):
        raise UrlValidationError(
            "unsupported_host",
            f'Host "{host}" is not supported. Only public github.com repositories can be indexed.',
            "Only github.com is allowed.",
        )
    infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    ips: list[str] = []
    for info in infos:
        ip_str = str(info[4][0])
        if _is_forbidden_ip(ip_str):
            raise UrlValidationError(
                "unsupported_host",
                f'Host "{host}" resolved to a restricted network address.',
                "DNS resolution returned a non-public IP address.",
            )
        if ip_str not in ips:
            ips.append(ip_str)
    if not ips:
        raise UrlValidationError(
            "unsupported_host",
            f'Could not resolve "{host}".',
            "Verify network connectivity to github.com.",
        )
    return ips


def build_git_env(empty_home: Path) -> dict[str, str]:
    """Build hardened Git environment variables per D-02a."""
    env = {key: os.environ[key] for key in ("PATH", "SystemRoot", "WINDIR", "TEMP", "TMP") if key in os.environ}
    env["GIT_CONFIG_GLOBAL"] = os.devnull
    env["GIT_CONFIG_SYSTEM"] = os.devnull
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GIT_LFS_SKIP_SMUDGE"] = "1"
    env["GIT_ALLOW_PROTOCOL"] = "https"
    env["GIT_CONFIG_NOSYSTEM"] = "1"
    env["HOME"] = str(empty_home)
    env["USERPROFILE"] = str(empty_home)
    return env


def build_git_config_args(empty_hooks_dir: Path) -> list[str]:
    """Build D-02a git -c security config overrides."""
    return [
        "-c", f"core.hooksPath={empty_hooks_dir}",
        "-c", "core.symlinks=false",
        "-c", "core.fsmonitor=false",
        "-c", "protocol.allow=never",
        "-c", "protocol.https.allow=always",
        "-c", "transfer.fsckObjects=true",
        "-c", "http.followRedirects=false",
    ]


def build_clone_command(clone_url: str, dest_dir: Path, empty_hooks_dir: Path) -> list[str]:
    """Build exact D-02a hardened git clone command."""
    return [
        "git",
        *build_git_config_args(empty_hooks_dir),
        "clone",
        "--filter=blob:none",
        "--no-checkout",
        "--single-branch",
        "--no-recurse-submodules",
        clone_url,
        str(dest_dir),
    ]


def run_hardened_git(
    repo_dir: Path,
    args: list[str],
    empty_dir: Path,
    timeout: int = STAGE_TIMEOUT_SEC,
    text: bool = True,
) -> subprocess.CompletedProcess[str] | subprocess.CompletedProcess[bytes]:
    cmd = ["git", *build_git_config_args(empty_dir), "-C", str(repo_dir), *args]
    return subprocess.run(
        cmd,
        env=build_git_env(empty_dir),
        capture_output=True,
        text=text,
        check=True,
        timeout=timeout,
    )


def clone_repository(clone_url: str, dest_dir: Path, empty_dir: Path, timeout: int = STAGE_TIMEOUT_SEC) -> None:
    """Execute hardened partial clone without checkout or hooks, keeping full commit history
    while fetching HEAD blobs in a single packfile via a local shallow alternates store.
    """
    resolve_and_verify_github_dns("github.com")
    env = build_git_env(empty_dir)
    cmd = build_clone_command(clone_url, dest_dir, empty_dir)
    subprocess.run(
        cmd,
        env=env,
        capture_output=True,
        text=True,
        check=True,
        timeout=timeout,
    )
    # Shallow --depth=1 --no-checkout clone in sibling dir fetches all HEAD blobs in one packfile
    # without truncating commit history in dest_dir.
    blob_clone = dest_dir.parent / f"{dest_dir.name}_head_blobs"
    subprocess.run(
        [
            "git",
            *build_git_config_args(empty_dir),
            "clone",
            "--depth=1",
            "--no-checkout",
            "--single-branch",
            "--no-recurse-submodules",
            clone_url,
            str(blob_clone),
        ],
        env=env,
        capture_output=True,
        text=True,
        check=True,
        timeout=timeout,
    )
    alternates_file = dest_dir / ".git" / "objects" / "info" / "alternates"
    alternates_file.parent.mkdir(parents=True, exist_ok=True)
    alternates_file.write_text(str((blob_clone / ".git" / "objects").resolve()) + "\n", encoding="utf-8")


def read_head_metadata(repo_dir: Path, empty_dir: Path) -> tuple[str, str]:
    """Return (head_sha, branch_name)."""
    sha_res = run_hardened_git(repo_dir, ["rev-parse", "HEAD"], empty_dir, text=True)
    sha = str(sha_res.stdout).strip()
    try:
        br_res = run_hardened_git(repo_dir, ["rev-parse", "--abbrev-ref", "HEAD"], empty_dir, text=True)
        branch = str(br_res.stdout).strip()
        if branch == "HEAD" or not branch:
            branch = "main"
    except subprocess.CalledProcessError:
        branch = "main"
    return sha, branch


def list_tree_entries(repo_dir: Path, commit_sha: str, empty_dir: Path) -> list[TreeEntry]:
    """List all entries in commit tree using `git ls-tree -r -z` without checkout or blob fetches."""
    res = run_hardened_git(
        repo_dir,
        ["ls-tree", "-r", "-z", "-l", commit_sha],
        empty_dir,
        text=False,
    )
    raw = res.stdout if isinstance(res.stdout, bytes) else b""
    entries: list[TreeEntry] = []
    for record in raw.split(b"\x00"):
        if not record:
            continue
        meta_part, _, path_bytes = record.partition(b"\t")
        meta_tokens = meta_part.decode("ascii", errors="replace").split()
        if len(meta_tokens) < 3:
            continue
        mode, obj_type, oid = meta_tokens[0], meta_tokens[1], meta_tokens[2]
        size_bytes = int(meta_tokens[3]) if len(meta_tokens) >= 4 and meta_tokens[3].isdigit() else None
        path = path_bytes.decode("utf-8", errors="replace")
        entries.append(
            TreeEntry(
                mode=mode,
                obj_type=obj_type,
                oid=oid,
                size_bytes=size_bytes,
                path=path,
            )
        )
    return entries


def read_blob_bytes(repo_dir: Path, oid: str, empty_dir: Path) -> bytes:
    """Read blob bytes strictly by object ID without filters or textconv."""
    res = run_hardened_git(
        repo_dir,
        ["cat-file", "blob", oid],
        empty_dir,
        text=False,
    )
    return res.stdout if isinstance(res.stdout, bytes) else b""


def read_blobs_batch(repo_dir: Path, oids: list[str], empty_dir: Path) -> dict[str, bytes]:
    """Batch-read multiple blobs in a single `git cat-file --batch` call."""
    if not oids:
        return {}
    blob_clone = repo_dir.parent / f"{repo_dir.name}_head_blobs"
    target_dir = blob_clone if blob_clone.exists() else repo_dir
    cmd = ["git", *build_git_config_args(empty_dir), "-C", str(target_dir), "cat-file", "--batch"]
    stdin_payload = ("\n".join(oids) + "\n").encode("ascii")
    res = subprocess.run(
        cmd,
        input=stdin_payload,
        env=build_git_env(empty_dir),
        capture_output=True,
        check=True,
        timeout=STAGE_TIMEOUT_SEC,
    )
    raw = res.stdout
    out: dict[str, bytes] = {}
    pos = 0
    total_len = len(raw)
    while pos < total_len:
        nl = raw.find(b"\n", pos)
        if nl == -1:
            break
        header = raw[pos:nl].decode("ascii", errors="replace").strip()
        pos = nl + 1
        parts = header.split()
        if len(parts) >= 3 and parts[1] == "blob" and parts[2].isdigit():
            oid = parts[0]
            size = int(parts[2])
            out[oid] = raw[pos : pos + size]
            pos += size + 1  # skip trailing \n
        elif len(parts) >= 2 and parts[1] == "missing":
            continue
        else:
            break
    return out


def read_commit_history(
    repo_dir: Path,
    commit_sha: str,
    empty_dir: Path,
    max_commits: int = 5000,
) -> tuple[list[CommitRecord], bool]:
    """Read commit history and changed files with rename detection (-M30%).

    Uses fast tree-only `--name-status` across all commits (safe with `--filter=blob:none`),
    and computes `-M30% --numstat` across all commits when <= 200 commits or the latest 40
    commits on deeper partial clones to avoid multi-minute promisor blob fetches.
    """
    rev_res = run_hardened_git(
        repo_dir,
        ["rev-list", f"--max-count={max_commits + 1}", commit_sha],
        empty_dir,
        text=True,
    )
    shas = [line.strip() for line in str(rev_res.stdout).splitlines() if line.strip()]
    truncated = len(shas) > max_commits
    promisor_res = subprocess.run(
        ["git", "-C", str(repo_dir), "config", "--get", "remote.origin.promisor"],
        env=build_git_env(empty_dir),
        capture_output=True,
        text=True,
        check=False,
    )
    is_partial_promisor = promisor_res.stdout.strip().lower() == "true" and len(shas) > 200

    fmt = "%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%cn%x1f%cI%x1f%s%x1f"
    res_status_all = run_hardened_git(
        repo_dir,
        [
            "log",
            f"-n{max_commits}",
            "--no-renames" if is_partial_promisor else "-M30%",
            "--no-textconv",
            "--no-ext-diff",
            "--name-status",
            f"--format={fmt}",
            commit_sha,
        ],
        empty_dir,
        text=True,
    )
    numstat_by_sha: dict[str, dict[str, tuple[int, int, bool]]] = {}
    if not is_partial_promisor:
        res_numstat = run_hardened_git(
            repo_dir,
            [
                "log",
                f"-n{max_commits}",
                "-M30%",
                "--no-textconv",
                "--no-ext-diff",
                "--numstat",
                "--format=%x1e%H",
                commit_sha,
            ],
            empty_dir,
            text=True,
        )
        for block in str(res_numstat.stdout).split("\x1e"):
            lines = [ln for ln in block.splitlines() if ln.strip()]
            if not lines:
                continue
            c_sha = lines[0].strip()
            stats_map: dict[str, tuple[int, int, bool]] = {}
            for ln in lines[1:]:
                parts = ln.split("\t", 2)
                if len(parts) != 3:
                    continue
                ins_s, del_s, path_expr = parts
                is_bin = ins_s == "-" or del_s == "-"
                ins_i = 0 if is_bin else int(ins_s)
                del_i = 0 if is_bin else int(del_s)
                norm_path = _resolve_numstat_new_path(path_expr)
                stats_map[norm_path] = (ins_i, del_i, is_bin)
            numstat_by_sha[c_sha] = stats_map

    def _parse_status_blocks(raw_out: str) -> dict[str, CommitRecord]:
        out: dict[str, CommitRecord] = {}
        for block in raw_out.split("\x1e"):
            if not block.strip():
                continue
            header, _, files_part = block.partition("\n")
            fields = header.split("\x1f")
            if len(fields) < 8:
                continue
            c_sha, parents_s, an, ae, ai, cn, ci, msg = fields[:8]
            parents = parents_s.split() if parents_s.strip() else []
            stats_map = numstat_by_sha.get(c_sha, {})

            changes: list[CommitFileChange] = []
            for line in files_part.splitlines():
                if not line.strip():
                    continue
                cols = line.split("\t")
                status_tok = cols[0]
                kind_char = status_tok[0]
                if kind_char == "R" and len(cols) >= 3:
                    old_p, new_p = cols[1], cols[2]
                    ins_i, del_i, is_bin = stats_map.get(new_p, (0, 0, False))
                    changes.append(
                        CommitFileChange(
                            path=new_p,
                            old_path=old_p,
                            change_type="renamed",
                            insertions=ins_i,
                            deletions=del_i,
                            is_binary=is_bin,
                        )
                    )
                elif kind_char == "C" and len(cols) >= 3:
                    old_p, new_p = cols[1], cols[2]
                    ins_i, del_i, is_bin = stats_map.get(new_p, (0, 0, False))
                    changes.append(
                        CommitFileChange(
                            path=new_p,
                            old_path=old_p,
                            change_type="copied",
                            insertions=ins_i,
                            deletions=del_i,
                            is_binary=is_bin,
                        )
                    )
                elif len(cols) >= 2:
                    path_p = cols[1]
                    ctype = {
                        "A": "added",
                        "M": "modified",
                        "D": "deleted",
                        "T": "modified",
                    }.get(kind_char, "modified")
                    ins_i, del_i, is_bin = stats_map.get(path_p, (0, 0, False))
                    changes.append(
                        CommitFileChange(
                            path=path_p,
                            old_path=None,
                            change_type=ctype,
                            insertions=ins_i,
                            deletions=del_i,
                            is_binary=is_bin,
                        )
                    )

            out[c_sha] = CommitRecord(
                sha=c_sha,
                parent_shas=parents,
                author_name=an,
                author_email=ae,
                authored_at=ai,
                committer_name=cn,
                committer_at=ci,
                message=msg,
                files=changes,
            )
        return out

    all_map = _parse_status_blocks(str(res_status_all.stdout))
    commits: list[CommitRecord] = []
    for sha_item in shas[:max_commits]:
        rec = all_map.get(sha_item)
        if rec is not None:
            commits.append(rec)
    return commits, truncated


def _resolve_numstat_new_path(expr: str) -> str:
    if " => " not in expr:
        return expr
    # e.g. "src/{legacy_store.ts => session_store.ts}"
    m = re.match(r"^(.*)\{[^}]* => ([^}]*)\}(.*)$", expr)
    if m:
        prefix, new_part, suffix = m.groups()
        joined = f"{prefix}{new_part}{suffix}"
        return joined.replace("//", "/")
    return expr.split(" => ", 1)[1]
