"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { VerdictCard } from "@/components/verdicts/VerdictCard";
import {
  confidenceBadgeColor,
  runVerdictWithAutoIngest,
  verdictBadgeColor,
  type VerdictResponse,
} from "@/lib/verdicts";

export default function RepoLivenessPage() {
  const [repoUrl, setRepoUrl] = useState("https://github.com/encode/httpx");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerdictResponse | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!repoUrl.trim()) {
      setError("Repository URL is required.");
      return;
    }
    setLoading(true);
    setStatusMsg("Checking repository liveness...");
    try {
      const data = await runVerdictWithAutoIngest(
        "/api/verdicts/repo-liveness",
        { repo_url: repoUrl.trim() },
        repoUrl.trim(),
        setStatusMsg
      );
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to compute verdict.");
    } finally {
      setLoading(false);
      setStatusMsg("");
    }
  }

  const signals = (result?.extra?.signals ?? null) as Record<string, unknown> | null;

  return (
    <main
      style={{
        minHeight: "100svh",
        background: "var(--soil-0)",
        color: "var(--bone)",
        padding: "48px 24px",
      }}
    >
      <div className="ca-container" style={{ maxWidth: 880, margin: "0 auto", display: "grid", gap: "24px" }}>
        <Link
          href="/"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            color: "var(--dust)",
            textDecoration: "none",
            fontSize: "0.875rem",
          }}
        >
          ← Back
        </Link>

        <div>
          <h1 className="h2-title" style={{ marginBottom: "8px", fontSize: "2rem" }}>
            Repo Liveness
          </h1>
          <p style={{ color: "var(--dust)", margin: 0, maxWidth: "60ch" }}>
            Check whether a repository is actively maintained — human commits, merged PRs, issue response, and releases.
          </p>
        </div>

        <form
          onSubmit={onSubmit}
          style={{
            border: "1px solid var(--line-strong)",
            borderRadius: "var(--radius-sheet)",
            background: "var(--soil-1)",
            padding: "24px",
            display: "grid",
            gap: "16px",
          }}
        >
          <label style={{ display: "grid", gap: "6px" }}>
            <span className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)" }}>
              GITHUB REPOSITORY URL
            </span>
            <input
              type="url"
              required
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              style={{
                background: "var(--soil-0)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-data)",
                padding: "10px 12px",
                color: "var(--bone)",
                fontFamily: "var(--font-mono)",
                fontSize: "0.9rem",
              }}
            />
          </label>

          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <button type="submit" disabled={loading} className="ca-btn ca-btn-primary">
              {loading ? "Checking..." : "Get Verdict"}
            </button>
            {statusMsg && (
              <span className="mono" style={{ fontSize: "0.8rem", color: "var(--dust)" }}>
                {statusMsg}
              </span>
            )}
          </div>

          {error && (
            <div style={{ color: "var(--madder)", fontSize: "0.9rem", fontFamily: "var(--font-mono)" }}>
              {error}
            </div>
          )}
        </form>

        {result && (
          <>
            <VerdictCard
              title="Repo Liveness"
              badge={result.verdict}
              badgeColor={verdictBadgeColor(result.verdict)}
              confidence={result.confidence}
              confidenceColor={confidenceBadgeColor(result.confidence)}
              summary={result.summary}
              caveats={result.caveats}
              evidence={result.evidence}
              snapshotSha={result.snapshot_sha}
              computedAt={result.computed_at}
            />

            {signals && (
              <section
                style={{
                  border: "1px solid var(--line-strong)",
                  borderRadius: "var(--radius-sheet)",
                  background: "var(--soil-1)",
                  padding: "24px",
                }}
              >
                <h3 className="mono" style={{ margin: "0 0 16px 0", fontSize: "0.85rem", color: "var(--dust)" }}>
                  LIVENESS SIGNALS
                </h3>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                    gap: "12px",
                  }}
                >
                  {[
                    ["Last Human Commit", signals.last_human_commit ?? "—"],
                    ["Last Merged PR", signals.last_merged_pr ?? "—"],
                    ["Last Release", signals.last_release ?? "—"],
                    ["Open Issues", String(signals.open_issues ?? 0)],
                    ["Open PRs", String(signals.open_prs ?? 0)],
                    [
                      "Median 1st Response",
                      signals.median_first_response_days != null
                        ? `${Number(signals.median_first_response_days).toFixed(1)}d`
                        : "—",
                    ],
                    ["Contributors (180d)", String(signals.distinct_contributors_180d ?? 0)],
                    ["Archived", signals.archived ? "Yes" : "No"],
                  ].map(([label, val]) => (
                    <div
                      key={String(label)}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: "var(--radius-data)",
                        background: "var(--soil-0)",
                        padding: "12px",
                      }}
                    >
                      <div className="mono" style={{ fontSize: "0.72rem", color: "var(--silt)", marginBottom: "4px" }}>
                        {String(label)}
                      </div>
                      <div className="mono" style={{ fontSize: "0.9rem", color: "var(--bone)" }}>
                        {String(val)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
