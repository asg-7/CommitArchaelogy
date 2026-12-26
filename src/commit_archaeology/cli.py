"""CLI entrypoint for Commit Archaeology (`archaeology`)."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

import click

from commit_archaeology.config import get_settings
from commit_archaeology.db import purge_stale_snapshots
from commit_archaeology.indexer import index_local_repository


@click.group()
def main() -> None:
    """Commit Archaeology deterministic repository indexer & server CLI."""


@main.command("index")
@click.argument("path", type=click.Path(exists=True, file_okay=False, path_type=Path))
@click.option("--db", "db_url", default=None, help="PostgreSQL URL (or pgserver://dir)")
@click.option("--name", "canonical_name", default=None, help="Canonical repo name (e.g. github.com/owner/repo)")
@click.option("--demo", is_flag=True, help="Mark repository as a showcase demo repo")
@click.option("--json", "as_json", is_flag=True, help="Emit report as JSON")
def index_cmd(
    path: Path,
    db_url: str | None,
    canonical_name: str | None,
    demo: bool,
    as_json: bool,
) -> None:
    """Index a local Git repository deterministically without executing repo code."""
    settings = get_settings()
    target_db = db_url or settings.database_url
    report = index_local_repository(
        repo_path=path,
        db_url=target_db,
        canonical_name=canonical_name,
        is_demo=demo,
    )
    if as_json:
        click.echo(json.dumps(asdict(report), indent=2, default=str))
        return

    click.echo(f"Repository : {report.canonical_name} @ {report.commit_sha[:12]}")
    click.echo(f"Status     : {report.status}" + (f" ({report.partial_reason})" if report.partial_reason else ""))
    click.echo(
        f"Files      : total={report.files_total} parsed={report.files_parsed} "
        f"partial={report.files_partial} excluded={report.files_excluded}"
    )
    if report.exclusion_reasons:
        click.echo(f"Exclusions : {json.dumps(report.exclusion_reasons)}")
    click.echo(f"Symbols    : {report.symbols_count}")
    click.echo(f"Edges      : {report.edges_count} {json.dumps(report.edges_by_class)}")
    click.echo(f"Commits    : {report.commits_count}")
    click.echo(f"Timings ms : {json.dumps(report.stage_timings_ms)}")


@main.command("serve")
@click.option("--host", default="127.0.0.1")
@click.option("--port", default=8000, type=int)
def serve_cmd(host: str, port: int) -> None:
    """Start the FastAPI backend server."""
    import uvicorn

    uvicorn.run("commit_archaeology.api.app:app", host=host, port=port, reload=False)


@main.command("purge")
@click.option("--db", "db_url", default=None, help="PostgreSQL URL (or pgserver://dir)")
@click.option(
    "--retention-days",
    default=30,
    type=int,
    show_default=True,
    help="Delete non-demo repositories untouched for this many days",
)
@click.option("--json", "as_json", is_flag=True, help="Emit purge result as JSON")
def purge_cmd(db_url: str | None, retention_days: int, as_json: bool) -> None:
    """Purge stale non-demo repository snapshots past the retention window."""
    if retention_days < 0:
        raise click.BadParameter("must be non-negative", param_hint="--retention-days")
    settings = get_settings()
    target_db = db_url or settings.database_url
    deleted = purge_stale_snapshots(target_db, retention_days=retention_days)
    if as_json:
        click.echo(json.dumps({"deleted": deleted, "retention_days": retention_days}))
        return
    click.echo(f"Purged {deleted} stale repository snapshot(s) older than {retention_days} day(s).")


if __name__ == "__main__":
    main()
