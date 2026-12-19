"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import type { EdgeClass } from "@/components/ui/EvidenceChip";

export interface EvidenceRecord {
  citation_index: number;
  record_type: string;
  record_id: string;
  path?: string;
  line_start?: number | null;
  line_end?: number | null;
  commit_sha?: string;
  snippet?: string;
  edge_class?: EdgeClass | null;
}

interface CitationTextProps {
  text: string;
  evidence: EvidenceRecord[];
  owner: string;
  repo: string;
  onSelectEvidence?: (ev: EvidenceRecord) => void;
}

/**
 * CP-08 CitationMark + M-12 hover preview (120ms delay) with 2px leading evidence bar.
 */
export function CitationText({ text, evidence, owner, repo, onSelectEvidence }: CitationTextProps) {
  const byIdx = new Map<number, EvidenceRecord>();
  for (const ev of evidence) {
    byIdx.set(ev.citation_index, ev);
  }

  const parts = text.split(/(\[\d+\])/g);
  return (
    <span>
      {parts.map((part, i) => {
        const match = /^\[(\d+)\]$/.exec(part);
        if (!match) return <span key={i}>{part}</span>;
        const idx = Number(match[1]);
        const ev = byIdx.get(idx);
        if (!ev) return null;
        return (
          <CitationMark
            key={`${idx}-${i}`}
            ev={ev}
            owner={owner}
            repo={repo}
            onSelect={onSelectEvidence}
          />
        );
      })}
    </span>
  );
}

function CitationMark({
  ev,
  owner,
  repo,
  onSelect,
}: {
  ev: EvidenceRecord;
  owner: string;
  repo: string;
  onSelect?: (ev: EvidenceRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const show = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), 120);
  };
  const hide = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setOpen(false);
  };

  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const href =
    ev.record_type === "commit"
      ? `${basePath}/history?commit=${encodeURIComponent(ev.commit_sha || ev.record_id)}`
      : `${basePath}/explore?file=${encodeURIComponent(ev.path || "")}&line=${ev.line_start || 1}`;

  const barColor =
    ev.edge_class === "unresolved"
      ? "var(--madder)"
      : ev.edge_class === "heuristic"
      ? "var(--dust)"
      : "var(--verdigris)";

  return (
    <span
      style={{ position: "relative", display: "inline-block", marginInline: "2px" }}
      onMouseEnter={show}
      onMouseLeave={hide}
    >
      <Link
        href={href}
        onClick={(e) => {
          if (onSelect) {
            e.preventDefault();
            onSelect(ev);
          }
        }}
        onFocus={show}
        onBlur={hide}
        aria-label={`Citation ${ev.citation_index}: ${ev.path || ev.record_id}`}
        className="mono"
        style={{
          fontSize: "0.75em",
          verticalAlign: "super",
          padding: "1px 5px",
          borderRadius: "var(--radius-data)",
          background: "var(--bg-raised)",
          border: "1px solid var(--border-strong)",
          borderLeft: `2px solid ${barColor}`,
          textDecoration: "none",
          color: "var(--fg-primary)",
        }}
      >
        [{ev.citation_index}]
      </Link>

      {open ? (
        <span
          role="tooltip"
          style={{
            position: "absolute",
            left: 0,
            top: "1.6em",
            zIndex: 60,
            width: "min(340px, 80vw)",
            padding: "10px 12px",
            background: "var(--soil-2)",
            color: "var(--bone)",
            border: "1px solid var(--line-strong)",
            borderLeft: `2px solid ${barColor}`,
            borderRadius: "var(--radius-data)",
            fontSize: "0.78rem",
            lineHeight: 1.4,
            display: "block",
            pointerEvents: "none",
          }}
        >
          <span className="mono" style={{ display: "block", color: "var(--verdigris)", marginBottom: "4px" }}>
            {ev.record_type} · {ev.path || ev.commit_sha?.slice(0, 8)}
            {ev.line_start ? `:${ev.line_start}` : ""}
          </span>
          <span className="mono" style={{ display: "block", color: "var(--dust)", whiteSpace: "pre-wrap" }}>
            {(ev.snippet || "").slice(0, 180)}
          </span>
        </span>
      ) : null}
    </span>
  );
}
