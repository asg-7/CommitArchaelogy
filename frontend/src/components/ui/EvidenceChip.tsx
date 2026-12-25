"use client";

import { Copy } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { useToast } from "@/components/ui/Toast";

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
  const { pushToast } = useToast();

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
      pushToast(`Copied ${loc}`, "success", 2000);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      pushToast("Clipboard unavailable in this browser context", "error");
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
        <AnimatePresence mode="wait" initial={false}>
          {copied ? (
            <motion.svg
              key="check"
              width="13"
              height="13"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.14 }}
              style={{ color: "var(--accent-structure)" }}
            >
              <motion.path
                d="M3.2 8.4L6.4 11.6L12.8 4.8"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              />
            </motion.svg>
          ) : (
            <motion.span
              key="copy"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.12 }}
              style={{ display: "inline-flex", alignItems: "center" }}
            >
              <Copy size={13} strokeWidth={1.5} />
            </motion.span>
          )}
        </AnimatePresence>
      </button>
    </span>
  );
}
