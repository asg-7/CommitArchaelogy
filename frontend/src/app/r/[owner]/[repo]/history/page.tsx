"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";

import { CommitDrawer } from "@/components/app/CommitDrawer";
import { RepoShell } from "@/components/app/RepoShell";
import { StrataTimeline } from "@/components/app/StrataTimeline";
import { apiFetch, type CommitItem, type RepositoryDetailResponse } from "@/lib/api";

interface ComparePayload {
  base_sha: string;
  head_sha: string;
  files_added: string[];
  files_removed: string[];
  files_changed: string[];
  symbols_added: Array<{ path: string; qualified_name: string; kind: string }>;
  symbols_removed: Array<{ path: string; qualified_name: string; kind: string }>;
}

function HistoryPageInner({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedCommit = searchParams.get("commit");

  const [repoDetail, setRepoDetail] = useState<RepositoryDetailResponse | null>(null);
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [authorFilter, setAuthorFilter] = useState(searchParams.get("author") || "");
  const [pathFilter, setPathFilter] = useState(searchParams.get("path") || "");
  const [sinceFilter, setSinceFilter] = useState(searchParams.get("since") || "");
  const [baseSha, setBaseSha] = useState("");
  const [headSha, setHeadSha] = useState("");
  const [compareResult, setCompareResult] = useState<ComparePayload | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  useEffect(() => {
    apiFetch<RepositoryDetailResponse>(`/api/repositories/by-name/${byNamePath}`)
      .then((d) => {
        setRepoDetail(d);
        setHeadSha((prev) => prev || d.snapshot.commit_sha);
      })
      .catch(() => {});
  }, [byNamePath]);

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: "150" });
    if (authorFilter) qs.set("author", authorFilter);
    if (pathFilter) qs.set("path", pathFilter);
    if (sinceFilter) qs.set("since", sinceFilter);

    apiFetch<{ items: CommitItem[] }>(`/api/repositories/${slug}/commits?${qs.toString()}`)
      .then((res) => setCommits(res.items))
      .finally(() => setLoading(false));
  }, [slug, authorFilter, pathFilter, sinceFilter]);

  const openCommit = (sha: string) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("commit", sha);
    router.push(`${basePath}/history?${next.toString()}`);
  };

  const closeCommit = () => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("commit");
    router.push(`${basePath}/history?${next.toString()}`);
  };

  const handleCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompareError(null);
    setCompareResult(null);
    try {
      const res = await apiFetch<ComparePayload>(
        `/api/repositories/${slug}/compare?base_sha=${encodeURIComponent(baseSha.trim())}&head_sha=${encodeURIComponent(headSha.trim())}`
      );
      setCompareResult(res);
    } catch (err: unknown) {
      setCompareError(
        err instanceof Error
          ? err.message
          : "Only revisions that were actually indexed can be compared."
      );
    }
  };

  return (
    <RepoShell
      owner={owner}
      repo={repo}
      commitSha={repoDetail?.snapshot.commit_sha}
      status={repoDetail?.snapshot.status}
    >
      <div className="ca-container" style={{ paddingBlock: "28px 72px", display: "grid", gap: "28px" }}>
        <div>
          <h1 className="h2-title">Strata timeline &amp; commit history</h1>
          <p style={{ color: "var(--dust)", margin: "6px 0 0" }}>
            Click a directory to split its layers, or click any commit tick to open changed files, renames, and linked symbols.
          </p>
        </div>

        {/* Filters */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }} data-cursor-ignore="true">
          <input
            type="text"
            value={authorFilter}
            onChange={(e) => setAuthorFilter(e.target.value)}
            placeholder="Filter author..."
            aria-label="Filter commits by author"
            style={{
              padding: "8px 12px",
              fontSize: "16px",
              background: "var(--soil-1)",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-control)",
              color: "var(--bone)",
            }}
          />
          <input
            type="text"
            value={pathFilter}
            onChange={(e) => setPathFilter(e.target.value)}
            placeholder="Filter path (e.g. src/)"
            aria-label="Filter commits by path"
            style={{
              padding: "8px 12px",
              fontSize: "16px",
              fontFamily: "var(--font-mono)",
              background: "var(--soil-1)",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-control)",
              color: "var(--bone)",
            }}
          />
          <input
            type="date"
            value={sinceFilter}
            onChange={(e) => setSinceFilter(e.target.value)}
            aria-label="Commits since date"
            style={{
              padding: "8px 12px",
              fontSize: "16px",
              background: "var(--soil-1)",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-control)",
              color: "var(--bone)",
            }}
          />
        </div>

        {loading ? (
          <div className="ca-skeleton" style={{ height: "260px" }} />
        ) : (
          <StrataTimeline
            commits={commits}
            selectedSha={selectedCommit}
            onSelectCommit={openCommit}
          />
        )}

        {/* Compare Indexed Revisions (SC-06) */}
        <section
          style={{
            borderTop: "1px solid var(--line)",
            paddingTop: "24px",
            display: "grid",
            gap: "12px",
          }}
        >
          <h2 className="h3-title">Compare two indexed revisions</h2>
          <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--silt)" }}>
            Only revisions that have an indexed snapshot can be compared; unindexed SHAs return history only.
          </p>
          <form
            onSubmit={handleCompare}
            style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}
            data-cursor-ignore="true"
          >
            <input
              type="text"
              value={baseSha}
              onChange={(e) => setBaseSha(e.target.value)}
              placeholder="Base SHA (indexed)"
              aria-label="Base indexed SHA"
              style={{
                padding: "8px 12px",
                fontSize: "16px",
                fontFamily: "var(--font-mono)",
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
              }}
            />
            <input
              type="text"
              value={headSha}
              onChange={(e) => setHeadSha(e.target.value)}
              placeholder="Head SHA (indexed)"
              aria-label="Head indexed SHA"
              style={{
                padding: "8px 12px",
                fontSize: "16px",
                fontFamily: "var(--font-mono)",
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
              }}
            />
            <button type="submit" className="ca-btn ca-btn-secondary">
              Compare snapshots
            </button>
          </form>

          {compareError ? (
            <p role="alert" style={{ color: "var(--madder)", margin: 0, fontSize: "0.875rem" }}>
              {compareError}
            </p>
          ) : null}

          {compareResult ? (
            <div
              style={{
                padding: "16px",
                border: "1px solid var(--line)",
                background: "var(--soil-1)",
                borderRadius: "var(--radius-data)",
                display: "grid",
                gap: "8px",
                fontSize: "0.8125rem",
              }}
            >
              <div className="mono">
                Added files: {compareResult.files_added.length} · Removed:{" "}
                {compareResult.files_removed.length} · Changed: {compareResult.files_changed.length}
              </div>
              <div className="mono" style={{ color: "var(--verdigris)" }}>
                Symbols added: {compareResult.symbols_added.length} · Symbols removed:{" "}
                {compareResult.symbols_removed.length}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {repoDetail ? (
        <CommitDrawer
          commitSha={selectedCommit}
          repositoryId={repoDetail.repository.id}
          owner={owner}
          repo={repo}
          onClose={closeCommit}
        />
      ) : null}
    </RepoShell>
  );
}

export default function HistoryPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  return (
    <Suspense fallback={<div className="ca-container" style={{ paddingBlock: "48px" }}>Loading history...</div>}>
      <HistoryPageInner owner={owner} repo={repo} />
    </Suspense>
  );
}
