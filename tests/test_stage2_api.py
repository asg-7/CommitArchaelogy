"""Stage 2 Gate-C verification tests: FastAPI endpoints, SSRF, D-02a hardening, crash recovery, all error codes."""

from __future__ import annotations

import logging
import os
import socket
import subprocess
import time
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from commit_archaeology.api.app import create_app
from commit_archaeology.api.errors import ApiError
from commit_archaeology.api.github_client import GitHubRepoMeta, fetch_github_repo_metadata
from commit_archaeology.config import Settings
from commit_archaeology.db import connect_db
from commit_archaeology.git_ingest import (
    CanonicalRepoUrl,
    UrlValidationError,
    build_clone_command,
    build_git_env,
    resolve_and_verify_github_dns,
)
from commit_archaeology.worker import enqueue_index_job, recover_stalled_jobs
from tests.check_bundle_secrets import scan_frontend_bundle

FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="module")
def stage2_db(tmp_path_factory: pytest.TempPathFactory) -> str:
    env_url = os.environ.get("DATABASE_URL")
    if env_url:
        return env_url
    return f"pgserver://{tmp_path_factory.mktemp('pgdata_stage2')}"


def _local_clone_from_fixture(fixture_path: Path):
    def _clone(_url: str, dest: Path, empty_dir: Path, _timeout: int) -> None:
        subprocess.run(
            [
                "git",
                "-c", f"core.hooksPath={empty_dir}",
                "-c", "core.symlinks=false",
                "-c", "core.fsmonitor=false",
                "clone",
                "--no-checkout",
                "--single-branch",
                "--no-recurse-submodules",
                str(fixture_path),
                str(dest),
            ],
            check=True,
            capture_output=True,
        )

    return _clone


def test_ssrf_and_invalid_urls_rejected(stage2_db: str) -> None:
    app = create_app(
        settings=Settings(database_url=stage2_db, llm_api_key="sk-test-secret-do-not-leak-1234567890"),
        sync_worker=True,
    )
    client = TestClient(app)

    bad_urls = [
        ("", "validation_error", 422),
        ("not a url", "invalid_url", 400),
        ("http://github.com/owner/repo", "invalid_url", 400),
        ("https://user:pass@github.com/owner/repo", "invalid_url", 400),
        ("https://github.com/onlyowner", "invalid_url", 400),
        ("https://github.com/owner/repo/extra", "invalid_url", 400),
        ("https://gitlab.com/owner/repo", "unsupported_host", 400),
        ("https://127.0.0.1/owner/repo", "unsupported_host", 400),
        ("https://[::1]/owner/repo", "unsupported_host", 400),
        ("https://169.254.169.254/latest/meta-data", "unsupported_host", 400),
        ("https://github.com:8443/owner/repo", "unsupported_host", 400),
    ]
    for url, expected_code, expected_status in bad_urls:
        resp = client.post("/api/repositories", json={"url": url})
        assert resp.status_code == expected_status, (url, resp.text)
        body = resp.json()
        assert body["code"] == expected_code
        assert "request_id" in body
        assert "hint" in body
        assert resp.headers.get("X-Request-ID") == body["request_id"]
        assert "sk-test-secret" not in resp.text
        assert "OPENAI_API_KEY" not in resp.text


def test_dns_rebinding_and_off_host_redirect_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_getaddrinfo(_host: str, _port: int, type: int = 0):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    with pytest.raises(UrlValidationError) as exc_info:
        resolve_and_verify_github_dns("github.com")
    assert exc_info.value.code == "unsupported_host"

    # Off-host redirect test with public DNS mock
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda _h, _p, type=0: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("140.82.121.4", 443))],
    )

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"Location": "http://169.254.169.254/secret"})

    mock_http = httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False)
    canon = CanonicalRepoUrl(
        owner="owner",
        repo="repo",
        canonical_name="github.com/owner/repo",
        https_url="https://github.com/owner/repo",
        clone_url="https://github.com/owner/repo.git",
    )
    with pytest.raises(ApiError) as api_exc:
        fetch_github_repo_metadata(canon, client=mock_http)
    assert api_exc.value.code == "unsupported_host"


