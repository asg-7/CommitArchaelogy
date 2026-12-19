"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";

import { RepoShell } from "@/components/app/RepoShell";
import { apiFetch, type RepositoryDetailResponse } from "@/lib/api";

const STAGES = [
  { key: "queued", label: "Queued", timingKey: null },
  { key: "fetching", label: "Fetching", timingKey: "fetching_ms" },
  { key: "parsing", label: "Parsing", timingKey: "parsing_ms" },
  { key: "graphing", label: "Graphing", timingKey: "graphing_ms" },
  { key: "ready", label: "Ready", timingKey: null },
];

const STAGE_ORDER = ["queued", "fetching", "parsing", "graphing", "embedding", "ready", "partial"];

export default function RepoOverviewOrProgressPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  const [data, setData] = useState<RepositoryDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const fetchDetail = useCallback(async () => {
    try {
      const res = await apiFetch<RepositoryDetailResponse>(
        `/api/repositories/by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
      );
      setData(res);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load repository.");
    }
  }, [owner, repo]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  const status = data?.snapshot?.status;
  useEffect(() => {
    if (!status || status === "ready" || status === "partial" || status === "failed") return;
    const id = window.setInterval(fetchDetail, 1200);
    return () => window.clearInterval(id);
  }, [status, fetchDetail]);

  const handleRetry = async () => {
    if (!data) return;
    setRetrying(true);
    try {
      await apiFetch(`/api/repositories/${encodeURIComponent(data.repository.id)}/refresh`, {
        method: "POST",
      });
      await fetchDetail();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetrying(false);
    }
  };

  if (error && !data) {
    return (
      <RepoShell owner={owner} repo={repo}>
        <div className="ca-container" style={{ paddingBlock: "48px" }}>
          <h1 className="h2-title" style={{ marginBottom: "12px" }}>
            Repository unavailable
          </h1>
          <p style={{ color: "var(--dust)", maxWidth: "60ch" }}>{error}</p>
          <p style={{ color: "var(--silt)", fontSize: "0.875rem" }}>
            Checked <span className="mono">github.com/{owner}/{repo}</span>. Only public GitHub
            repositories can be indexed.
          </p>
          <Link href="/" className="ca-btn ca-btn-secondary" style={{ marginTop: "12px" }}>
            Return to repository input
          </Link>
        </div>
      </RepoShell>
    );
  }

  if (!data) {
    return (
      <RepoShell owner={owner} repo={repo}>
        <div className="ca-container" style={{ paddingBlock: "48px", display: "grid", gap: "16px" }}>
          <div className="ca-skeleton" style={{ height: "48px", maxWidth: "420px" }} />
          <div className="ca-skeleton" style={{ height: "160px" }} />
        </div>
      </RepoShell>
    );
  }

  const snap = data.snapshot;
  const isWorking = snap.status !== "ready" && snap.status !== "partial";

  if (isWorking) {
    const curIdx = STAGE_ORDER.indexOf(snap.status);
    const counters = snap.job_counters || {};
    return (
      <RepoShell owner={owner} repo={repo} commitSha={snap.commit_sha} status={snap.status}>
        <div
          className="ca-container"
          style={{
            paddingBlock: "48px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "40px",
          }}
        >
          <div>
            <h1 className="display-l" style={{ marginBottom: "16px" }}>
              {owner}/{repo}
            </h1>
            <p className="mono" style={{ color: "var(--silt)", fontSize: "0.875rem", marginBottom: "24px" }}>
              Target commit {snap.commit_sha}
            </p>

            <div aria-live="polite" style={{ marginBottom: "16px", color: "var(--dust)" }}>
              Current stage: <span className="mono">{snap.status}</span>
            </div>

            {/* CP-09 StageList */}
            <ol style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {STAGES.map((st, idx) => {
                const stIdx = STAGE_ORDER.indexOf(st.key);
                const done = snap.status !== "failed" && curIdx > stIdx;
                const active = snap.status === st.key;
                const ms = st.timingKey ? snap.stage_timings?.[st.timingKey] : undefined;
                return (
                  <li
                    key={st.key}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "12px 0",
                      borderTop: "1px solid var(--line)",
                      color: active ? "var(--bone)" : done ? "var(--verdigris)" : "var(--silt)",
                    }}
                  >
                    <span>
                      {idx + 1}. {st.label}
                    </span>
                    <span className="mono" style={{ fontSize: "0.8125rem" }}>
                      {ms !== undefined ? `${ms} ms` : active ? "running" : done ? "done" : "pending"}
                    </span>
                  </li>
                );
              })}
            </ol>

            {snap.status === "failed" ? (
              <div
                role="alert"
                style={{
                  marginTop: "24px",
                  padding: "16px",
                  border: "1px solid var(--madder)",
                  borderRadius: "var(--radius-data)",
                  background: "var(--soil-1)",
                }}
              >
                <p style={{ margin: "0 0 8px", color: "var(--madder)", fontWeight: 600 }}>
                  Indexing failed at stage “{snap.error_stage || "unknown"}”
                </p>
                <p className="mono" style={{ margin: "0 0 12px", fontSize: "0.8125rem", color: "var(--dust)" }}>
                  {snap.error_code || "index_failed"}: {snap.error_message || "Worker stopped."}
                </p>
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={retrying}
                  className="ca-btn ca-btn-primary"
                >
                  {retrying ? "Retrying..." : "Retry"}
                </button>
              </div>
            ) : null}
          </div>

          <div
            style={{
              background: "var(--soil-1)",
              border: "1px solid var(--line)",
              padding: "24px",
              borderRadius: "var(--radius-data)",
              alignSelf: "start",
            }}
          >
            <h2 className="h3-title" style={{ marginBottom: "16px" }}>
              Measured counters
            </h2>
            <dl style={{ margin: 0, display: "grid", gap: "12px" }}>
              {[
                ["Files discovered", counters.files_total ?? snap.files_total],
                ["Files parsed", counters.files_parsed ?? snap.files_parsed],
                ["Files excluded", counters.files_excluded ?? snap.files_excluded],
                ["Symbols extracted", counters.symbols_count ?? snap.symbols_count],
                ["Commits read", counters.commits_read ?? snap.commits_count],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    paddingBottom: "8px",
                    borderBottom: "1px solid var(--line)",
                  }}
                >
                  <dt style={{ color: "var(--dust)" }}>{label}</dt>
                  <dd className="mono" style={{ margin: 0, color: "var(--bone)" }}>
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </RepoShell>
    );
  }

  // SC-02 Overview (ready or partial)
  const langs = data.overview.languages;
  const primaryLangs = langs.slice(0, 3).map((l) => l.language).join(", ") || "text";
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  return (
    <RepoShell owner={owner} repo={repo} commitSha={snap.commit_sha} status={snap.status}>
      <div className="ca-container" style={{ paddingBlock: "36px 72px", display: "grid", gap: "40px" }}>
        {/* Factual summary & actions */}
        <section style={{ borderBottom: "1px solid var(--line)", paddingBottom: "28px" }}>
          <p style={{ fontSize: "1.125rem", color: "var(--bone)", maxWidth: "74ch", margin: "0 0 16px" }}>
            Indexed <span className="mono">{snap.files_parsed + snap.files_partial}</span> source files (
            {primaryLangs}), <span className="mono">{snap.symbols_count}</span> symbols,{" "}
            <span className="mono">{snap.edges_count}</span> dependency edges, and{" "}
            <span className="mono">{snap.commits_count}</span> commits at revision{" "}
            <span className="mono">{snap.commit_sha.slice(0, 12)}</span>.
          </p>

          {snap.status === "partial" && snap.partial_reason ? (
            <p
              role="status"
              style={{
                padding: "10px 14px",
                border: "1px solid var(--ochre)",
                borderRadius: "var(--radius-data)",
                background: "var(--soil-1)",
                color: "var(--ochre)",
                fontSize: "0.875rem",
                margin: "0 0 16px",
              }}
            >
              Partial snapshot: {snap.partial_reason}
            </p>
          ) : null}

          <div style={{ display: "flex", flexWrap: "wrap", gap: "18px", alignItems: "center" }}>
            <Link
              href={`${basePath}/explore`}
              style={{ color: "var(--verdigris)", textDecoration: "underline", fontWeight: 500 }}
            >
              Explore the files
            </Link>
            <Link
              href={`${basePath}/ask`}
              style={{ color: "var(--bone)", textDecoration: "underline", fontWeight: 500 }}
            >
              Ask a question
            </Link>
            <span className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
              Stage timings: fetch {snap.stage_timings?.fetching_ms ?? 0}ms · parse{" "}
              {snap.stage_timings?.parsing_ms ?? 0}ms · graph {snap.stage_timings?.graphing_ms ?? 0}ms
            </span>
          </div>
        </section>

        {/* Single proportional language line (no donut, no cards) */}
        <section>
          <h2 className="h3-title" style={{ marginBottom: "12px" }}>
            Language share by indexed lines
          </h2>
          <div
            role="img"
            aria-label={`Language breakdown: ${langs
              .map((l) => `${l.language} ${Math.round(l.share * 100)}%`)
              .join(", ")}`}
            style={{
              display: "flex",
              height: "10px",
              width: "100%",
              background: "var(--soil-2)",
              borderRadius: "var(--radius-data)",
              overflow: "hidden",
              gap: "2px",
            }}
          >
            {langs.map((l, idx) => {
              const colors = ["var(--verdigris)", "var(--ochre)", "var(--dust)", "var(--silt)"];
              return (
                <div
                  key={l.language}
                  style={{
                    width: `${Math.max(2, l.share * 100)}%`,
                    background: colors[idx % colors.length],
                  }}
                />
              );
            })}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "18px", marginTop: "10px", fontSize: "0.8125rem" }}>
            {langs.map((l) => (
              <span key={l.language} className="mono" style={{ color: "var(--dust)" }}>
                {l.language}: {(l.share * 100).toFixed(1)}% ({l.files} files, {l.lines} lines)
              </span>
            ))}
          </div>
        </section>

        {/* Ranked central modules & recently changed paths */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: "32px",
          }}
        >
          <section>
            <h2 className="h3-title" style={{ marginBottom: "6px" }}>
              Central modules
            </h2>
            <p style={{ fontSize: "0.8125rem", color: "var(--silt)", margin: "0 0 12px" }}>
              Ranked by in-degree + out-degree across static import and call edges.
            </p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--line-strong)", color: "var(--silt)", textAlign: "left" }}>
                    <th style={{ padding: "8px 0" }}>Path</th>
                    <th style={{ padding: "8px 8px" }}>In</th>
                    <th style={{ padding: "8px 0" }}>Out</th>
                  </tr>
                </thead>
                <tbody>
                  {data.overview.central_modules.map((m) => (
                    <tr key={m.node_id} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "9px 0" }}>
                        <Link
                          href={`${basePath}/explore?file=${encodeURIComponent(m.path)}`}
                          className="mono"
                          style={{ color: "var(--bone)", textDecoration: "none" }}
                        >
                          {m.path}
                        </Link>
                      </td>
                      <td className="mono" style={{ padding: "9px 8px", color: "var(--verdigris)" }}>
                        {m.in_degree}
                      </td>
                      <td className="mono" style={{ padding: "9px 0", color: "var(--dust)" }}>
                        {m.out_degree}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="h3-title" style={{ marginBottom: "6px" }}>
              Recently changed paths
            </h2>
            <p style={{ fontSize: "0.8125rem", color: "var(--silt)", margin: "0 0 12px" }}>
              Most recent Git commit timestamps across indexed history.
            </p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--line-strong)", color: "var(--silt)", textAlign: "left" }}>
                    <th style={{ padding: "8px 0" }}>Path</th>
                    <th style={{ padding: "8px 8px" }}>Commits</th>
                    <th style={{ padding: "8px 0" }}>Last authored</th>
                  </tr>
                </thead>
                <tbody>
                  {data.overview.recently_changed.map((rc) => (
                    <tr key={rc.path} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "9px 0" }}>
                        <Link
                          href={`${basePath}/explore?file=${encodeURIComponent(rc.path)}`}
                          className="mono"
                          style={{ color: "var(--bone)", textDecoration: "none" }}
                        >
                          {rc.path}
                        </Link>
                      </td>
                      <td className="mono" style={{ padding: "9px 8px", color: "var(--ochre)" }}>
                        {rc.commits_in_window}
                      </td>
                      <td className="mono" style={{ padding: "9px 0", color: "var(--silt)" }}>
                        {rc.last_authored_at ? rc.last_authored_at.slice(0, 10) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Limitations notice */}
        <footer
          style={{
            borderTop: "1px solid var(--line)",
            paddingTop: "18px",
            fontSize: "0.8125rem",
            color: "var(--silt)",
          }}
        >
          Static extraction only — repository code is never executed, and dynamic imports or runtime
          bindings appear as unresolved edges.{" "}
          <Link href="/limits" style={{ color: "var(--dust)" }}>
            Read full limitations
          </Link>
          .
        </footer>
      </div>
    </RepoShell>
  );
}
