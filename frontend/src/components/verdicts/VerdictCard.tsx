"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, ExternalLink, LucideLink } from "lucide-react";
import type { VerdictEvidence } from "@/lib/verdicts";

interface VerdictCardProps {
  title: string;
  badge: string;
  badgeColor: "verdigris" | "ochre" | "madder";
  confidence: string;
  confidenceColor: "verdigris" | "ochre" | "madder";
  summary: string;
  caveats: string[];
  evidence: VerdictEvidence[];
  snapshotSha?: string;
  computedAt?: string;
}

/**
 * Shared single-purpose VerdictCard.
 * Color-coded badge, confidence chip, summary, caveats, evidence accordion.
 */
export function VerdictCard({
  title,
  badge,
  badgeColor,
  confidence,
  confidenceColor,
  summary,
  caveats,
  evidence,
  snapshotSha,
  computedAt,
}: VerdictCardProps) {
  const [caveatsOpen, setCaveatsOpen] = useState(true);
  const [evidenceOpen, setEvidenceOpen] = useState(true);

  const BADGE_COLORS: Record<string, string> = {
    verdigris: "var(--verdigris)",
    ochre: "var(--ochre)",
    madder: "var(--madder)",
  };

  return (
    <section
      style={{
        border: "1px solid var(--line-strong)",
        borderRadius: "var(--radius-sheet)",
        background: "var(--soil-1)",
        padding: "32px",
        display: "flex",
        flexDirection: "column",
        gap: "16px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: "10px" }}>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.75rem",
              fontWeight: 600,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: BADGE_COLORS[badgeColor],
              border: `1px solid ${BADGE_COLORS[badgeColor]}`,
              padding: "2px 8px",
              borderRadius: "var(--radius-data)",
            }}
          >
            {badge}
          </span>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.75rem",
              fontWeight: 600,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: BADGE_COLORS[confidenceColor],
              border: `1px solid ${BADGE_COLORS[confidenceColor]}`,
              padding: "2px 8px",
              borderRadius: "var(--radius-data)",
            }}
          >
            confidence: {confidence}
          </span>
        </div>
        {snapshotSha && (
          <span className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
            snapshot: {snapshotSha.slice(0, 8)}
            {computedAt ? ` · ${new Date(computedAt).toLocaleString()}` : ""}
          </span>
        )}
      </div>

      <h2 className="h2-title" style={{ margin: 0 }}>
        {title}
      </h2>

      <p style={{ color: "var(--bone)", lineHeight: 1.6, margin: 0, fontSize: "1.05rem" }}>
        {summary}
      </p>

      {caveats.length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: "12px", marginTop: "4px" }}>
          <button
            type="button"
            onClick={() => setCaveatsOpen((o) => !o)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              color: "var(--dust)",
              fontSize: "0.8125rem",
              marginBottom: "8px",
              cursor: "pointer",
              background: "none",
              border: "none",
              padding: 0,
            }}
          >
            <AlertTriangle size={14} strokeWidth={1.5} />
            <span style={{ fontWeight: 600, color: "var(--bone)" }}>Caveats ({caveats.length})</span>
            <ChevronDown size={14} strokeWidth={1.5} style={{ transform: caveatsOpen ? "rotate(180deg)" : "" }} />
          </button>
          {caveatsOpen && (
            <ul
              style={{
                margin: 0,
                paddingLeft: "18px",
                color: "var(--silt)",
                fontSize: "0.875rem",
                lineHeight: 1.6,
                display: "grid",
                gap: "6px",
              }}
            >
              {caveats.map((c, i) => (
                <li key={i} style={{ margin: 0 }}>
                  {c}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {evidence.length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: "12px", marginTop: "4px" }}>
          <button
            type="button"
            onClick={() => setEvidenceOpen((o) => !o)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              color: "var(--dust)",
              fontSize: "0.8125rem",
              marginBottom: "8px",
              cursor: "pointer",
              background: "none",
              border: "none",
              padding: 0,
            }}
          >
            <LucideLink size={14} strokeWidth={1.5} />
            <span style={{ fontWeight: 600, color: "var(--bone)" }}>Evidence ({evidence.length})</span>
            <ChevronDown size={14} strokeWidth={1.5} style={{ transform: evidenceOpen ? "rotate(180deg)" : "" }} />
          </button>
          {evidenceOpen && (
            <div style={{ display: "grid", gap: "10px" }}>
              {evidence.slice(0, 5).map((e, i) => (
                <div
                  key={i}
                  style={{
                    display: "grid",
                    gap: "6px",
                    padding: "12px 14px",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius-data)",
                    background: "var(--soil-0)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span className="mono" style={{ color: "var(--verdigris)", fontSize: "0.75rem", textTransform: "uppercase" }}>
                        {e.type} · {e.state}
                      </span>
                      <span style={{ color: "var(--bone)", fontWeight: 600, fontSize: "0.9rem" }}>
                        {e.title}
                      </span>
                    </div>
                    {e.url && (
                      <a
                        href={e.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mono"
                        style={{ color: "var(--verdigris)", fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "4px", textDecoration: "none" }}
                      >
                        Source <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                  {e.snippet && (
                    <p style={{ margin: 0, color: "var(--dust)", fontSize: "0.85rem", lineHeight: 1.5 }}>
                      “{e.snippet}”
                    </p>
                  )}
                  <div className="mono" style={{ fontSize: "0.72rem", color: "var(--silt)" }}>
                    {e.date ? `${e.date} · ` : ""}{e.match_reason}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
