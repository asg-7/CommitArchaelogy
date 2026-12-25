"use client";

import { Clock, ExternalLink, FileCode2, GitBranch, History, ShieldAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";

import { ChangeInvestigationPanel, type InvestigationHighlight } from "@/components/app/ChangeInvestigationPanel";
import { HistoricalContextPanel } from "@/components/app/HistoricalContextPanel";
import type {
  ArchitectureComponent,
  ArchitectureConnection,
  CommitItem,
} from "@/lib/api";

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
  selectedFileCommit: CommitItem | null;
  commits: CommitItem[];
  isLiveFallback?: boolean;
  roleLabel: string;
  relativeTime: string;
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
  selectedFileCommit,
  commits,
  isLiveFallback,
  roleLabel,
  relativeTime,
  activeTab,
  onChangeTab,
  onFocusComponent,
  onFocusPath,
  onHighlight,
  onClose,
}: ContextInspectorProps) {
  return (
    <motion.aside
      key={component.id}
      aria-label="Component inspector"
      className="ca-inspector-panel"
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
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
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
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
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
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
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            style={{ display: "grid", gap: "16px" }}
          >
            {/* Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "center", minWidth: 0 }}>
                <span
                  style={{
                    width: "34px",
                    height: "34px",
                    borderRadius: "8px",
                    background: "rgba(139, 92, 246, 0.16)",
                    border: "1px solid rgba(167, 139, 250, 0.28)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#C4B5FD",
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
                      color: "#F3F2F7",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {component.file_name}
                  </h3>
                  <div style={{ fontSize: "0.75rem", color: "#8E8D9E" }}>{roleLabel}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onHighlight(null);
                  onClose();
                }}
                aria-label="Close inspector"
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#717082",
                  cursor: "pointer",
                  padding: "4px",
                }}
              >
                <X size={15} strokeWidth={1.7} />
              </button>
            </div>

            <p style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.5, color: "#A1A0B0" }}>
              Located at <span className="mono" style={{ color: "#D4D3E0" }}>{component.path}</span>.{" "}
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
                  borderRadius: "8px",
                  background: "rgba(139, 92, 246, 0.16)",
                  border: "1px solid rgba(167, 139, 250, 0.34)",
                  color: "#F5F3FF",
                  fontSize: "0.79rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <History size={14} strokeWidth={1.8} style={{ color: "#C4B5FD", flexShrink: 0 }} />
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
                  borderRadius: "8px",
                  background: "rgba(251, 191, 36, 0.09)",
                  border: "1px solid rgba(251, 191, 36, 0.28)",
                  color: "#FEF3C7",
                  fontSize: "0.79rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <ShieldAlert size={14} strokeWidth={1.8} style={{ color: "#FBBF24", flexShrink: 0 }} />
                <span>Investigate a change</span>
              </button>
            </div>

            {/* Used by */}
            <div style={{ display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#D4D3E0" }}>Used by</span>
                <span
                  className="mono"
                  style={{
                    fontSize: "0.72rem",
                    padding: "1px 7px",
                    borderRadius: "6px",
                    background: "rgba(139, 92, 246, 0.16)",
                    color: "#C4B5FD",
                  }}
                >
                  {incoming.length}
                </span>
              </div>
              {incoming.length === 0 ? (
                <div style={{ fontSize: "0.76rem", color: "#717082" }}>No incoming static edges.</div>
              ) : (
                <div style={{ display: "grid", gap: "4px" }}>
                  {incoming.slice(0, 8).map((c) => {
                    const src = compById.get(c.source_id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onFocusComponent(c.source_id)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          textAlign: "left",
                          padding: "6px 8px",
                          borderRadius: "7px",
                          background: "rgba(255, 255, 255, 0.03)",
                          border: "1px solid rgba(255, 255, 255, 0.06)",
                          color: "#D4D3E0",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ color: "#60A5FA", fontSize: "0.72rem" }}>↙</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {src?.file_name || c.source_label}
                        </span>
                      </button>
                    );
                  })}
                  {incoming.length > 8 ? (
                    <div style={{ fontSize: "0.72rem", color: "#717082", paddingLeft: "4px" }}>
                      +{incoming.length - 8} more callers
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {/* Uses */}
            <div style={{ display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#D4D3E0" }}>Uses</span>
                <span
                  className="mono"
                  style={{
                    fontSize: "0.72rem",
                    padding: "1px 7px",
                    borderRadius: "6px",
                    background: "rgba(139, 92, 246, 0.16)",
                    color: "#C4B5FD",
                  }}
                >
                  {outgoing.length}
                </span>
              </div>
              {outgoing.length === 0 ? (
                <div style={{ fontSize: "0.76rem", color: "#717082" }}>No outgoing static edges.</div>
              ) : (
                <div style={{ display: "grid", gap: "4px" }}>
                  {outgoing.slice(0, 8).map((c) => {
                    const tgt = compById.get(c.target_id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onFocusComponent(c.target_id)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          textAlign: "left",
                          padding: "6px 8px",
                          borderRadius: "7px",
                          background: "rgba(255, 255, 255, 0.03)",
                          border: "1px solid rgba(255, 255, 255, 0.06)",
                          color: "#D4D3E0",
                          fontSize: "0.78rem",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ color: "#C084FC", fontSize: "0.72rem" }}>↗</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {tgt?.file_name || c.target_label}
                        </span>
                      </button>
                    );
                  })}
                  {outgoing.length > 8 ? (
                    <div style={{ fontSize: "0.72rem", color: "#717082", paddingLeft: "4px" }}>
                      +{outgoing.length - 8} more dependencies
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {/* Last modified */}
            <div style={{ display: "grid", gap: "6px", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.07)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.78rem", color: "#A1A0B0", fontWeight: 600 }}>
                <Clock size={12} strokeWidth={1.7} />
                <span>Last modified</span>
              </div>
              <div style={{ fontSize: "0.78rem", color: "#D4D3E0" }}>{relativeTime}</div>
              <div
                className="mono"
                style={{
                  fontSize: "0.73rem",
                  color: "#8E8D9E",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {(selectedFileCommit?.sha || snapshotSha).slice(0, 7)}
                {selectedFileCommit?.message ? ` · ${selectedFileCommit.message}` : ""}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Actions */}
      <div style={{ display: "grid", gap: "8px", paddingTop: "12px", borderTop: "1px solid rgba(255, 255, 255, 0.07)" }}>
        <a
          href={component.github_url}
          target="_blank"
          rel="noreferrer"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            minHeight: "38px",
            padding: "8px 12px",
            borderRadius: "8px",
            background: "rgba(255, 255, 255, 0.06)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            color: "#F3F2F7",
            fontSize: "0.8rem",
            fontWeight: 500,
            textDecoration: "none",
          }}
        >
          <ExternalLink size={14} strokeWidth={1.7} />
          <span>View on GitHub →</span>
        </a>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem", paddingInline: "2px" }}>
          <Link
            href={`${basePath}/explore?file=${encodeURIComponent(component.path)}`}
            style={{ color: "#9A99AA", textDecoration: "none" }}
          >
            Inspect source
          </Link>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "#7D7C8E" }}>
            <GitBranch size={11} />
            <span className="mono">{snapshotSha.slice(0, 7)}</span>
          </span>
        </div>
      </div>
    </motion.aside>
  );
}
