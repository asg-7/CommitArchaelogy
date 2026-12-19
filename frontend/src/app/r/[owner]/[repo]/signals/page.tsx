"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";

import { RepoShell } from "@/components/app/RepoShell";
import { apiFetch, type RepositoryDetailResponse } from "@/lib/api";

interface SignalGroup {
  definition: string;
  window: string;
  limitations: string;
  rows: Array<Record<string, string | number>>;
}

interface SignalsResponse {
  commit_sha: string;
  window_commits: number;
  signals: {
    high_churn: SignalGroup;
    high_centrality: SignalGroup;
    untested_files: SignalGroup;
    frequent_reverts: SignalGroup;
    concentrated_activity: SignalGroup;
  };
}

export default function SignalsPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const [repoDetail, setRepoDetail] = useState<RepositoryDetailResponse | null>(null);
  const [signals, setSignals] = useState<SignalsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<RepositoryDetailResponse>(`/api/repositories/by-name/${byNamePath}`)
      .then(setRepoDetail)
      .catch(() => {});
    apiFetch<SignalsResponse>(`/api/repositories/${slug}/signals`)
      .then(setSignals)
      .catch((err: Error) => setError(err.message));
  }, [slug, byNamePath]);

  const sections: Array<[string, SignalGroup]> = signals
    ? [
        ["High-churn files", signals.signals.high_churn],
        ["High static centrality", signals.signals.high_centrality],
        ["Files without detected test candidates", signals.signals.untested_files],
        ["Frequently reverted files", signals.signals.frequent_reverts],
        ["Concentrated contributor activity", signals.signals.concentrated_activity],
      ]
    : [];

  return (
    <RepoShell
      owner={owner}
      repo={repo}
      commitSha={repoDetail?.snapshot.commit_sha}
      status={repoDetail?.snapshot.status}
    >
      <div className="ca-container" style={{ paddingBlock: "28px 72px", display: "grid", gap: "36px" }}>
        <header>
          <h1 className="h2-title">Evolution &amp; health investigation signals</h1>
          <p style={{ color: "var(--dust)", maxWidth: "68ch", margin: "6px 0 0" }}>
            These metrics are starting points for manual investigation — never automated quality
            scores. Every table states its exact definition, observation window, and limitations.
          </p>
        </header>

        {error ? <p style={{ color: "var(--madder)" }}>{error}</p> : null}

        {!signals && !error ? (
          <div className="ca-skeleton" style={{ height: "280px" }} />
        ) : (
          sections.map(([title, group]) => (
            <section
              key={title}
              style={{
                borderTop: "1px solid var(--line-strong)",
                paddingTop: "20px",
                display: "grid",
                gap: "10px",
              }}
            >
              <h2 className="h3-title">{title}</h2>
              <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--dust)" }}>
                <strong>Definition:</strong> {group.definition} <strong>Window:</strong>{" "}
                {group.window}
              </p>
              <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--silt)" }}>
                <strong>Limitations:</strong> {group.limitations}
              </p>

              {group.rows.length === 0 ? (
                <p style={{ margin: "6px 0 0", color: "var(--silt)", fontSize: "0.8125rem" }}>
                  No matching entries in this window.
                </p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--line)", color: "var(--silt)", textAlign: "left" }}>
                        {Object.keys(group.rows[0]).map((col) => (
                          <th key={col} style={{ padding: "8px 10px 8px 0" }}>
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row, idx) => (
                        <tr key={idx} style={{ borderBottom: "1px solid var(--line)" }}>
                          {Object.entries(row).map(([col, val]) => (
                            <td key={col} className="mono" style={{ padding: "8px 10px 8px 0" }}>
                              {col === "path" ? (
                                <Link
                                  href={`${basePath}/explore?file=${encodeURIComponent(String(val))}`}
                                  style={{ color: "var(--bone)", textDecoration: "none" }}
                                >
                                  {String(val)}
                                </Link>
                              ) : (
                                String(val)
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))
        )}
      </div>
    </RepoShell>
  );
}
