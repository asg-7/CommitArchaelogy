"use client";

import { ArrowLeft, Info, Package, ShieldAlert, TestTube2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { EvidenceList } from "@/components/app/EvidenceList";
import { Badge, Button, StateNotice, type BadgeTone } from "@/components/ui/primitives";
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

const DEP_VERDICT_META: Record<string, { label: string; tone: BadgeTone }> = {
  KNOWN_LANDMINE: {
    label: "Known landmine",
    tone: "danger",
  },
  RISKY: {
    label: "Risky",
    tone: "history",
  },
  SAFE_TO_TRY: {
    label: "No prior incidents",
    tone: "success",
  },
  INSUFFICIENT_HISTORY: {
    label: "Not enough upgrade history",
    tone: "neutral",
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
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            onHighlight(null);
            onBack();
          }}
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
          What happens if I change this?
        </h4>
        <p style={{ margin: "2px 0 0", fontSize: "0.72rem", color: "var(--silt)" }}>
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
          borderRadius: "var(--radius-control)",
          background: "var(--bg-panel)",
          border: "1px solid var(--border-hairline)",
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
                borderRadius: "var(--radius-control)",
                border: active ? "1px solid var(--accent-graph-border)" : "1px solid transparent",
                background: active ? "var(--accent-graph-soft)" : "transparent",
                color: active ? "var(--bone)" : "var(--dust)",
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
              borderRadius: "var(--radius-control)",
              background: "var(--surface-elevated)",
              border: "1px solid var(--border-hairline)",
              color: "var(--bone)",
              fontSize: "0.72rem",
            }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.71rem", color: "var(--dust)", cursor: "pointer" }}>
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
            borderRadius: "var(--radius-control)",
            background: "var(--ochre-soft)",
            border: "1px solid var(--ochre-border)",
            fontSize: "0.7rem",
            color: "var(--ochre)",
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
              borderRadius: "var(--radius-control)",
              background: "var(--surface-elevated)",
              border: "1px solid var(--border-hairline)",
              color: "var(--bone)",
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
                borderRadius: "var(--radius-control)",
                background: "var(--surface-elevated)",
                border: "1px solid var(--border-hairline)",
                color: "var(--bone)",
                fontSize: "0.72rem",
              }}
            />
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
          </div>
        </form>
      ) : null}

      {isLiveFallback && (changeType === "modify" || changeType === "remove") ? (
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
          <span>Fallback mode: showing file-level static imports only. Transitive symbol & test tracing requires the Python backend.</span>
        </div>
      ) : null}

      {loading ? (
        <StateNotice variant="loading" title="Tracing affected files…" style={{ padding: "14px" }} />
      ) : null}

      {error ? (
        <StateNotice
          variant="error"
          title="Could not run change investigation"
          description={error}
          style={{ padding: "12px" }}
        />
      ) : null}

      {/* Impact Results */}
      {!loading && impact && (changeType === "modify" || changeType === "remove") ? (
        <div style={{ display: "grid", gap: "12px" }}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onHighlight(null)}
            style={{
              minHeight: "28px",
              padding: "4px 8px",
              fontSize: "0.71rem",
              width: "100%",
              color: "var(--dust)",
            }}
          >
            <X size={12} />
            <span>Clear graph highlight</span>
          </Button>

          {/* 1. Directly affected */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span>1. Directly affected</span>
              <span className="mono" style={{ color: "var(--accent-graph)" }}>{impact.direct_dependants.length}</span>
            </div>
            {impact.direct_dependants.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--silt)" }}>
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
                      borderRadius: "var(--radius-control)",
                      background: "var(--accent-graph-soft)",
                      border: "1px solid var(--accent-graph-border)",
                      color: "var(--bone)",
                      fontSize: "0.73rem",
                      textAlign: "left",
                      cursor: item.path ? "pointer" : "default",
                    }}
                  >
                    <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.path || item.label}
                    </span>
                    <span style={{ fontSize: "0.65rem", color: "var(--accent-graph)", flexShrink: 0 }}>
                      {item.edge_type || "uses"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 2. Potentially affected */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span>2. Files that may be affected</span>
              <span className="mono" style={{ color: "var(--ochre)" }}>{impact.transitive_dependants.length}</span>
            </div>
            {impact.transitive_dependants.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--silt)" }}>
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
                      borderRadius: "var(--radius-control)",
                      background: "var(--ochre-soft)",
                      border: "1px dashed var(--ochre-border)",
                      color: "var(--bone)",
                      fontSize: "0.72rem",
                      textAlign: "left",
                      cursor: item.path ? "pointer" : "default",
                    }}
                  >
                    <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {item.path || item.label}
                    </span>
                    <span style={{ fontSize: "0.64rem", color: "var(--ochre)", flexShrink: 0 }}>Possible</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 3. Tests to inspect */}
          <section style={{ display: "grid", gap: "5px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                <TestTube2 size={11} /> Tests to inspect
              </span>
              <span className="mono" style={{ color: "var(--verdigris)" }}>{impact.test_candidates.length}</span>
            </div>
            {impact.test_candidates.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--silt)" }}>No linked test candidates found.</p>
            ) : (
              <div style={{ display: "grid", gap: "4px" }}>
                {impact.test_candidates.slice(0, 8).map((t, i) => (
                  <div
                    key={`${t.id || t.path || i}`}
                    className="mono"
                    style={{
                      padding: "5px 8px",
                      borderRadius: "var(--radius-control)",
                      background: "var(--verdigris-soft)",
                      border: "1px solid var(--verdigris-border)",
                      fontSize: "0.71rem",
                      color: "var(--bone)",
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
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <span>4. Could not verify</span>
              <span className="mono" style={{ color: "var(--silt)" }}>{impact.unresolved_edges.length}</span>
            </div>
            {impact.unresolved_edges.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--silt)" }}>No unresolved dynamic edges flagged.</p>
            ) : (
              <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--dust)" }}>
                {impact.unresolved_edges.length} edge(s) could not be statically resolved and may still be affected at runtime.
              </p>
            )}
          </section>

          {/* 5. What to check next */}
          {impact.suggested_manual_checks.length > 0 ? (
            <section style={{ display: "grid", gap: "4px", paddingTop: "8px", borderTop: "1px solid var(--border-hairline)" }}>
              <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--silt)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                5. What to check next
              </div>
              <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px", fontSize: "0.71rem", color: "var(--dust)", lineHeight: 1.4 }}>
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
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "0.73rem", color: "var(--bone)", fontWeight: 600 }}>
              <Package size={13} style={{ color: "var(--accent-graph)" }} />
              {dependencyName.trim()}
            </span>
            {depMeta ? (
              <Badge
                tone={depMeta.tone}
                style={{ fontSize: "0.66rem", padding: "1px 7px", fontFamily: "var(--font-sans)", fontWeight: 500 }}
              >
                {depMeta.label}
              </Badge>
            ) : null}
          </div>
          <p style={{ margin: 0, fontSize: "0.73rem", color: "var(--dust)", lineHeight: 1.45 }}>
            {depVerdict.summary}
          </p>
          <EvidenceList
            items={depEvidence}
            emptyText="No qualifying historical package bumps were found in the indexed manifest commits."
          />
          {depVerdict.caveats && depVerdict.caveats.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "3px", fontSize: "0.7rem", color: "var(--silt)" }}>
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
