"use client";

import { ArrowLeft, AlertTriangle, Info, Loader2, Package, ShieldAlert, TestTube2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { EvidenceList } from "@/components/app/EvidenceList";
import {
  apiFetch,
  type ArchitectureComponent,
  type EvidenceRecord,
  type ImpactAnalysisResponse,
  type VerdictResponse,
} from "@/lib/api";

export type ChangeType = "modify" | "remove" | "upgrade";

export interface InvestigationHighlight {
  directPaths: Set<string>;
  transitivePaths: Set<string>;
  unresolvedPaths: Set<string>;
}

interface ChangeInvestigationPanelProps {
  owner: string;
  repo: string;
  repositoryUrl: string;
  snapshotSha: string;
  component: ArchitectureComponent;
  isLiveFallback?: boolean;
  onHighlight: (highlight: InvestigationHighlight | null) => void;
  onBack: () => void;
  onFocusPath?: (filePath: string) => void;
}

const DEP_VERDICT_META: Record<string, { label: string; color: string; bg: string; border: string }> = {
  KNOWN_LANDMINE: {
    label: "Known landmine",
    color: "#FCA5A5",
    bg: "rgba(229, 72, 77, 0.14)",
    border: "rgba(229, 72, 77, 0.35)",
  },
  RISKY: {
    label: "Risky",
    color: "#FBBF24",
    bg: "rgba(251, 191, 36, 0.12)",
    border: "rgba(251, 191, 36, 0.32)",
  },
  SAFE_TO_TRY: {
    label: "No prior incidents",
    color: "#6FB8A4",
    bg: "rgba(111, 184, 164, 0.12)",
    border: "rgba(111, 184, 164, 0.3)",
  },
  INSUFFICIENT_HISTORY: {
    label: "Not enough upgrade history",
    color: "#A1A1AA",
    bg: "rgba(161, 161, 170, 0.1)",
    border: "rgba(161, 161, 170, 0.24)",
  },
};

const MANIFEST_NAMES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
]);