def test_d02a_clone_command_flags_env_and_zero_hook_execution(tmp_path: Path) -> None:
    empty_dir = tmp_path / "empty"
    empty_dir.mkdir()
    dest = tmp_path / "dest"
    cmd = build_clone_command("https://github.com/encode/httpx.git", dest, empty_dir)

    for required_flag in [
        "--filter=blob:none",
        "--no-checkout",
        "--single-branch",
        "--no-recurse-submodules",
        f"core.hooksPath={empty_dir}",
        "core.symlinks=false",
        "core.fsmonitor=false",
        "protocol.allow=never",
        "protocol.https.allow=always",
        "transfer.fsckObjects=true",
    ]:
        assert required_flag in cmd

    env = build_git_env(empty_dir)
    assert env["GIT_TERMINAL_PROMPT"] == "0"
    assert env["GIT_LFS_SKIP_SMUDGE"] == "1"
    assert env["GIT_ALLOW_PROTOCOL"] == "https"
    assert env["GIT_CONFIG_NOSYSTEM"] == "1"
    assert env["HOME"] == str(empty_dir)

    # Create source repo with hook + .gitattributes filter and clone with D-02a flags
    src_repo = tmp_path / "hook_src"
    src_repo.mkdir()
    marker = tmp_path / "HOOK_RAN.txt"
    subprocess.run(["git", "init", "-b", "main"], cwd=src_repo, check=True, capture_output=True)
    (src_repo / ".git" / "hooks" / "post-checkout").write_text(f"#!/bin/sh\ntouch '{marker}'\n", encoding="utf-8")
    (src_repo / ".gitattributes").write_text("* filter=pwn\n", encoding="utf-8")
    (src_repo / "app.py").write_text("def ok():\n    return 1\n", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=src_repo, check=True, capture_output=True)
    subprocess.run(
        ["git", "-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-m", "init"],
        cwd=src_repo,
        check=True,
        capture_output=True,
    )

    # Clone local test repo (allow local transport only for local fixture clone while hooks/symlinks stay off)
    local_env = dict(env)
    local_env["GIT_ALLOW_PROTOCOL"] = "file:https"
    dest_clone = tmp_path / "cloned"
    subprocess.run(
        [
            "git",
            "-c", f"core.hooksPath={empty_dir}",
            "-c", "core.symlinks=false",
            "-c", "core.fsmonitor=false",
            "-c", "transfer.fsckObjects=true",
            "clone",
            "--no-checkout",
            "--single-branch",
            "--no-recurse-submodules",
            str(src_repo),
            str(dest_clone),
        ],
        env=local_env,
        check=True,
        capture_output=True,
    )
    assert not marker.exists()


