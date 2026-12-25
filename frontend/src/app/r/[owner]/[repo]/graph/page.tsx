"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";

import { ArchitectureGraph } from "@/components/app/ArchitectureGraph";
import { GraphView } from "@/components/app/GraphView";
import { RepoShell } from "@/components/app/RepoShell";
import { apiFetch, type ArchitectureResponse, type CommitItem, type EdgeItem, type GraphNodeItem, type TreeFileItem } from "@/lib/api";

interface GraphApiResponse {
  snapshot_id: string;
  commit_sha: string;
  center_node_id: string;
  depth: number;
  truncated_count: number;
  nodes: GraphNodeItem[];
  edges: EdgeItem[];
}

function GraphPageInner({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const centerId = searchParams.get("center") || "";
  const centerPath = searchParams.get("center_path") || "";
  const depth = Math.min(3, Math.max(1, Number(searchParams.get("depth") || "1")));
  const edgeClass = searchParams.get("edge_class") || "";
  const directory = searchParams.get("directory") || "";
  const focusedMode = Boolean(centerId || centerPath);

  const [arch, setArch] = useState<ArchitectureResponse | null>(null);
  const [treeItems, setTreeItems] = useState<TreeFileItem[]>([]);
  const [commits, setCommits] = useState<CommitItem[]>([]);
  const [graph, setGraph] = useState<GraphApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  useEffect(() => {
    if (!focusedMode) {
      Promise.all([
        apiFetch<ArchitectureResponse>(`/api/repositories/${slug}/architecture`),
        apiFetch<{ items: TreeFileItem[] }>(`/api/repositories/${slug}/tree?limit=500`).catch(
          () => ({ items: [] as TreeFileItem[] })
        ),
        apiFetch<{ items: CommitItem[] }>(`/api/repositories/${slug}/commits?limit=30`).catch(
          () => ({ items: [] as CommitItem[] })
        ),
      ])
        .then(([archRes, treeRes, commitsRes]) => {
          setArch(archRes);
          setTreeItems(treeRes.items || []);
          setCommits(commitsRes.items || []);
          setError(null);
        })
        .catch((err: Error) => setError(err.message));
      return;
    }

    const qs = new URLSearchParams();
    qs.set("depth", String(depth));
    if (centerId) qs.set("center_id", centerId);
    if (centerPath) qs.set("center_path", centerPath);
    if (edgeClass) qs.set("edge_class", edgeClass);
    if (directory) qs.set("directory", directory);

    apiFetch<GraphApiResponse>(`/api/repositories/${slug}/graph?${qs.toString()}`)
      .then((res) => {
        setGraph(res);
        setError(null);
      })
      .catch((err: Error) => setError(err.message));
  }, [slug, focusedMode, depth, centerId, centerPath, edgeClass, directory]);

  const updateParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.push(`${basePath}/graph?${next.toString()}`);
  };

  return (
    <RepoShell
      owner={owner}
      repo={repo}
      commitSha={arch?.commit_sha || graph?.commit_sha}
      status={error ? "error" : "ready"}
    >
      {error ? (
        <div className="ca-container" style={{ paddingBlock: "22px 64px" }}>
          <p className="ca-error-shake" role="alert" style={{ color: "var(--madder)" }}>
            {error}
          </p>
        </div>
      ) : focusedMode && graph ? (
        <div className="ca-container" style={{ paddingBlock: "22px 64px", display: "grid", gap: "18px" }}>
          <GraphView
            owner={owner}
            repo={repo}
            centerNodeId={graph.center_node_id}
            depth={graph.depth}
            truncatedCount={graph.truncated_count}
            nodes={graph.nodes}
            edges={graph.edges}
            edgeClassFilter={edgeClass}
            directoryFilter={directory}
            onChangeDepth={(d) => updateParams({ depth: String(d) })}
            onRecenter={(nid) => updateParams({ center: nid, center_path: "" })}
            onChangeEdgeClass={(cls) => updateParams({ edge_class: cls })}
            onChangeDirectory={(dir) => updateParams({ directory: dir })}
          />
        </div>
      ) : arch ? (
        <ArchitectureGraph owner={owner} repo={repo} data={arch} treeItems={treeItems} commits={commits} />
      ) : (
        <div className="ca-container" style={{ paddingBlock: "22px 64px" }}>
          <div className="ca-skeleton" style={{ height: "480px" }} />
        </div>
      )}
    </RepoShell>
  );
}

export default function GraphPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  return (
    <Suspense fallback={<div className="ca-container" style={{ paddingBlock: "48px" }}>Loading graph...</div>}>
      <GraphPageInner owner={owner} repo={repo} />
    </Suspense>
  );
}
