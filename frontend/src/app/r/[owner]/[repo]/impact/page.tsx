"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { use, useEffect, useState } from "react";

import { RepoShell } from "@/components/app/RepoShell";
import { EvidenceChip, type EdgeClass } from "@/components/ui/EvidenceChip";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, type EdgeItem, type RepositoryDetailResponse } from "@/lib/api";

interface DependantItem {
  node_id: string;
  node_type: string;
  label: string;
  path: string;
  line_start: number;
  edge_type: string;
  evidence_type: string;
  resolution_status: EdgeClass;
  hop: number;
}

interface ImpactPayload {
  commit_sha: string;
  target_type: string;
  target: string;
  depth: number;
  direct_dependants: DependantItem[];
  transitive_dependants: DependantItem[];
  test_candidates: Array<{
    test_path: string;
    confidence: number;
    resolution_status: EdgeClass;
    evidence_type: string;
    source_path: string;
    source_line_start: number;
  }>;
  recent_commits: Array<{
    sha: string;
    author_name: string;
    authored_at: string | null;
    message: string;
    path: string;
    change_type: string;
  }>;
  unresolved_edges: EdgeItem[];
  suggested_manual_checks: string[];
}

export default function ImpactPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const [repoDetail, setRepoDetail] = useState<RepositoryDetailResponse | null>(null);
  const [targetType, setTargetType] = useState<"file" | "symbol" | "diff">("file");
  const [target, setTarget] = useState("");
  const [depth, setDepth] = useState(2);
  const [result, setResult] = useState<ImpactPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { pushToast } = useToast();

  useEffect(() => {
    apiFetch<RepositoryDetailResponse>(`/api/repositories/by-name/${byNamePath}`)
      .then((d) => {
        setRepoDetail(d);
        const firstPath = d.overview.central_modules[0]?.path;
        if (firstPath) {
          setTarget((prev) => prev || firstPath);
        }
      })
      .catch(() => {});
  }, [byNamePath]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<ImpactPayload>(`/api/repositories/${slug}/impact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: targetType, target: target.trim(), depth }),
      });
      setResult(payload);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not run impact analysis.";
      setError(msg);
      pushToast(msg, "error");
    } finally {
      setLoading(false);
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
          <h1 className="h2-title">Change impact analysis</h1>
          <p style={{ color: "var(--dust)", maxWidth: "65ch", margin: "6px 0 0" }}>
            Inspect static direct and transitive dependants, heuristic test candidates, recent
            commits, and unresolved edges. Never computes a synthetic breakage percentage.
          </p>
        </div>

        <form
          onSubmit={handleRun}
          data-cursor-ignore="true"
          style={{ display: "grid", gap: "12px", maxWidth: "780px" }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <select
              aria-label="Target type"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as "file" | "symbol" | "diff")}
              style={{
                padding: "8px 12px",
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
                color: "var(--bone)",
              }}
            >
              <option value="file">File path</option>
              <option value="symbol">Symbol name</option>
              <option value="diff">Pasted unified diff</option>
            </select>

            <select
              aria-label="Traversal depth"
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              style={{
                padding: "8px 12px",
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
                color: "var(--bone)",
              }}
            >
              <option value={1}>Depth 1</option>
              <option value={2}>Depth 2</option>
              <option value={3}>Depth 3 (max)</option>
            </select>
          </div>

          {targetType === "diff" ? (
            <textarea
              rows={5}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Paste unified diff (e.g. +++ b/src/auth.py)"
              style={{
                padding: "10px 12px",
                fontSize: "16px",
                fontFamily: "var(--font-mono)",
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
              }}
            />
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder={targetType === "file" ? "src/auth.py" : "AuthService.verify_token"}
                aria-label="Target file or symbol"
                style={{
                  flex: "1 1 280px",
                  minHeight: "44px",
                  padding: "10px 12px",
                  fontSize: "16px",
                  fontFamily: "var(--font-mono)",
                  background: "var(--soil-1)",
                  border: "1px solid var(--line-strong)",
                  borderRadius: "var(--radius-control)",
                }}
              />
              <button type="submit" disabled={loading} className="ca-btn ca-btn-primary">
                {loading ? "Tracing..." : "Trace impact"}
              </button>
            </div>
          )}

          {targetType === "diff" ? (
            <div>
              <button type="submit" disabled={loading} className="ca-btn ca-btn-primary">
                {loading ? "Tracing..." : "Trace diff impact"}
              </button>
            </div>
          ) : null}
        </form>

        {error ? (
          <p className="ca-error-shake" role="alert" style={{ color: "var(--madder)" }}>
            {error}
          </p>
        ) : null}

        {result ? (
          <div key={`${result.target}-${result.depth}-${result.commit_sha}`} style={{ display: "grid", gap: "24px" }}>
            {/* Concentric Impact Rings: direct -> transitive -> tests (80ms apart) */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "24px",
                padding: "16px 20px",
                background: "var(--soil-1)",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius-data)",
              }}
            >
              <svg width="136" height="136" viewBox="0 0 136 136" aria-hidden="true">
                <motion.circle
                  cx="68"
                  cy="68"
                  r="58"
                  fill="none"
                  stroke="var(--ochre)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.85 }}
                  transition={{ duration: 0.32, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  style={{ transformOrigin: "68px 68px" }}
                />
                <motion.circle
                  cx="68"
                  cy="68"
                  r="40"
                  fill="none"
                  stroke="var(--dust)"
                  strokeWidth="1.5"
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.9 }}
                  transition={{ duration: 0.28, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                  style={{ transformOrigin: "68px 68px" }}
                />
                <motion.circle
                  cx="68"
                  cy="68"
                  r="22"
                  fill="rgba(111, 184, 164, 0.12)"
                  stroke="var(--verdigris)"
                  strokeWidth="1.8"
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.24, delay: 0, ease: [0.16, 1, 0.3, 1] }}
                  style={{ transformOrigin: "68px 68px" }}
                />
                <circle cx="68" cy="68" r="4.5" fill="var(--bone)" />
              </svg>
              <div style={{ display: "grid", gap: "6px", fontSize: "0.8125rem" }}>
                <motion.div
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: 0 }}
                  className="mono"
                  style={{ color: "var(--verdigris)" }}
                >
                  Ring 1 · Direct dependants: {result.direct_dependants.length}
                </motion.div>
                <motion.div
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: 0.08 }}
                  className="mono"
                  style={{ color: "var(--dust)" }}
                >
                  Ring 2 · Transitive dependants: {result.transitive_dependants.length}
                </motion.div>
                <motion.div
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: 0.16 }}
                  className="mono"
                  style={{ color: "var(--ochre)" }}
                >
                  Ring 3 · Test candidates: {result.test_candidates.length}
                </motion.div>
              </div>
            </div>

            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: 0, ease: [0.16, 1, 0.3, 1] }}
            >
              <h2 className="h3-title" style={{ marginBottom: "8px" }}>
                Direct dependants ({result.direct_dependants.length})
              </h2>
              {result.direct_dependants.length === 0 ? (
                <p style={{ color: "var(--silt)", margin: 0 }}>No direct static dependants found.</p>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {result.direct_dependants.map((d) => (
                    <EvidenceChip
                      key={`${d.node_id}-${d.line_start}`}
                      path={d.path}
                      lineStart={d.line_start}
                      evidenceType={`${d.edge_type} (${d.label})`}
                      edgeClass={d.resolution_status}
                    />
                  ))}
                </div>
              )}
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            >
              <h2 className="h3-title" style={{ marginBottom: "8px" }}>
                Transitive dependants ({result.transitive_dependants.length})
              </h2>
              {result.transitive_dependants.length === 0 ? (
                <p style={{ color: "var(--silt)", margin: 0 }}>No transitive dependants within depth {result.depth}.</p>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {result.transitive_dependants.map((d) => (
                    <EvidenceChip
                      key={`${d.node_id}-${d.line_start}-hop${d.hop}`}
                      path={d.path}
                      lineStart={d.line_start}
                      evidenceType={`hop ${d.hop} · ${d.edge_type}`}
                      edgeClass={d.resolution_status}
                    />
                  ))}
                </div>
              )}
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <h2 className="h3-title" style={{ marginBottom: "8px" }}>
                Test candidates ({result.test_candidates.length})
              </h2>
              {result.test_candidates.length === 0 ? (
                <p style={{ color: "var(--silt)", margin: 0 }}>No static test candidates linked.</p>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {result.test_candidates.map((t) => (
                    <EvidenceChip
                      key={t.test_path}
                      path={t.test_path}
                      lineStart={t.source_line_start}
                      evidenceType={`${t.evidence_type} · conf ${t.confidence.toFixed(2)}`}
                      edgeClass={t.resolution_status}
                    />
                  ))}
                </div>
              )}
            </motion.section>

            <section
              style={{
                border: "1px solid var(--madder)",
                background: "var(--soil-1)",
                padding: "16px",
                borderRadius: "var(--radius-data)",
              }}
            >
              <h2 className="h3-title" style={{ color: "var(--madder)", marginBottom: "8px" }}>
                What this cannot see ({result.unresolved_edges.length})
              </h2>
              {result.unresolved_edges.length === 0 ? (
                <p style={{ color: "var(--dust)", margin: 0, fontSize: "0.875rem" }}>
                  No unresolved dynamic edges were flagged inside the selected target itself, though
                  runtime reflection or dynamic dispatch elsewhere remains invisible to static parsing.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "8px" }}>
                  {result.unresolved_edges.map((u) => (
                    <div key={u.id}>
                      <EvidenceChip
                        path={u.source_path}
                        lineStart={u.source_line_start}
                        evidenceType={u.evidence_type}
                        edgeClass="unresolved"
                      />
                      {u.unresolved_reason ? (
                        <p style={{ margin: "4px 0 0", fontSize: "0.8125rem", color: "var(--dust)" }}>
                          {u.unresolved_reason}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h2 className="h3-title" style={{ marginBottom: "8px" }}>
                Recent commits &amp; suggested manual checks
              </h2>
              <ul style={{ margin: "0 0 12px", paddingLeft: "18px", color: "var(--dust)" }}>
                {result.suggested_manual_checks.map((chk) => (
                  <li key={chk}>{chk}</li>
                ))}
              </ul>
              {result.recent_commits.map((c) => (
                <div
                  key={`${c.sha}-${c.path}`}
                  className="mono"
                  style={{
                    padding: "8px 0",
                    borderTop: "1px solid var(--line)",
                    fontSize: "0.8125rem",
                  }}
                >
                  <Link
                    href={`${basePath}/history?commit=${encodeURIComponent(c.sha)}`}
                    style={{ color: "var(--ochre)", marginRight: "10px" }}
                  >
                    {c.sha.slice(0, 8)}
                  </Link>
                  <span style={{ color: "var(--bone)" }}>{c.message}</span>
                </div>
              ))}
            </section>
          </div>
        ) : null}
      </div>
    </RepoShell>
  );
}
