"use client";

import { ExternalLink, FileCode2, GitCommit, GitPullRequest, MessageSquare, AlertCircle, HelpCircle } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/primitives";
import type { EvidenceClass, EvidenceRecord } from "@/lib/api";

const MAX_EXCERPT = 280;

function truncateExcerpt(text: string): string {
  const clean = text.trim();
  if (clean.length <= MAX_EXCERPT) return clean;
  return `${clean.slice(0, MAX_EXCERPT - 1).trimEnd()}…`;
}

const CLASS_META: Record<
  EvidenceClass,
  { label: string; tone: BadgeTone; borderColor: string; customStyle?: { color: string; background: string; borderColor: string } }
> = {
  direct_source: {
    label: "Direct source",
    tone: "success",
    borderColor: "var(--verdigris-border)",
  },
  historical: {
    label: "Historical",
    tone: "graph",
    borderColor: "var(--accent-graph-border)",
  },
  maintainer_statement: {
    label: "Maintainer quote",
    tone: "neutral",
    borderColor: "var(--edge-incoming-border)",
    customStyle: {
      color: "var(--edge-incoming)",
      background: "var(--edge-incoming-soft)",
      borderColor: "var(--edge-incoming-border)",
    },
  },
  heuristic: {
    label: "Possible match",
    tone: "history",
    borderColor: "var(--ochre-border)",
  },
  missing: {
    label: "Missing data",
    tone: "neutral",
    borderColor: "var(--border-hairline)",
  },
};

function EvidenceIcon({ type }: { type: EvidenceRecord["type"] }) {
  switch (type) {
    case "commit":
      return <GitCommit size={12} strokeWidth={1.8} />;
    case "pull_request":
      return <GitPullRequest size={12} strokeWidth={1.8} />;
    case "comment":
      return <MessageSquare size={12} strokeWidth={1.8} />;
    case "issue":
      return <AlertCircle size={12} strokeWidth={1.8} />;
    case "source_diff":
    case "source_file":
      return <FileCode2 size={12} strokeWidth={1.8} />;
    default:
      return <HelpCircle size={12} strokeWidth={1.8} />;
  }
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function EvidenceItem({ item }: { item: EvidenceRecord }) {
  const meta = CLASS_META[item.evidence_class];
  const dateStr = formatShortDate(item.date);

  return (
    <div
      style={{
        display: "grid",
        gap: "5px",
        padding: "8px 9px",
        borderRadius: "var(--radius-control)",
        background: "var(--bg-panel)",
        border: "1px solid var(--border-hairline)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", flexWrap: "wrap" }}>
        <Badge
          tone={meta.tone}
          style={{
            fontSize: "0.66rem",
            padding: "1px 6px",
            fontFamily: "var(--font-sans)",
            fontWeight: 500,
            ...meta.customStyle,
          }}
        >
          <EvidenceIcon type={item.type} />
          <span>{meta.label}</span>
        </Badge>
        <span style={{ fontSize: "0.66rem", color: "var(--silt)" }}>
          {[item.state, dateStr].filter(Boolean).join(" · ")}
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "6px" }}>
        <div style={{ fontSize: "0.75rem", color: "var(--bone)", lineHeight: 1.38, minWidth: 0, wordBreak: "break-word" }}>
          {item.sha ? (
            <span className="mono" style={{ color: "var(--accent-graph)", marginRight: "5px", fontSize: "0.7rem" }}>
              {item.sha.slice(0, 7)}
            </span>
          ) : null}
          {item.number ? (
            <span className="mono" style={{ color: "var(--accent-graph)", marginRight: "5px", fontSize: "0.7rem" }}>
              #{item.number}
            </span>
          ) : null}
          {item.title}
        </div>
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            aria-label="Open evidence on GitHub"
            title="Open on GitHub"
            style={{ color: "var(--silt)", flexShrink: 0, paddingTop: "1px" }}
          >
            <ExternalLink size={12} strokeWidth={1.7} />
          </a>
        ) : null}
      </div>

      {item.excerpt ? (
        <blockquote
          style={{
            margin: 0,
            padding: "4px 8px",
            borderLeft: `2px solid ${meta.borderColor}`,
            fontSize: "0.71rem",
            lineHeight: 1.4,
            color: "var(--dust)",
            fontStyle: item.evidence_class === "maintainer_statement" ? "italic" : "normal",
            wordBreak: "break-word",
          }}
        >
          “{truncateExcerpt(item.excerpt)}”
        </blockquote>
      ) : null}

      {(item.path || item.match_reason) ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", fontSize: "0.66rem", color: "var(--silt)" }}>
          {item.path ? (
            <span className="mono">
              {item.path}
              {item.line_start ? `:${item.line_start}${item.line_end && item.line_end !== item.line_start ? `–${item.line_end}` : ""}` : ""}
            </span>
          ) : null}
          {item.match_reason ? <span>· {item.match_reason}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function EvidenceList({ items, emptyText }: { items: EvidenceRecord[]; emptyText: string }) {
  if (items.length === 0) {
    return <p style={{ margin: 0, fontSize: "0.73rem", color: "var(--silt)" }}>{emptyText}</p>;
  }
  return (
    <div style={{ display: "grid", gap: "6px" }}>
      {items.map((item, idx) => (
        <EvidenceItem key={`${item.type}-${item.sha || item.number || item.path || idx}-${idx}`} item={item} />
      ))}
    </div>
  );
}
