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

export default function DependencyUpgradePage() {
  const [repoUrl, setRepoUrl] = useState("https://github.com/encode/httpx");
  const [dependency, setDependency] = useState("");
  const [targetVersion, setTargetVersion] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerdictResponse | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!repoUrl.trim() || !dependency.trim()) {
      setError("Repository URL and dependency name are required.");
      return;
    }
    setLoading(true);
    setStatusMsg("Analyzing dependency upgrade history...");
    try {
      const data = await runVerdictWithAutoIngest(
        "/api/verdicts/dependency-upgrade",
        {
          repo_url: repoUrl.trim(),
          dependency: dependency.trim(),
          target_version: targetVersion.trim() || undefined,
        },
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

  const historyMatches = (result?.extra?.history_matches ?? []) as string[];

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
            Dependency Upgrade Fear Check
          </h1>
          <p style={{ color: "var(--dust)", margin: 0, maxWidth: "60ch" }}>
            Check whether past upgrades of a dependency triggered reverts or follow-up hotfixes.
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

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "12px" }}>
            <label style={{ display: "grid", gap: "6px" }}>
              <span className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)" }}>
                DEPENDENCY NAME
              </span>
              <input
                type="text"
                required
                value={dependency}
                onChange={(e) => setDependency(e.target.value)}
                placeholder="axios / pydantic / react"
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

            <label style={{ display: "grid", gap: "6px" }}>
              <span className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)" }}>
                TARGET VERSION (OPTIONAL)
              </span>
              <input
                type="text"
                value={targetVersion}
                onChange={(e) => setTargetVersion(e.target.value)}
                placeholder="0.22.0"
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
          </div>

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
              title={`Dependency Upgrade · ${dependency}`}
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

            {historyMatches.length > 0 && (
              <section
                style={{
                  border: "1px solid var(--line-strong)",
                  borderRadius: "var(--radius-sheet)",
                  background: "var(--soil-1)",
                  padding: "24px",
                }}
              >
                <h3 className="mono" style={{ margin: "0 0 12px 0", fontSize: "0.85rem", color: "var(--dust)" }}>
                  BUMP HISTORY EVENTS
                </h3>
                <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "8px", color: "var(--bone)" }}>
                  {historyMatches.map((m, i) => (
                    <li key={i} className="mono" style={{ fontSize: "0.85rem" }}>
                      {m}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
