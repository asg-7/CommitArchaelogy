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

export default function RejectedIdeaPage() {
  const [repoUrl, setRepoUrl] = useState("https://github.com/encode/httpx");
  const [targetKind, setTargetKind] = useState<"file" | "symbol" | "idea">("symbol");
  const [targetValue, setTargetValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerdictResponse | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!repoUrl.trim() || !targetValue.trim()) {
      setError("Repository URL and target value are required.");
      return;
    }
    setLoading(true);
    setStatusMsg("Checking repository history...");
    try {
      const data = await runVerdictWithAutoIngest(
        "/api/verdicts/rejected-idea",
        {
          repo_url: repoUrl.trim(),
          target: { kind: targetKind, value: targetValue.trim() },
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
            Rejected Idea Check
          </h1>
          <p style={{ color: "var(--dust)", margin: 0, maxWidth: "60ch" }}>
            Check whether a proposed file, symbol, or change was previously attempted, rejected, or reverted.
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

          <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center" }}>
            <span className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)" }}>
              TARGET KIND:
            </span>
            {(["file", "symbol", "idea"] as const).map((k) => (
              <label key={k} style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
                <input
                  type="radio"
                  name="targetKind"
                  value={k}
                  checked={targetKind === k}
                  onChange={() => setTargetKind(k)}
                />
                <span className="mono" style={{ fontSize: "0.85rem", textTransform: "uppercase" }}>
                  {k}
                </span>
              </label>
            ))}
          </div>

          <label style={{ display: "grid", gap: "6px" }}>
            <span className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)" }}>
              TARGET ({targetKind.toUpperCase()})
            </span>
            <input
              type="text"
              required
              maxLength={500}
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              placeholder={
                targetKind === "file"
                  ? "src/auth/verify.ts"
                  : targetKind === "symbol"
                  ? "verifyToken"
                  : "add rate limiting to login"
              }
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
          <VerdictCard
            title={`Rejected Idea Check · ${targetValue}`}
            badge={result.verdict}
            badgeColor={verdictBadgeColor(result.verdict)}
            confidence={result.confidence}
            confidenceColor={confidenceBadgeColor(result.confidence)}
            summary={result.summary}
            caveats={result.caveats}
            evidence={result.evidence.slice(0, 5)}
            snapshotSha={result.snapshot_sha}
            computedAt={result.computed_at}
          />
        )}
      </div>
    </main>
  );
}
