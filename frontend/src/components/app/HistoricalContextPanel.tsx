"use client";

import { ArrowLeft, GitCommit, Info, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { EvidenceList } from "@/components/app/EvidenceList";
import { Badge, Button, StateNotice, type BadgeTone } from "@/components/ui/primitives";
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

const VERDICT_LABEL: Record<string, { label: string; tone: BadgeTone }> = {
  REJECTED_BEFORE: {
    label: "Rejected before",
    tone: "danger",
  },
  TRIED_AND_REVERTED: {
    label: "Tried and reverted",
    tone: "history",
  },
  PARTIAL_OVERLAP: {
    label: "Partial overlap",
    tone: "graph",
  },
  NO_EVIDENCE: {
    label: "No evidence found",
    tone: "neutral",
  },
  INSUFFICIENT_DATA: {
    label: "Insufficient data",
    tone: "history",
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
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          style={{
            padding: "4px 6px",
            minHeight: "28px",
            fontSize: "0.75rem",
            color: "var(--dust)",
          }}
        >
          <ArrowLeft size={13} strokeWidth={1.8} />
          <span>Back to {component.file_name}</span>
        </Button>
        <span className="mono" style={{ fontSize: "0.66rem", color: "var(--silt)" }}>
          @{snapshotSha.slice(0, 7)}
        </span>
      </div>

      <div>
        <h4 style={{ margin: 0, fontSize: "0.92rem", fontWeight: 600, color: "var(--bone)" }}>
          Why does this exist?
        </h4>
        <p style={{ margin: "2px 0 0", fontSize: "0.72rem", color: "var(--silt)" }}>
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
            style={{ position: "absolute", left: "8px", top: "50%", transform: "translateY(-50%)", color: "var(--silt)" }}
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
              borderRadius: "var(--radius-control)",
              background: "var(--surface-elevated)",
              border: "1px solid var(--border-hairline)",
              color: "var(--bone)",
              fontSize: "0.73rem",
            }}
          />
        </div>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          disabled={loading}
          style={{
            minHeight: "30px",
            padding: "0 10px",
            background: "var(--accent-graph-soft)",
            borderColor: "var(--accent-graph-border)",
            color: "var(--bone)",
            fontSize: "0.72rem",
          }}
        >
          Check
        </Button>
      </form>

      {isLiveFallback ? (
        <div
          style={{
            display: "flex",
            gap: "6px",
            padding: "7px 9px",
            borderRadius: "var(--radius-control)",
            background: "var(--ochre-soft)",
            border: "1px solid var(--ochre-border)",
            fontSize: "0.7rem",
            color: "var(--ochre)",
            lineHeight: 1.4,
          }}
        >
          <Info size={13} strokeWidth={1.7} style={{ flexShrink: 0, marginTop: "1px" }} />
          <span>Limited fallback mode: full PR, issue, and git-history indexing requires the Python backend.</span>
        </div>
      ) : null}

      {loading ? (
        <StateNotice variant="loading" title="Checking indexed history…" style={{ padding: "14px" }} />
      ) : error ? (
        <StateNotice
          variant="error"
          title={errorStatus === 429 ? "Rate limited by GitHub" : "Could not load history"}
          description={error}
          style={{ padding: "12px" }}
        />
      ) : (
        <div style={{ display: "grid", gap: "12px" }}>
          {/* 1. What this part does */}
          <section style={{ display: "grid", gap: "4px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              1. What this part does
            </div>
            <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--dust)", lineHeight: 1.45 }}>
              {component.language || "Source"} module in <span className="mono">{component.path}</span>
              {component.line_count > 0 ? ` (${component.line_count} lines)` : ""}. No docstring summary indexed for this snapshot.
            </p>
          </section>

          {/* 2. Where it came from */}
          <section style={{ display: "grid", gap: "4px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              2. Where it came from
            </div>
            {originCommit ? (
              <div
                style={{
                  padding: "7px 9px",
                  borderRadius: "var(--radius-control)",
                  background: "var(--bg-panel)",
                  border: "1px solid var(--border-hairline)",
                  display: "grid",
                  gap: "3px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "0.73rem", color: "var(--bone)" }}>
                  <GitCommit size={12} style={{ color: "var(--accent-graph)" }} />
                  <a
                    href={`${repositoryUrl}/commit/${originCommit.sha}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                    style={{ color: "var(--accent-graph)", textDecoration: "none" }}
                  >
                    {originCommit.sha.slice(0, 7)}
                  </a>
                  <span style={{ color: "var(--silt)" }}>· {shortDate(originCommit.authored_at)}</span>
                </div>
                <div style={{ fontSize: "0.71rem", color: "var(--dust)", lineHeight: 1.4 }}>
                  Earliest change found in indexed history · {originCommit.author_name}: {originCommit.message}
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "0.73rem", color: "var(--silt)" }}>
                Origin commit unavailable in the indexed commit window.
              </p>
            )}
          </section>

          {/* 3. How it changed */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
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
                      borderRadius: "var(--radius-control)",
                      background: "var(--bg-panel)",
                      border: "1px solid var(--border-hairline)",
                      textDecoration: "none",
                      color: "var(--bone)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem" }}>
                      <span className="mono" style={{ color: "var(--accent-graph)" }}>{c.sha.slice(0, 7)}</span>
                      <span style={{ color: "var(--silt)" }}>{shortDate(c.authored_at)}</span>
                    </div>
                    <div style={{ fontSize: "0.72rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {c.message}
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "0.73rem", color: "var(--silt)" }}>
                No follow-up commits touching this file in the indexed window.
              </p>
            )}
          </section>

          {/* 4. Previous attempts */}
          <section style={{ display: "grid", gap: "6px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
              <span style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                4. Previous attempts
              </span>
              {vMeta ? (
                <Badge
                  tone={vMeta.tone}
                  style={{ fontSize: "0.66rem", padding: "1px 6px", fontFamily: "var(--font-sans)", fontWeight: 500 }}
                >
                  {vMeta.label}
                </Badge>
              ) : null}
            </div>
            {verdict?.summary ? (
              <p style={{ margin: 0, fontSize: "0.73rem", color: "var(--dust)", lineHeight: 1.45 }}>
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
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              5. What maintainers said
            </div>
            <EvidenceList
              items={maintainerQuotes}
              emptyText="No verbatim maintainer comment excerpts linked in indexed data."
            />
          </section>

          {/* 6. What is known / unknown */}
          <section style={{ display: "grid", gap: "4px", paddingTop: "8px", borderTop: "1px solid var(--border-hairline)" }}>
            <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              6. What is known / unknown
            </div>
            <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px", fontSize: "0.71rem", color: "var(--dust)", lineHeight: 1.4 }}>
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