export function ChangeInvestigationPanel({
  owner,
  repo,
  repositoryUrl,
  snapshotSha,
  component,
  isLiveFallback,
  onHighlight,
  onBack,
  onFocusPath,
}: ChangeInvestigationPanelProps) {
  const defaultIsManifest = MANIFEST_NAMES.has(component.file_name);
  const [changeType, setChangeType] = useState<ChangeType>(defaultIsManifest ? "upgrade" : "modify");
  const [includeConnected, setIncludeConnected] = useState(true);
  const [note, setNote] = useState("");
  const [dependencyName, setDependencyName] = useState("");
  const [targetVersion, setTargetVersion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [impact, setImpact] = useState<ImpactAnalysisResponse | null>(null);
  const [depVerdict, setDepVerdict] = useState<VerdictResponse | null>(null);

  const runImpact = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDepVerdict(null);
    try {
      const res = await apiFetch<ImpactAnalysisResponse>(
        `/api/repositories/by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/impact`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target_type: "file",
            target: component.path,
            depth: includeConnected ? 2 : 1,
            sha: snapshotSha,
          }),
        }
      );
      setImpact(res);
      const directPaths = new Set<string>([component.path]);
      for (const item of res.direct_dependants || []) {
        if (item.path) directPaths.add(item.path);
      }
      const transitivePaths = new Set<string>();
      for (const item of res.transitive_dependants || []) {
        if (item.path && !directPaths.has(item.path)) transitivePaths.add(item.path);
      }
      const unresolvedPaths = new Set<string>();
      for (const e of res.unresolved_edges || []) {
        if (e.source_path && !directPaths.has(e.source_path)) unresolvedPaths.add(e.source_path);
      }
      onHighlight({ directPaths, transitivePaths, unresolvedPaths });
    } catch (err) {
      const e = err as Error;
      setError(e.message || "Could not run change investigation.");
      onHighlight(null);
    } finally {
      setLoading(false);
    }
  }, [owner, repo, component.path, includeConnected, snapshotSha, onHighlight]);

  const runDependencyCheck = useCallback(async () => {
    const pkg = dependencyName.trim();
    if (!pkg) {
      setError("Enter a dependency name (for example axios, react, or pydantic).");
      return;
    }
    setLoading(true);
    setError(null);
    setImpact(null);
    onHighlight(null);
    try {
      if (isLiveFallback) {
        setDepVerdict({
          verdict: "INSUFFICIENT_HISTORY",
          confidence: "low",
          summary: "Dependency upgrade history requires full git-history indexing on the Python backend.",
          caveats: ["Live GitHub fallback mode does not inspect historical manifest commits."],
          evidence: [],
          snapshot_sha: snapshotSha,
        });
        return;
      }
      const res = await apiFetch<VerdictResponse>("/api/verdicts/dependency-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo_url: repositoryUrl,
          packages: [pkg],
          target_version: targetVersion.trim() || undefined,
          manifest_path: defaultIsManifest ? component.path : undefined,
          snapshot_sha: snapshotSha,
        }),
      });
      setDepVerdict(res);
    } catch (err) {
      const e = err as Error;
      setError(e.message || "Could not inspect dependency upgrade history.");
    } finally {
      setLoading(false);
    }
  }, [dependencyName, targetVersion, isLiveFallback, repositoryUrl, snapshotSha, defaultIsManifest, component.path, onHighlight]);

  useEffect(() => {
    if (changeType === "modify" || changeType === "remove") {
      void runImpact();
    }
  }, [changeType, runImpact]);

  const depEvidence: EvidenceRecord[] = (depVerdict?.evidence || []).map((ev) => ({
    type: ev.kind?.includes("pr") ? "pull_request" : "commit",
    title: ev.title || (ev.sha ? `Commit ${ev.sha.slice(0, 7)}` : "Manifest change"),
    url: ev.url || null,
    date: ev.date || null,
    state: ev.state || null,
    excerpt: ev.excerpt || null,
    path: ev.path || null,
    sha: ev.sha || null,
    number: ev.number ?? null,
    match_reason: ev.reason || null,
    evidence_class: "historical",
  }));

  const depMeta = depVerdict
    ? DEP_VERDICT_META[depVerdict.verdict] || DEP_VERDICT_META.INSUFFICIENT_HISTORY
    : null;

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <button
          type="button"
          onClick={() => {
            onHighlight(null);
            onBack();
          }}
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
          What happens if I change this?
        </h4>
        <p style={{ margin: "2px 0 0", fontSize: "0.72rem", color: "#8E8D9E" }}>
          Static dependents, tests, and prior history for <span className="mono">{component.file_name}</span>.
        </p>
      </div>

      {/* Compact change-type selector */}
      <div
        role="tablist"
        aria-label="Change type"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "4px",
          padding: "3px",
          borderRadius: "7px",
          background: "rgba(255, 255, 255, 0.03)",
          border: "1px solid rgba(255, 255, 255, 0.07)",
        }}
      >
        {(
          [
            { id: "modify", label: "Modify" },
            { id: "remove", label: "Remove" },
            { id: "upgrade", label: "Upgrade" },
          ] as Array<{ id: ChangeType; label: string }>
        ).map((tab) => {
          const active = changeType === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setChangeType(tab.id);
                setError(null);
              }}
              style={{
                padding: "5px 4px",
                borderRadius: "5px",
                border: 0,
                background: active ? "rgba(139, 92, 246, 0.25)" : "transparent",
                color: active ? "#F5F3FF" : "#9A99AA",
                fontSize: "0.72rem",
                fontWeight: active ? 600 : 500,
                cursor: "pointer",
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {changeType === "modify" ? (
        <div style={{ display: "grid", gap: "6px" }}>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional: what are you changing?"
            style={{
              width: "100%",
              padding: "6px 8px",
              borderRadius: "6px",
              background: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              color: "#E4E3EC",
              fontSize: "0.72rem",
            }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.71rem", color: "#A1A0B0", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={includeConnected}
              onChange={(e) => setIncludeConnected(e.target.checked)}
            />
            <span>Include connected files (not direct only)</span>
          </label>
        </div>
      ) : null}

      {changeType === "remove" ? (
        <div
          style={{
            display: "flex",
            gap: "6px",
            padding: "7px 9px",
            borderRadius: "6px",
            background: "rgba(251, 191, 36, 0.07)",
            border: "1px solid rgba(251, 191, 36, 0.22)",
            fontSize: "0.7rem",
            color: "#FDE68A",
            lineHeight: 1.4,
          }}
        >
          <ShieldAlert size={13} strokeWidth={1.7} style={{ flexShrink: 0, marginTop: "1px" }} />
          <span>No static reference found does not guarantee this code is safe to delete. Runtime wiring may still call it.</span>
        </div>
      ) : null}

      {changeType === "upgrade" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runDependencyCheck();
          }}
          style={{ display: "grid", gap: "6px" }}
        >
          <input
            type="text"
            value={dependencyName}
            onChange={(e) => setDependencyName(e.target.value)}
            placeholder="Dependency name (e.g. axios, pydantic)"
            aria-label="Dependency name"
            style={{
              width: "100%",
              padding: "6px 8px",
              borderRadius: "6px",
              background: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.09)",
              color: "#E4E3EC",
              fontSize: "0.73rem",
            }}
          />
          <div style={{ display: "flex", gap: "6px" }}>
            <input
              type="text"
              value={targetVersion}
              onChange={(e) => setTargetVersion(e.target.value)}
              placeholder="Target version (optional)"
              aria-label="Target version"
              style={{
                flex: 1,
                padding: "6px 8px",
                borderRadius: "6px",
                background: "rgba(255, 255, 255, 0.04)",
                border: "1px solid rgba(255, 255, 255, 0.09)",
                color: "#E4E3EC",
                fontSize: "0.72rem",
              }}
            />
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: "0 10px",
                borderRadius: "6px",
                background: "rgba(139, 92, 246, 0.2)",
                border: "1px solid rgba(167, 139, 250, 0.32)",
                color: "#EDE9FE",
                fontSize: "0.72rem",
                cursor: loading ? "wait" : "pointer",
              }}
            >
              Check
            </button>
          </div>
        </form>
      ) : null}

      {isLiveFallback && (changeType === "modify" || changeType === "remove") ? (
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
          <span>Fallback mode: showing file-level static imports only. Transitive symbol & test tracing requires the Python backend.</span>
        </div>
      ) : null}

      {loading ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "16px 0", color: "#9A99AA", fontSize: "0.78rem" }}>
          <Loader2 size={14} className="animate-spin" />
          <span>Tracing affected files…</span>
        </div>
      ) : null}

      {error ? (
        <div
          style={{
            display: "flex",
            gap: "6px",
            padding: "8px 9px",
            borderRadius: "7px",
            background: "rgba(229, 72, 77, 0.1)",
            border: "1px solid rgba(229, 72, 77, 0.28)",
            color: "#FCA5A5",
            fontSize: "0.73rem",
          }}
        >
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: "1px" }} />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Impact Results */}
      {!loading && impact && (changeType === "modify" || changeType === "remove") ? (
        <div style={{ display: "grid", gap: "12px" }}>
          <button
            type="button"
            onClick={() => onHighlight(null)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "5px",
              padding: "5px 8px",
              borderRadius: "6px",
              background: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              color: "#C9C8D4",
              fontSize: "0.71rem",
              cursor: "pointer",
            }}
          >
            <X size={12} />
            <span>Clear graph highlight</span>
          </button>

          {/* 1. Directly affected */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span>1. Directly affected</span>
              <span className="mono" style={{ color: "#C4B5FD" }}>{impact.direct_dependants.length}</span>
            </div>
            {impact.direct_dependants.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "#7D7C8E" }}>
                No direct incoming static references found in indexed code.
              </p>
            ) : (
              <div style={{ display: "grid", gap: "4px" }}>
                {impact.direct_dependants.slice(0, 12).map((item, i) => (
                  <button
                    key={`${item.id || item.path || i}`}
                    type="button"
                    onClick={() => item.path && onFocusPath?.(item.path)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "6px",
                      padding: "6px 8px",
                      borderRadius: "6px",
                      background: "rgba(167, 139, 250, 0.08)",
                      border: "1px solid rgba(167, 139, 250, 0.22)",
                      color: "#E4E3EC",
                      fontSize: "0.73rem",
                      textAlign: "left",
                      cursor: item.path ? "pointer" : "default",
                    }}
                  >
                    <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.path || item.label}
                    </span>
                    <span style={{ fontSize: "0.65rem", color: "#C4B5FD", flexShrink: 0 }}>
                      {item.edge_type || "uses"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 2. Potentially affected */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span>2. Files that may be affected</span>
              <span className="mono" style={{ color: "#FBBF24" }}>{impact.transitive_dependants.length}</span>
            </div>
            {impact.transitive_dependants.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "#7D7C8E" }}>
                {includeConnected ? "No indirect dependents found at this depth." : "Direct-only mode enabled."}
              </p>
            ) : (
              <div style={{ display: "grid", gap: "4px" }}>
                {impact.transitive_dependants.slice(0, 10).map((item, i) => (
                  <button
                    key={`${item.id || item.path || i}`}
                    type="button"
                    onClick={() => item.path && onFocusPath?.(item.path)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "6px",
                      padding: "5px 8px",
                      borderRadius: "6px",
                      background: "rgba(251, 191, 36, 0.06)",
                      border: "1px dashed rgba(251, 191, 36, 0.25)",
                      color: "#D4D3E0",
                      fontSize: "0.72rem",
                      textAlign: "left",
                      cursor: item.path ? "pointer" : "default",
                    }}
                  >
                    <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.path || item.label}
                    </span>
                    <span style={{ fontSize: "0.64rem", color: "#FBBF24", flexShrink: 0 }}>Possible</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 3. Tests to inspect */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                <TestTube2 size={11} /> Tests to inspect
              </span>
              <span className="mono" style={{ color: "#6FB8A4" }}>{impact.test_candidates.length}</span>
            </div>
            {impact.test_candidates.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "#7D7C8E" }}>No linked test candidates found.</p>
            ) : (
              <div style={{ display: "grid", gap: "4px" }}>
                {impact.test_candidates.slice(0, 8).map((t, i) => (
                  <div
                    key={`${t.id || t.path || i}`}
                    className="mono"
                    style={{
                      padding: "5px 8px",
                      borderRadius: "6px",
                      background: "rgba(111, 184, 164, 0.08)",
                      border: "1px solid rgba(111, 184, 164, 0.22)",
                      fontSize: "0.71rem",
                      color: "#D1FAE5",
                    }}
                  >
                    {t.path || t.label}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4. Unresolved connections */}
          <section style={{ display: "grid", gap: "4px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span>4. Could not verify</span>
              <span className="mono" style={{ color: "#A1A1AA" }}>{impact.unresolved_edges.length}</span>
            </div>
            {impact.unresolved_edges.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "#7D7C8E" }}>No unresolved dynamic edges flagged.</p>
            ) : (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "#A1A1AA" }}>
                {impact.unresolved_edges.length} edge(s) could not be statically resolved and may still be affected at runtime.
              </p>
            )}
          </section>

          {/* 5. What to check next */}
          {impact.suggested_manual_checks.length > 0 ? (
            <section style={{ display: "grid", gap: "4px", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.07)" }}>
              <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                5. What to check next
              </div>
              <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px", fontSize: "0.71rem", color: "#C9C8D4", lineHeight: 1.4 }}>
                {impact.suggested_manual_checks.map((chk, i) => (
                  <li key={i}>{chk}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Dependency Upgrade Results */}
      {!loading && depVerdict && changeType === "upgrade" ? (
        <div style={{ display: "grid", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "0.73rem", color: "#E4E3EC", fontWeight: 600 }}>
              <Package size={13} style={{ color: "#C4B5FD" }} />
              {dependencyName.trim()}
            </span>
            {depMeta ? (
              <span
                style={{
                  fontSize: "0.66rem",
                  padding: "1px 7px",
                  borderRadius: "4px",
                  color: depMeta.color,
                  background: depMeta.bg,
                  border: `1px solid ${depMeta.border}`,
                  fontWeight: 500,
                }}
              >
                {depMeta.label}
              </span>
            ) : null}
          </div>
          <p style={{ margin: 0, fontSize: "0.73rem", color: "#D4D3E0", lineHeight: 1.45 }}>
            {depVerdict.summary}
          </p>
          <EvidenceList
            items={depEvidence}
            emptyText="No qualifying historical package bumps were found in the indexed manifest commits."
          />
          {depVerdict.caveats && depVerdict.caveats.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px", fontSize: "0.7rem", color: "#8E8D9E" }}>
              {depVerdict.caveats.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
