"use client";

import { ExternalLink, FileCode2, GitBranch, History, ShieldAlert, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";

import { ChangeInvestigationPanel, type InvestigationHighlight } from "@/components/app/ChangeInvestigationPanel";
import { HistoricalContextPanel } from "@/components/app/HistoricalContextPanel";
import { Badge, IconButton } from "@/components/ui/primitives";
import type {
  ArchitectureComponent,
  ArchitectureConnection,
  CommitItem,
} from "@/lib/api";
import {
  DURATIONS,
  INSTANT_TRANSITION,
  MOTION_EASE,
  panelSlideVariants,
} from "@/lib/motion";

export type InspectorTab = "details" | "history" | "impact";

interface ContextInspectorProps {
  owner: string;
  repo: string;
  repositoryUrl: string;
  snapshotSha: string;
  basePath: string;
  component: ArchitectureComponent;
  incoming: ArchitectureConnection[];
  outgoing: ArchitectureConnection[];
  compById: Map<string, ArchitectureComponent>;
  commits: CommitItem[];
  isLiveFallback?: boolean;
  roleLabel: string;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onFocusComponent: (id: string) => void;
  onFocusPath: (path: string) => void;
  onHighlight: (highlight: InvestigationHighlight | null) => void;
  onClose: () => void;
}

export function ContextInspector({
  owner,
  repo,
  repositoryUrl,
  snapshotSha,
  basePath,
  component,
  incoming,
  outgoing,
  compById,
  commits,
  isLiveFallback,
  roleLabel,
  activeTab,
  onChangeTab,
  onFocusComponent,
  onFocusPath,
  onHighlight,
  onClose,
}: ContextInspectorProps) {
  const prefersReducedMotion = useReducedMotion();
  const instant = prefersReducedMotion ? INSTANT_TRANSITION : undefined;

  return (
    <motion.aside
      key={component.id}
      aria-label="Component inspector"
      className="ca-inspector-panel"
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={prefersReducedMotion ? INSTANT_TRANSITION : { duration: DURATIONS.panel, ease: MOTION_EASE }}
      style={{
        padding: "16px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "16px",
        overflowY: "auto",
      }}
    >
      <AnimatePresence mode="wait">
        {activeTab === "history" ? (
          <motion.div
            key="history-tab"
            variants={panelSlideVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={instant}
          >
            <HistoricalContextPanel
              owner={owner}
              repo={repo}
              repositoryUrl={repositoryUrl}
              snapshotSha={snapshotSha}
              component={component}
              commits={commits}
              isLiveFallback={isLiveFallback}
              onBack={() => onChangeTab("details")}
            />
          </motion.div>
        ) : activeTab === "impact" ? (
          <motion.div
            key="impact-tab"
            variants={panelSlideVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={instant}
          >
            <ChangeInvestigationPanel
              owner={owner}
              repo={repo}
              repositoryUrl={repositoryUrl}
              snapshotSha={snapshotSha}
              component={component}
              isLiveFallback={isLiveFallback}
              onHighlight={onHighlight}
              onFocusPath={onFocusPath}
              onBack={() => {
                onHighlight(null);
                onChangeTab("details");
              }}
            />
          </motion.div>
        ) : (
          <motion.div
            key="details-tab"
            variants={panelSlideVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={instant}
            style={{ display: "grid", gap: "16px" }}
          >
            {/* Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "center", minWidth: 0 }}>
                <span
                  style={{
                    width: "34px",
                    height: "34px",
                    borderRadius: "var(--radius-control)",
                    background: "var(--accent-graph-soft)",
                    border: "1px solid var(--accent-graph-border)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--accent-graph)",
                    flexShrink: 0,
                  }}
                >
                  <FileCode2 size={17} strokeWidth={1.7} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: "0.95rem",
                      fontWeight: 600,
                      color: "var(--bone)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {component.file_name}
                  </h3>
                  <div style={{ fontSize: "0.75rem", color: "var(--dust)" }}>{roleLabel}</div>
                </div>
              </div>
              <IconButton
                label="Close inspector"
                size="sm"
                onClick={() => {
                  onHighlight(null);
                  onClose();
                }}
              >
                <X size={15} strokeWidth={1.7} />
              </IconButton>
            </div>

            <p style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.5, color: "var(--dust)" }}>
              Located at <span className="mono" style={{ color: "var(--bone)" }}>{component.path}</span>.{" "}
              {component.line_count > 0 ? `${component.line_count} lines.` : ""}
            </p>

            {/* Primary contextual investigation actions */}
            <div style={{ display: "grid", gap: "7px" }}>
              <button
                type="button"
                onClick={() => onChangeTab("history")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  width: "100%",
                  padding: "9px 11px",
                  borderRadius: "var(--radius-control)",
                  background: "var(--accent-graph-soft)",
                  border: "1px solid var(--accent-graph-border)",
                  color: "var(--bone)",
                  fontSize: "0.79rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <History size={14} strokeWidth={1.8} style={{ color: "var(--accent-graph)", flexShrink: 0 }} />
                <span>Why does this exist?</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeTab("impact")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  width: "100%",
                  padding: "9px 11px",
                  borderRadius: "var(--radius-control)",
                  background: "var(--ochre-soft)",
                  border: "1px solid var(--ochre-border)",
                  color: "var(--bone)",
                  fontSize: "0.79rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <ShieldAlert size={14} strokeWidth={1.8} style={{ color: "var(--ochre)", flexShrink: 0 }} />
                <span>Investigate a change</span>
              </button>
            </div>

            {/* Used by */}
            <div style={{ display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--bone)" }}>Used by</span>
                <Badge tone="graph" style={{ fontSize: "0.72rem", padding: "1px 7px" }}>
                  {incoming.length}
                </Badge>
              </div>
              {incoming.length === 0 ? (
                <div style={{ fontSize: "0.76rem", color: "var(--silt)" }}>No incoming static edges.</div>
              ) : (
                <div style={{ display: "grid", gap: "2px" }}>
                  {incoming.slice(0, 8).map((c) => {
                    const src = compById.get(c.source_id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="ca-btn-ghost"
                        onClick={() => onFocusComponent(c.source_id)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          width: "100%",
                          textAlign: "left",
                          padding: "6px 8px",
                          borderRadius: "var(--radius-control)",
                          border: "1px solid transparent",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ color: "var(--edge-incoming)", fontSize: "0.72rem" }}>↙</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {src?.file_name || c.source_label}
                        </span>
                      </button>
                    );
                  })}
                  {incoming.length > 8 ? (
                    <div style={{ fontSize: "0.72rem", color: "var(--silt)", paddingLeft: "8px" }}>
                      +{incoming.length - 8} more callers
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {/* Uses */}
            <div style={{ display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--bone)" }}>Uses</span>
                <Badge tone="graph" style={{ fontSize: "0.72rem", padding: "1px 7px" }}>
                  {outgoing.length}
                </Badge>
              </div>
              {outgoing.length === 0 ? (
                <div style={{ fontSize: "0.76rem", color: "var(--silt)" }}>No outgoing static edges.</div>
              ) : (
                <div style={{ display: "grid", gap: "2px" }}>
                  {outgoing.slice(0, 8).map((c) => {
                    const tgt = compById.get(c.target_id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="ca-btn-ghost"
                        onClick={() => onFocusComponent(c.target_id)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          width: "100%",
                          textAlign: "left",
                          padding: "6px 8px",
                          borderRadius: "var(--radius-control)",
                          border: "1px solid transparent",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ color: "var(--edge-outgoing)", fontSize: "0.72rem" }}>↗</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {tgt?.file_name || c.target_label}
                        </span>
                      </button>
                    );
                  })}
                  {outgoing.length > 8 ? (
                    <div style={{ fontSize: "0.72rem", color: "var(--silt)", paddingLeft: "8px" }}>
                      +{outgoing.length - 8} more dependencies
                    </div>
                  ) : null}
                </div>
              )}
            </div>

          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Actions */}
      <div style={{ display: "grid", gap: "8px", paddingTop: "12px", borderTop: "1px solid var(--border-hairline)" }}>
        <a
          href={component.github_url}
          target="_blank"
          rel="noreferrer"
          className="ca-btn ca-btn-secondary"
          style={{
            minHeight: "38px",
            padding: "8px 12px",
            fontSize: "0.8rem",
            width: "100%",
          }}
        >
          <ExternalLink size={14} strokeWidth={1.7} />
          <span>View on GitHub →</span>
        </a>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem", paddingInline: "2px" }}>
          <Link
            href={`${basePath}/explore?file=${encodeURIComponent(component.path)}`}
            style={{ color: "var(--dust)", textDecoration: "none" }}
          >
            Inspect source
          </Link>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "var(--silt)" }}>
            <GitBranch size={11} />
            <span className="mono">{snapshotSha.slice(0, 7)}</span>
          </span>
        </div>
      </div>
    </motion.aside>
  );
}
