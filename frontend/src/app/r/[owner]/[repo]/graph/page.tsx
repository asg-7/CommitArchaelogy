"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";

import { GraphView } from "@/components/app/GraphView";
import { RepoShell } from "@/components/app/RepoShell";
import { apiFetch, type EdgeItem, type GraphNodeItem } from "@/lib/api";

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

  const [graph, setGraph] = useState<GraphApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  useEffect(() => {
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
  }, [slug, depth, centerId, centerPath, edgeClass, directory]);

  const updateParams = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.push(`${basePath}/graph?${next.toString()}`);
  };

  return (
    <RepoShell owner={owner} repo={repo} commitSha={graph?.commit_sha} status={error ? "error" : "ready"}>
      <div className="ca-container" style={{ paddingBlock: "28px 64px", display: "grid", gap: "18px" }}>
        <div>
          <h1 className="h2-title">Focused dependency neighbourhood</h1>
          <p style={{ color: "var(--dust)", margin: "6px 0 0", fontSize: "0.9375rem" }}>
            Bounded to depth 1–3 around a selected node so large repositories never collapse into an unreadable hairball.
          </p>
        </div>

        {error ? (
          <p style={{ color: "var(--madder)" }}>{error}</p>
        ) : graph ? (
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
        ) : (
          <div className="ca-skeleton" style={{ height: "420px" }} />
        )}
      </div>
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
