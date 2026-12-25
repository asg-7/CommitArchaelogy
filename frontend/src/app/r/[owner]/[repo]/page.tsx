"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";

import { ArchitectureGraph } from "@/components/app/ArchitectureGraph";
import { OrbLoader } from "@/components/app/OrbLoader";
import { RepoShell } from "@/components/app/RepoShell";
import { RepositoryIntroduction } from "@/components/app/RepositoryIntroduction";
import {
  apiFetch,
  type ArchitectureResponse,
  type CommitItem,
  type RepositoryDetailResponse,
  type TreeFileItem,
} from "@/lib/api";

export default function RepositoryGraphHomePage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  const [detail, setDetail] = useState<RepositoryDetailResponse | null>(null);
  const [arch, setArch] = useState<ArchitectureResponse | null>(null);
  const [treeItems, setTreeItems] = useState<TreeFileItem[]>([]);
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [transitionDone, setTransitionDone] = useState(true);

  const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const handleTransitionComplete = useCallback(() => setTransitionDone(true), []);

  useEffect(() => {
    setTransitionDone(true);
  }, [byNamePath]);

  const loadRepo = useCallback(async () => {
    try {
      const res = await apiFetch<RepositoryDetailResponse>(`/api/repositories/by-name/${byNamePath}`);
      setDetail(res);
      setError(null);
      if (res.snapshot.status === "ready" || res.snapshot.status === "partial") {
        const sha = encodeURIComponent(res.snapshot.commit_sha);
        const archRes = await apiFetch<ArchitectureResponse>(
          `/api/repositories/by-name/${byNamePath}/architecture?sha=${sha}`
        );
        setArch(archRes);
        void apiFetch<{ items: TreeFileItem[] }>(
          `/api/repositories/by-name/${byNamePath}/tree?limit=500&sha=${sha}`
        ).then(r => setTreeItems(r.items || [])).catch(() => setTreeItems([]));
        void apiFetch<{ items: CommitItem[] }>(
          `/api/repositories/by-name/${byNamePath}/commits?limit=30&sha=${sha}`
        ).then(r => setCommits(r.items || [])).catch(() => setCommits([]));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load repository.");
    }
  }, [byNamePath]);

  useEffect(() => {
    loadRepo();
  }, [loadRepo]);

  const status = detail?.snapshot?.status;
  useEffect(() => {
    if (!status || status === "ready" || status === "partial" || status === "failed") return;
    const id = window.setInterval(loadRepo, 1400);
    return () => window.clearInterval(id);
  }, [status, loadRepo]);

  const handleRetry = async () => {
    if (!detail) return;
    setRetrying(true);
    setTransitionDone(false);
    try {
      await apiFetch(`/api/repositories/${encodeURIComponent(detail.repository.id)}/refresh`, {
        method: "POST",
      });
      await loadRepo();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetrying(false);
    }
  };

  if (error && !detail) {
    return (
      <RepoShell owner={owner} repo={repo} status="error">
        <div className="ca-container" style={{ paddingBlock: "48px", display: "grid", gap: "12px" }}>
          <h1 className="h2-title">Repository unavailable</h1>
          <p className="ca-error-shake" role="alert" style={{ color: "var(--madder)", maxWidth: "62ch", margin: 0 }}>
            {error}
          </p>
          <p style={{ color: "var(--silt)", fontSize: "0.875rem", margin: 0 }}>
            Checked <span className="mono">github.com/{owner}/{repo}</span>.
          </p>
          <div>
            <Link href="/" className="ca-btn ca-btn-secondary" style={{ marginTop: "6px" }}>
              Return to repository input
            </Link>
          </div>
        </div>
      </RepoShell>
    );
  }

  if (!detail) {
    return (
      <RepoShell owner={owner} repo={repo}>
        <div style={{ position: "relative", minHeight: "calc(100vh - 53px)" }}>
          <OrbLoader owner={owner} repo={repo} status="queued" />
        </div>
      </RepoShell>
    );
  }

  const snap = detail.snapshot;
  if (snap.status === "failed") {
    return (
      <RepoShell owner={owner} repo={repo} branch={snap.branch} commitSha={snap.commit_sha} status="failed">
        <div className="ca-container" style={{ paddingBlock: "48px", display: "grid", gap: "14px" }}>
          <h1 className="h2-title">Indexing failed</h1>
          <p style={{ color: "var(--madder)", maxWidth: "60ch", margin: 0 }}>
            {snap.error_message || "The repository could not be parsed into an architecture graph."}
          </p>
          <div style={{ display: "flex", gap: "10px" }}>
            <button type="button" onClick={handleRetry} disabled={retrying} className="ca-btn ca-btn-primary">
              {retrying ? "Retrying…" : "Retry indexing"}
            </button>
            <Link href="/" className="ca-btn ca-btn-secondary">
              Try another repository
            </Link>
          </div>
        </div>
      </RepoShell>
    );
  }

  const isIndexing = snap.status !== "ready" && snap.status !== "partial";
  if (isIndexing || !arch) {
    return (
      <RepoShell
        owner={owner}
        repo={repo}
        branch={snap.branch}
        commitSha={snap.commit_sha}
        status={snap.status}
      >
        <div style={{ position: "relative", minHeight: "calc(100vh - 53px)" }}>
          <OrbLoader
            owner={owner}
            repo={repo}
            status={snap.status}
            hasArch={Boolean(arch)}
            filesParsed={snap.files_parsed}
            symbolsCount={snap.symbols_count}
          />
        </div>
      </RepoShell>
    );
  }

  if (arch.components.length === 0) {
    return (
      <RepoShell
        owner={owner}
        repo={repo}
        branch={snap.branch}
        commitSha={snap.commit_sha}
        status="partial"
      >
        <div className="ca-container" style={{ paddingBlock: "48px", display: "grid", gap: "12px" }}>
          <h1 className="h2-title">No parseable source components found</h1>
          <p style={{ color: "var(--dust)", maxWidth: "62ch", margin: 0 }}>
            {snap.partial_reason ||
              "This snapshot did not produce parsed source components or dependency relationships."}
          </p>
          <div>
            <Link href="/" className="ca-btn ca-btn-secondary">
              Try another repository
            </Link>
          </div>
        </div>
      </RepoShell>
    );
  }

  return (
    <RepoShell
      owner={owner}
      repo={repo}
      branch={snap.branch}
      commitSha={snap.commit_sha}
      status={snap.status}
    >
      <div style={{ position: "relative", minHeight: "calc(100vh - 53px)" }}>
        <ArchitectureGraph
          owner={owner}
          repo={repo}
          data={arch}
          treeItems={treeItems}
          commits={commits}
        />
        {!transitionDone && (
          <OrbLoader
            owner={owner}
            repo={repo}
            status={snap.status}
            hasArch={true}
            filesParsed={snap.files_parsed}
            symbolsCount={snap.symbols_count}
            isExpanding={true}
            onTransitionComplete={handleTransitionComplete}
          />
        )}
      </div>
      <RepositoryIntroduction owner={owner} repo={repo} sha={snap.commit_sha} />
    </RepoShell>
  );
}
