"""Verify the built frontend against an isolated local API and Git fixture."""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from commit_archaeology.db import resolve_db_uri
from commit_archaeology.indexer import index_local_repository

ROOT = Path(__file__).resolve().parent.parent


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def get_json(url: str) -> dict:
    with urllib.request.urlopen(url, timeout=10) as response:
        return json.load(response)


def wait_for(url: str) -> None:
    for _ in range(90):
        try:
            get_json(url)
            return
        except (OSError, urllib.error.URLError, ValueError):
            time.sleep(0.5)
    raise RuntimeError("Local staging service did not start")


def main() -> None:
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        db_url = resolve_db_uri(f"pgserver://{Path(tmp) / 'pg'}")
        report = index_local_repository(
            ROOT / "tests/fixtures/fixture_py_basic", db_url, canonical_name="test/fixture_py_basic"
        )
        api_port, web_port = free_port(), free_port()
        api = f"http://127.0.0.1:{api_port}"
        web = f"http://127.0.0.1:{web_port}"
        env = {**os.environ, "DATABASE_URL": db_url, "LLM_PROVIDER": "none", "API_ORIGIN": api}
        processes = []
        try:
            processes.append(subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "commit_archaeology.api.app:app", "--host", "127.0.0.1",
                 "--port", str(api_port)], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            ))
            wait_for(api + "/api/health")
            processes.append(subprocess.Popen(
                ["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", str(web_port)],
                cwd=ROOT / "frontend", env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            ))
            wait_for(web + "/api/health")
            detail = get_json(web + "/api/repositories/by-name/test/fixture_py_basic")
            intro = get_json(web + f"/api/repositories/{report.repository_id}/introduction")
            graph = get_json(web + f"/api/repositories/{report.repository_id}/architecture")
            assert detail["snapshot"]["commit_sha"] == report.commit_sha
            assert intro["repository_name"] and graph
            print(json.dumps({"staging": "passed", "snapshot": report.commit_sha,
                              "intro_source": intro["source_type"], "graph_keys": list(graph)}))
        finally:
            for process in reversed(processes):
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    main()