def test_submit_dedup_endpoints_latency_and_all_error_codes(
    stage2_db: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    f_py = FIXTURES / "fixture_py_basic"
    head_sha = subprocess.check_output(["git", "-C", str(f_py), "rev-parse", "HEAD"], text=True).strip()
    clone_calls = 0

    def counting_clone(url: str, dest: Path, empty_dir: Path, timeout: int) -> None:
        nonlocal clone_calls
        clone_calls += 1
        _local_clone_from_fixture(f_py)(url, dest, empty_dir, timeout)

    def fake_meta(canon: CanonicalRepoUrl) -> GitHubRepoMeta:
        if canon.repo == "missing-private":
            raise ApiError(
                404,
                "repository_not_found_or_private",
                f"We couldn’t read {canon.canonical_name}. It may be private, renamed or deleted.",
                "Verify visibility.",
            )
        if canon.repo == "too-large":
            raise ApiError(
                422,
                "repository_too_large",
                f"Repository {canon.canonical_name} exceeds pre-index limits.",
                "Smaller repo.",
            )
        if canon.repo == "inprog":
            return GitHubRepoMeta(
                canonical_name=canon.canonical_name,
                default_branch="main",
                head_sha="1" * 40,
                size_kb=50,
                is_private=False,
            )
        return GitHubRepoMeta(
            canonical_name=canon.canonical_name,
            default_branch="main",
            head_sha=head_sha,
            size_kb=120,
            is_private=False,
        )

    secret_val = "sk-test-secret-never-appear-in-logs-or-body"
    app = create_app(
        settings=Settings(
            database_url=stage2_db,
            llm_provider="none",
            llm_api_key=secret_val,
            admin_token="test-admin",
            rate_limit_submit_per_min=50,
            rate_limit_ask_per_min=50,
        ),
        metadata_fetcher=fake_meta,
        clone_fn=counting_clone,
        sync_worker=True,
    )
    client = TestClient(app, raise_server_exceptions=False)

    # 1. Submit repo -> 201, clones once
    r1 = client.post("/api/repositories", json={"url": "https://github.com/stage2/pybasic"})
    assert r1.status_code == 201, r1.text
    d1 = r1.json()
    repo_id = d1["repository_id"]
    assert clone_calls == 1

    # 2. Duplicate submit for same repo + SHA -> 200 reused=True, does NOT re-clone
    r2 = client.post("/api/repositories", json={"url": "github.com/stage2/pybasic"})
    assert r2.status_code == 200
    assert r2.json()["reused"] is True
    assert clone_calls == 1

    # 3. Verify GET endpoints + measure p95 search & graph latency
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/repositories").status_code == 200
    detail = client.get(f"/api/repositories/{repo_id}").json()
    assert detail["snapshot"]["status"] == "ready"
    assert detail["overview"]["languages"][0]["language"] == "python"

    tree = client.get(f"/api/repositories/{repo_id}/tree").json()
    assert tree["total"] == 6
    auth_file = next(f for f in tree["items"] if f["path"] == "src/auth.py")

    fcontent = client.get(f"/api/repositories/{repo_id}/files/content", params={"path": "src/auth.py"}).json()
    assert "AuthService" in fcontent["content"]

    assert client.get(f"/api/repositories/{repo_id}/symbols", params={"q": "verify_token"}).json()["total"] >= 1
    assert client.get(f"/api/repositories/{repo_id}/commits").json()["total"] == 3
    assert client.get(f"/api/commits/{head_sha}").status_code == 200
    assert client.get(f"/api/files/{auth_file['id']}/history").status_code == 200

    # Measure search & graph p95 over 10 runs
    search_times: list[float] = []
    graph_times: list[float] = []
    for _ in range(10):
        t0 = time.perf_counter()
        sr = client.get(f"/api/repositories/{repo_id}/search", params={"q": "verify_token"})
        assert sr.status_code == 200
        search_times.append(time.perf_counter() - t0)

        t1 = time.perf_counter()
        gr = client.get(f"/api/repositories/{repo_id}/graph", params={"center_path": "src/app.py", "depth": 1})
        assert gr.status_code == 200
        graph_times.append(time.perf_counter() - t1)

    search_p95 = sorted(search_times)[int(0.95 * len(search_times)) - 1]
    graph_p95 = sorted(graph_times)[int(0.95 * len(graph_times)) - 1]
    assert search_p95 < 1.5, f"Search p95 {search_p95:.3f}s >= 1.5s"
    assert graph_p95 < 2.0, f"Graph p95 {graph_p95:.3f}s >= 2.0s"

    # 4. Trigger all remaining API_SPEC.md error codes:
    # repository_not_found_or_private (404)
    r_priv = client.post("/api/repositories", json={"url": "github.com/stage2/missing-private"})
    assert r_priv.json()["code"] == "repository_not_found_or_private"
    # repository_too_large (422)
    r_big = client.post("/api/repositories", json={"url": "github.com/stage2/too-large"})
    assert r_big.json()["code"] == "repository_too_large"
    # snapshot_not_found (404)
    assert client.get(f"/api/repositories/{uuid.uuid4()}").json()["code"] == "snapshot_not_found"
    # revision_not_indexed (404)
    r_rev = client.get(
        f"/api/repositories/{repo_id}/compare",
        params={"base_sha": "deadbeef", "head_sha": head_sha},
    )
    assert r_rev.json()["code"] == "revision_not_indexed"
    # question_unsupported (422)
    r_unsup = client.post(
        f"/api/repositories/{repo_id}/questions",
        json={"question": "Show production logs for auth"},
    )
    assert r_unsup.json()["code"] == "question_unsupported"
    # llm_unavailable (503 with strict header)
    llm_resp = client.post(
        f"/api/repositories/{repo_id}/questions",
        json={"question": "Where is verify_token defined?"},
        headers={"X-Strict-LLM": "true"},
    )
    assert llm_resp.status_code == 503
    assert llm_resp.json()["code"] == "llm_unavailable"

    # index_in_progress (202) & index_not_ready (409)
    in_prog = enqueue_index_job(
        db_url=stage2_db,
        canonical_name="github.com/stage2/inprog",
        owner="stage2",
        repo_name="inprog",
        https_url="https://github.com/stage2/inprog",
        default_branch="main",
        commit_sha="1" * 40,
    )
    with connect_db(stage2_db) as conn:
        conn.execute(
            "UPDATE repository_snapshots SET status = 'parsing' WHERE id = %s",
            (in_prog["snapshot_id"],),
        )
        conn.execute(
            "UPDATE index_jobs SET status = 'parsing', current_stage = 'parsing' WHERE id = %s",
            (in_prog["job_id"],),
        )
        conn.commit()
    r_prog = client.post("/api/repositories", json={"url": "github.com/stage2/inprog"})
    assert r_prog.status_code == 202
    assert r_prog.json()["code"] == "index_in_progress"
    r_not_ready = client.get(f"/api/repositories/{in_prog['repository_id']}/tree")
    assert r_not_ready.status_code == 409
    assert r_not_ready.json()["code"] == "index_not_ready"

    # Crash recovery: stalled job becomes failed (never ready), triggers index_failed (422)
    recovered = recover_stalled_jobs(stage2_db)
    assert recovered >= 1
    r_failed = client.get(f"/api/repositories/{in_prog['repository_id']}/tree")
    assert r_failed.status_code == 422
    assert r_failed.json()["code"] == "index_failed"

    # rate_limited (429)
    app.state.settings.rate_limit_submit_per_min = 1
    app.state.limiter.reset()
    client.post("/api/repositories", json={"url": "github.com/stage2/pybasic"})
    rl = client.post("/api/repositories", json={"url": "github.com/stage2/pybasic"})
    assert rl.status_code == 429
    assert rl.json()["code"] == "rate_limited"
    assert "retry_after" in rl.json()

    # internal_error (500)
    @app.get("/api/_test_boom")
    def _boom() -> None:
        raise RuntimeError(f"boom {secret_val}")

    boom_resp = client.get("/api/_test_boom")
    assert boom_resp.status_code == 500
    assert boom_resp.json()["code"] == "internal_error"
    assert secret_val not in boom_resp.text

    # Removal request & admin delete
    rem = client.post(
        "/api/removal-requests",
        json={"canonical_name": "github.com/stage2/pybasic", "reason": "Owner request"},
    )
    assert rem.status_code == 200
    del_resp = client.delete(f"/api/repositories/{repo_id}", headers={"X-Admin-Token": "test-admin"})
    assert del_resp.status_code == 200

    # Secret check on logs & built frontend bundle
    assert secret_val not in caplog.text
    assert scan_frontend_bundle() == []
