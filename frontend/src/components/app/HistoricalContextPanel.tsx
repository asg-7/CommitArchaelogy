"use client";

import { ArrowLeft, GitCommit, Loader2, Search, AlertTriangle, Info } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { EvidenceList } from "@/components/app/EvidenceList";
import {
  apiFetch,
  type ArchitectureComponent,
  type CommitItem,
  type EvidenceRecord,
  type VerdictResponse,
} from "@/lib/api";

interface HistoricalContextPanelProps {
  owner: string;
  repo: string;
  repositoryUrl: string;
  snapshotSha: string;
  component: ArchitectureComponent;
  commits: CommitItem[];
  isLiveFallback?: boolean;
  onBack: () => void;
}

const VERDICT_LABEL: Record<string, { label: string; color: string; bg: string; border: string }> = {
  REJECTED_BEFORE: {
    label: "Rejected before",
    color: "#FCA5A5",
    bg: "rgba(229, 72, 77, 0.14)",
    border: "rgba(229, 72, 77, 0.35)",
  },
  TRIED_AND_REVERTED: {
    label: "Tried and reverted",
    color: "#FBBF24",
    bg: "rgba(251, 191, 36, 0.12)",
    border: "rgba(251, 191, 36, 0.32)",
  },
  PARTIAL_OVERLAP: {
    label: "Partial overlap",
    color: "#C4B5FD",
    bg: "rgba(167, 139, 250, 0.14)",
    border: "rgba(167, 139, 250, 0.32)",
  },
  NO_EVIDENCE: {
    label: "No evidence found",
    color: "#A1A1AA",
    bg: "rgba(161, 161, 170, 0.1)",
    border: "rgba(161, 161, 170, 0.25)",
  },
  INSUFFICIENT_DATA: {
    label: "Insufficient data",
    color: "#FBBF24",
    bg: "rgba(251, 191, 36, 0.08)",
    border: "rgba(251, 191, 36, 0.24)",
  },
};

function shortDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function HistoricalContextPanel({
  owner,
  repo,
  repositoryUrl,
  snapshotSha,
  component,
  commits,
  isLiveFallback,
  onBack,
}: HistoricalContextPanelProps) {
  const [ideaQuery, setIdeaQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [fileCommits, setFileCommits] = useState<CommitItem[]>([]);
  const [verdict, setVerdict] = useState<VerdictResponse | null>(null);

  const loadContext = useCallback(
    async (customIdea?: string) => {
      setLoading(true);
      setError(null);
      setErrorStatus(null);

      try {
        // Fetch commits touching this file pinned to snapshot SHA
        const commitsPromise = apiFetch<{ items?: CommitItem[] }>(
          `/api/repositories/by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?path=${encodeURIComponent(
            component.path
          )}&sha=${encodeURIComponent(snapshotSha)}&limit=15&oldest_first=true`
        );

        // Reuse existing rejected-idea endpoint if not live fallback
        const ideaText = (customIdea ?? "").trim() || `Changes or prior attempts involving ${component.file_name}`;
        const verdictPromise = isLiveFallback
          ? Promise.resolve<VerdictResponse>({
              verdict: "INSUFFICIENT_DATA",
              confidence: "low",
              summary:
                "Historical PR, issue, and maintainer comment indexing requires the full backend. Showing available commit metadata only.",
              caveats: ["Live GitHub fallback mode does not index PR discussions, revert links, or full commit history."],
              evidence: [],
              snapshot_sha: snapshotSha,
            })
          : apiFetch<VerdictResponse>("/api/verdicts/rejected-idea", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                repo_url: repositoryUrl,
                idea: ideaText,
                paths: [component.path],
                snapshot_sha: snapshotSha,
              }),
            }).catch((err: Error & { status?: number }) => {
              if (err.status === 409 || err.status === 404 || err.status === 503) {
                return {
                  verdict: "INSUFFICIENT_DATA",
                  confidence: "low",
                  summary:
                    err.status === 503
                      ? "The analysis backend is unavailable, so PR/issue history could not be queried."
                      : "PR and issue history has not been indexed yet for this repository.",
                  caveats: [err.message || "Historical ingestion incomplete."],
                  evidence: [],
                  snapshot_sha: snapshotSha,
                } as VerdictResponse;
              }
              throw err;
            });

        const [cRes, vRes] = await Promise.all([commitsPromise, verdictPromise]);

        if (cRes && Array.isArray(cRes.items) && cRes.items.length > 0) {
          setFileCommits(cRes.items);
        } else {
          // Fall back strictly to commits already loaded for this snapshot that touch this path
          const local = commits.filter((c) => c.files?.some((f) => f.path === component.path));
          setFileCommits(local);
        }
        setVerdict(vRes);
      } catch (err) {
        const e = err as Error & { status?: number };
        setError(e.message || "Could not load historical context.");
        setErrorStatus(e.status ?? null);
      } finally {
        setLoading(false);
      }
    },
    [owner, repo, repositoryUrl, snapshotSha, component.path, component.file_name, commits, isLiveFallback]
  );

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const sortedCommits = [...fileCommits].sort(
    (a, b) => new Date(a.authored_at).getTime() - new Date(b.authored_at).getTime()
  );
  const originCommit = sortedCommits[0] || null;
  const followUpCommits = sortedCommits.length > 1 ? sortedCommits.slice(1).reverse().slice(0, 6) : [];

  const attemptEvidence: EvidenceRecord[] = (verdict?.evidence || []).map((ev) => {
    const kind = (ev.kind || "").toLowerCase();
    const isComment = kind.includes("comment");
    const isPR = kind.includes("pr") || kind.includes("pull");
    const isIssue = kind.includes("issue");
    return {
      type: isComment ? "comment" : isPR ? "pull_request" : isIssue ? "issue" : "commit",
      title: ev.title || (ev.sha ? `Commit ${ev.sha.slice(0, 7)}` : "Related record"),
      url: ev.url || null,
      date: ev.date || null,
      state: ev.state || null,
      excerpt: ev.excerpt?.slice(0, 280) || null,
      path: ev.path || null,
      sha: ev.sha || null,
      number: ev.number ?? null,
      match_reason: ev.reason || null,
      evidence_class: isComment && ev.state === "maintainer" ? "maintainer_statement" : "historical",
      confidence: verdict?.verdict === "REJECTED_BEFORE" || verdict?.verdict === "TRIED_AND_REVERTED" ? "confirmed" : "likely",
    };
  });

  const maintainerQuotes = attemptEvidence.filter((e) => e.evidence_class === "maintainer_statement" && e.excerpt);
  const vMeta = verdict ? VERDICT_LABEL[verdict.verdict] || VERDICT_LABEL.INSUFFICIENT_DATA : null;

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {/* Header + back button */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            background: "transparent",
            border: 0,
            color: "#A1A0B0",
            fontSize: "0.75rem",
            cursor: "pointer",
            padding: 0,
          }}
        >
          <ArrowLeft size={13} strokeWidth={1.8} />
          <span>Back to {component.file_name}</span>
        </button>
        <span className="mono" style={{ fontSize: "0.66rem", color: "#7D7C8E" }}>
          @{snapshotSha.slice(0, 7)}
        </span>
      </div>

      <div>
        <h4 style={{ margin: 0, fontSize: "0.92rem", fontWeight: 600, color: "#F3F2F7" }}>
          Why does this exist?
        </h4>
        <p style={{ margin: "2px 0 0", fontSize: "0.72rem", color: "#8E8D9E" }}>
          Origin, changes, and previous attempts for <span className="mono">{component.path}</span>.
        </p>
      </div>

      {/* Focused search input for checking a specific idea */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadContext(ideaQuery);
        }}
        style={{ display: "flex", gap: "6px" }}
      >
        <div style={{ position: "relative", flex: 1 }}>
          <Search
            size={12}
            strokeWidth={1.7}
            style={{ position: "absolute", left: "8px", top: "50%", transform: "translateY(-50%)", color: "#717082" }}
          />
          <input
            type="text"
            value={ideaQuery}
            onChange={(e) => setIdeaQuery(e.target.value)}
            placeholder="Check a past idea (e.g. OAuth fallback)"
            aria-label="Check if an idea was tried before"
            style={{
              width: "100%",
              padding: "6px 8px 6px 26px",
              borderRadius: "6px",
              background: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.09)",
              color: "#E4E3EC",
              fontSize: "0.73rem",
            }}
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          style={{
            padding: "0 10px",
            borderRadius: "6px",
            background: "rgba(139, 92, 246, 0.18)",
            border: "1px solid rgba(167, 139, 250, 0.32)",
            color: "#EDE9FE",
            fontSize: "0.72rem",
            cursor: loading ? "wait" : "pointer",
          }}
        >
          Check
        </button>
      </form>

      {isLiveFallback ? (
        <div
          style={{
            display: "flex",
            gap: "6px",
            padding: "7px 9px",
            borderRadius: "6px",
            background: "rgba(251, 191, 36, 0.08)",
            border: "1px solid rgba(251, 191, 36, 0.24)",
            fontSize: "0.7rem",
            color: "#FCD34D",
            lineHeight: 1.4,
          }}
        >
          <Info size={13} strokeWidth={1.7} style={{ flexShrink: 0, marginTop: "1px" }} />
          <span>Limited fallback mode: full PR, issue, and git-history indexing requires the Python backend.</span>
        </div>
      ) : null}

      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "16px 0", color: "#9A99AA", fontSize: "0.78rem" }}>
          <Loader2 size={14} className="animate-spin" />
          <span>Checking indexed history…</span>
        </div>
      ) : error ? (
        <div
          style={{
            display: "grid",
            gap: "6px",
            padding: "10px",
            borderRadius: "7px",
            background: "rgba(229, 72, 77, 0.1)",
            border: "1px solid rgba(229, 72, 77, 0.28)",
            color: "#FCA5A5",
            fontSize: "0.74rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600 }}>
            <AlertTriangle size={13} />
            <span>{errorStatus === 429 ? "Rate limited by GitHub" : "Could not load history"}</span>
          </div>
          <p style={{ margin: 0, color: "#FECACA", fontSize: "0.71rem" }}>{error}</p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "12px" }}>
          {/* 1. What this part does */}
          <section style={{ display: "grid", gap: "4px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              1. What this part does
            </div>
            <p style={{ margin: 0, fontSize: "0.74rem", color: "#D4D3E0", lineHeight: 1.45 }}>
              {component.language || "Source"} module in <span className="mono">{component.path}</span>
              {component.line_count > 0 ? ` (${component.line_count} lines)` : ""}. No docstring summary indexed for this snapshot.
            </p>
          </section>

          {/* 2. Where it came from */}
          <section style={{ display: "grid", gap: "4px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              2. Where it came from
            </div>
            {originCommit ? (
              <div
                style={{
                  padding: "7px 9px",
                  borderRadius: "6px",
                  background: "rgba(255, 255, 255, 0.03)",
                  border: "1px solid rgba(255, 255, 255, 0.07)",
                  display: "grid",
                  gap: "3px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "0.73rem", color: "#E4E3EC" }}>
                  <GitCommit size={12} style={{ color: "#A78BFA" }} />
                  <a
                    href={`${repositoryUrl}/commit/${originCommit.sha}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                    style={{ color: "#C4B5FD", textDecoration: "none" }}
                  >
                    {originCommit.sha.slice(0, 7)}
                  </a>
                  <span style={{ color: "#7D7C8E" }}>· {shortDate(originCommit.authored_at)}</span>
                </div>
                <div style={{ fontSize: "0.71rem", color: "#A1A0B0", lineHeight: 1.4 }}>
                  Earliest change found in indexed history · {originCommit.author_name}: {originCommit.message}
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "0.73rem", color: "#7D7C8E" }}>
                Origin commit unavailable in the indexed commit window.
              </p>
            )}
          </section>

          {/* 3. How it changed */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              3. How it changed
            </div>
            {followUpCommits.length > 0 ? (
              <div style={{ display: "grid", gap: "4px" }}>
                {followUpCommits.map((c) => (
                  <a
                    key={c.sha}
                    href={`${repositoryUrl}/commit/${c.sha}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: "grid",
                      gap: "2px",
                      padding: "6px 8px",
                      borderRadius: "6px",
                      background: "rgba(255, 255, 255, 0.025)",
                      border: "1px solid rgba(255, 255, 255, 0.06)",
                      textDecoration: "none",
                      color: "#D4D3E0",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem" }}>
                      <span className="mono" style={{ color: "#C4B5FD" }}>{c.sha.slice(0, 7)}</span>
                      <span style={{ color: "#7D7C8E" }}>{shortDate(c.authored_at)}</span>
                    </div>
                    <div style={{ fontSize: "0.72rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.message}
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "0.73rem", color: "#7D7C8E" }}>
                No follow-up commits touching this file in the indexed window.
              </p>
            )}
          </section>

          {/* 4. Previous attempts */}
          <section style={{ display: "grid", gap: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
              <span style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                4. Previous attempts
              </span>
              {vMeta ? (
                <span
                  style={{
                    fontSize: "0.66rem",
                    padding: "1px 6px",
                    borderRadius: "4px",
                    color: vMeta.color,
                    background: vMeta.bg,
                    border: `1px solid ${vMeta.border}`,
                    fontWeight: 500,
                  }}
                >
                  {vMeta.label}
                </span>
              ) : null}
            </div>
            {verdict?.summary ? (
              <p style={{ margin: 0, fontSize: "0.73rem", color: "#D4D3E0", lineHeight: 1.45 }}>
                {verdict.summary}
              </p>
            ) : null}
            <EvidenceList
              items={attemptEvidence}
              emptyText={
                verdict?.verdict === "INSUFFICIENT_DATA"
                  ? "Insufficient indexed history to check previous attempts."
                  : "No matching PRs, issues, or reverts found in indexed sources. This does not prove an idea was never tried."
              }
            />
          </section>

          {/* 5. What maintainers said */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              5. What maintainers said
            </div>
            <EvidenceList
              items={maintainerQuotes}
              emptyText="No verbatim maintainer comment excerpts linked in indexed data."
            />
          </section>

          {/* 6. What is known / unknown */}
          <section style={{ display: "grid", gap: "4px", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.07)" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              6. What is known / unknown
            </div>
            <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px", fontSize: "0.71rem", color: "#A1A0B0", lineHeight: 1.4 }}>
              <li>Results are pinned to snapshot <span className="mono">@{snapshotSha.slice(0, 7)}</span>.</li>
              <li>A closed PR is not automatically a rejection without a rejection signal.</li>
              {(verdict?.caveats || []).map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
