"use client";

import { useEffect, useState } from "react";
import { ThinkingOrb, type OrbState } from "thinking-orbs";

export type IndexingStage =
  | "searching"
  | "working"
  | "connecting"
  | "weaving"
  | "shaping";

const STAGE_ORDER: IndexingStage[] = [
  "searching",
  "working",
  "connecting",
  "weaving",
  "shaping",
];

const STAGE_LABELS: Record<IndexingStage, string> = {
  searching: "Searching repository…",
  working: "Fetching repository files…",
  connecting: "Connecting symbols & imports…",
  weaving: "Weaving dependency graph…",
  shaping: "Shaping architecture network…",
};

export const ORB_TRANSITION_MS = 1100;

export function mapSnapshotStatusToOrbStage(
  status?: string | null,
  hasArch?: boolean
): { stage: IndexingStage; label: string } {
  if (hasArch || status === "ready" || status === "partial" || status === "embedding") {
    return { stage: "shaping", label: STAGE_LABELS.shaping };
  }
  switch (status) {
    case "graphing":
      return { stage: "weaving", label: STAGE_LABELS.weaving };
    case "parsing":
      return { stage: "connecting", label: STAGE_LABELS.connecting };
    case "fetching":
      return { stage: "working", label: STAGE_LABELS.working };
    case "queued":
    default:
      return { stage: "searching", label: STAGE_LABELS.searching };
  }
}

export interface OrbLoaderProps {
  owner: string;
  repo: string;
  status?: string | null;
  hasArch?: boolean;
  filesParsed?: number;
  symbolsCount?: number;
  isExpanding?: boolean;
  onTransitionComplete?: () => void;
}

export function OrbLoader({
  owner,
  repo,
  status,
  hasArch = false,
  filesParsed = 0,
  symbolsCount = 0,
  isExpanding = false,
  onTransitionComplete,
}: OrbLoaderProps) {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [expandingActive, setExpandingActive] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!isExpanding) {
      setExpandingActive(false);
      return;
    }
    if (reducedMotion) {
      onTransitionComplete?.();
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setExpandingActive(true);
    });
    const timer = window.setTimeout(() => {
      onTransitionComplete?.();
    }, ORB_TRANSITION_MS);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [isExpanding, reducedMotion, onTransitionComplete]);

  const { stage, label } = mapSnapshotStatusToOrbStage(status, hasArch || isExpanding);
  const activeIdx = STAGE_ORDER.indexOf(stage);

  const orbTransition = reducedMotion
    ? "none"
    : `transform ${ORB_TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(
        ORB_TRANSITION_MS * 0.85
      )}ms cubic-bezier(0.22, 1, 0.36, 1)`;

  const backdropTransition = reducedMotion
    ? "none"
    : `opacity ${Math.round(ORB_TRANSITION_MS * 0.82)}ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.round(
        ORB_TRANSITION_MS * 0.18
      )}ms`;

  const ringTransition = reducedMotion
    ? "none"
    : `transform ${ORB_TRANSITION_MS}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${ORB_TRANSITION_MS}ms ease-out`;

  return (
    <div
      data-testid="orb-loader"
      data-stage={stage}
      data-expanding={isExpanding ? "true" : "false"}
      aria-busy={!isExpanding}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 30,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "var(--soil-0)",
        opacity: expandingActive ? 0 : 1,
        transition: backdropTransition,
        pointerEvents: isExpanding ? "none" : "auto",
        overflow: "hidden",
        padding: "24px",
      }}
    >
      {/* Expansion rings that bridge the orb into the network canvas */}
      <div
        aria-hidden="true"
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "96px",
          height: "96px",
        }}
      >
        <span
          style={{
            position: "absolute",
            inset: "-16px",
            borderRadius: "9999px",
            border: "1px solid var(--accent-graph-border)",
            transform: expandingActive && !reducedMotion ? "scale(5.2)" : "scale(0.85)",
            opacity: expandingActive ? 0 : 0.25,
            transition: ringTransition,
            pointerEvents: "none",
          }}
        />
        <span
          style={{
            position: "absolute",
            inset: "-34px",
            borderRadius: "9999px",
            border: "1px solid var(--edge-incoming-border)",
            transform: expandingActive && !reducedMotion ? "scale(6.8)" : "scale(0.7)",
            opacity: expandingActive ? 0 : 0.14,
            transition: ringTransition,
            pointerEvents: "none",
          }}
        />

        <div
          style={{
            transform: expandingActive && !reducedMotion ? "scale(3.1)" : "scale(1)",
            opacity: expandingActive ? 0 : 1,
            transition: orbTransition,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ThinkingOrb
            state={stage as OrbState}
            size={64}
            theme="dark"
            color="var(--accent-graph)"
            aria-label={`${label} (${owner}/${repo})`}
          />
        </div>
      </div>

      <div
        style={{
          marginTop: "24px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "10px",
          opacity: expandingActive ? 0 : 1,
          transition: reducedMotion ? "none" : "opacity 240ms ease-out",
        }}
      >
        <p
          aria-live="polite"
          style={{
            margin: 0,
            color: "var(--dust)",
            fontSize: "0.9375rem",
            fontWeight: 500,
            letterSpacing: "-0.01em",
            textAlign: "center",
          }}
        >
          {label}{" "}
          <span style={{ color: "var(--bone)", fontFamily: "var(--font-mono)", fontSize: "0.85em" }}>
            {owner}/{repo}
          </span>
        </p>

        {/* Stage progression indicator */}
        <div
          aria-hidden="true"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          {STAGE_ORDER.map((s, idx) => {
            const isActive = idx === activeIdx;
            const isDone = idx < activeIdx;
            return (
              <span
                key={s}
                title={s}
                style={{
                  width: isActive ? "18px" : "6px",
                  height: "6px",
                  borderRadius: "9999px",
                  backgroundColor: isActive
                    ? "var(--accent-graph)"
                    : isDone
                    ? "var(--accent-graph-border)"
                    : "var(--line-strong)",
                  transition: reducedMotion ? "none" : "all 280ms ease",
                }}
              />
            );
          })}
        </div>

        {(filesParsed > 0 || symbolsCount > 0) && (
          <p
            style={{
              margin: 0,
              color: "var(--silt)",
              fontFamily: "var(--font-mono)",
              fontSize: "0.75rem",
            }}
          >
            {filesParsed > 0 ? `${filesParsed} files parsed` : ""}
            {filesParsed > 0 && symbolsCount > 0 ? " · " : ""}
            {symbolsCount > 0 ? `${symbolsCount} symbols` : ""}
          </p>
        )}
      </div>
    </div>
  );
}
