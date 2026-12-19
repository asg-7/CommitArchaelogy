"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export type EdgeClass = "direct_static" | "heuristic" | "unresolved";

interface EvidenceChipProps {
  path: string;
  lineStart?: number | null;
  lineEnd?: number | null;
  evidenceType: string;
  parserVersion?: string;
  edgeClass?: EdgeClass;
  onClick?: () => void;
}

const EDGE_CLASS_TEXT: Record<EdgeClass, string> = {
  direct_static: "direct",
  heuristic: "possible",
  unresolved: "unresolved",
};

/**
 * CP-07 EvidenceChip: monospace provenance chip with 2px leading evidence bar (§16).
 */
export function EvidenceChip({
  path,
  lineStart,
  lineEnd,
  evidenceType,
  parserVersion = "ts-0.27.0",
  edgeClass = "direct_static",
  onClick,
}: EvidenceChipProps) {
  const [copied, setCopied] = useState(false);

  const loc =
    lineStart && lineEnd && lineEnd !== lineStart
      ? `${path}:${lineStart}-${lineEnd}`
      : lineStart
      ? `${path}:${lineStart}`
      : path;

  const fullText = `${loc} · ${evidenceType} · ${EDGE_CLASS_TEXT[edgeClass]} · ${parserVersion}`;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(loc);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard unavailable in non-HTTPS contexts
    }
  };

  return (
    <span
      className="ca-evidence-chip"
      data-edge-class={edgeClass}
      style={{ cursor: onClick ? "pointer" : "default" }}
    >
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          style={{
            background: "transparent",
            border: 0,
            padding: 0,
            textAlign: "left",
            cursor: "pointer",
            color: "inherit",
            overflowWrap: "anywhere",
          }}
        >
          {fullText}
        </button>
      ) : (
        <span style={{ overflowWrap: "anywhere" }}>{fullText}</span>
      )}
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Copy location ${loc}`}
        title="Copy location"
        style={{
          background: "transparent",
          border: 0,
          padding: "2px",
          display: "inline-flex",
          alignItems: "center",
          color: "var(--fg-tertiary)",
          cursor: "pointer",
          minWidth: "24px",
          minHeight: "24px",
          justifyContent: "center",
        }}
      >
        {copied ? <Check size={13} strokeWidth={1.5} /> : <Copy size={13} strokeWidth={1.5} />}
      </button>
    </span>
  );
}
