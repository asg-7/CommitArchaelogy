"use client";

import { AlertTriangle, CheckCircle2, Clock, GitBranch, Info, Search, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { CommandPalette } from "@/components/app/CommandPalette";
import { Badge, Button } from "@/components/ui/primitives";

interface RepoShellProps {
  owner: string;
  repo: string;
  branch?: string | null;
  commitSha?: string | null;
  status?: string | null;
  children: React.ReactNode;
}

export function RepoShell({
  owner,
  repo,
  branch,
  commitSha,
  status,
  children,
}: RepoShellProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const isReady = status === "ready";
  const isPartial = status === "partial";
  const isFailed = status === "failed";
  const badgeTone = isReady
    ? "success"
    : isPartial
    ? "history"
    : isFailed
    ? "danger"
    : "neutral";
  const statusLabel = isReady ? "Indexed" : status || "Indexing";

  return (
    <div style={{ minHeight: "100svh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <header
        style={{
          borderBottom: "1px solid var(--line)",
          background: "var(--soil-1)",
          position: "sticky",
          top: 0,
          zIndex: 40,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            minHeight: "52px",
            padding: "8px 18px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
            <Link
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "0.9375rem",
                color: "var(--bone)",
                textDecoration: "none",
                fontWeight: 600,
                letterSpacing: "-0.01em",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "24px",
                  height: "24px",
                  borderRadius: "6px",
                  background: "var(--accent-graph-soft)",
                  border: "1px solid var(--accent-graph-border)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--accent-graph)",
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2L3 7v10l9 5 9-5V7l-9-5z" />
                  <circle cx="12" cy="12" r="2.2" fill="currentColor" />
                </svg>
              </span>
              <span>Commit Archaeology</span>
            </Link>

            <span style={{ color: "var(--line-strong)" }}>|</span>

            <Link
              href={`/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`}
              style={{
                fontFamily: "var(--font-sans)",
                fontWeight: 600,
                fontSize: "0.9rem",
                letterSpacing: "-0.01em",
                textDecoration: "none",
                color: "var(--bone)",
                viewTransitionName: "repo-identity",
              }}
            >
              {owner} / {repo}
            </Link>

            {branch ? (
              <span
                className="mono"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  fontSize: "0.78rem",
                  color: "var(--dust)",
                  padding: "3px 8px",
                  borderRadius: "var(--radius-control)",
                  background: "var(--surface-elevated)",
                  border: "1px solid var(--line)",
                }}
              >
                <GitBranch size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>{branch}</span>
              </span>
            ) : null}

          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {status ? (
              <Badge tone={badgeTone}>
                {isReady ? (
                  <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                ) : isPartial ? (
                  <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />
                ) : isFailed ? (
                  <XCircle size={12} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Clock size={12} strokeWidth={2} aria-hidden="true" />
                )}
                <span>{statusLabel}</span>
              </Badge>
            ) : null}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open search command palette"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                minHeight: "34px",
                padding: "5px 12px",
                background: "var(--surface-elevated)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
                color: "var(--dust)",
                fontSize: "0.8125rem",
                cursor: "pointer",
              }}
            >
              <Search size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Search...</span>
              <span
                className="mono"
                style={{
                  color: "var(--silt)",
                  fontSize: "0.7rem",
                  marginLeft: "10px",
                  padding: "1px 5px",
                  borderRadius: "var(--radius-data)",
                  background: "var(--soil-1)",
                  border: "1px solid var(--line)",
                }}
              >
                Ctrl K
              </span>
            </button>

            <details style={{ position: "relative" }}>
              <summary
                aria-label="Analysis scope and snapshot details"
                style={{
                  cursor: "pointer",
                  listStyle: "none",
                  display: "flex",
                  padding: "8px",
                  color: "var(--dust)",
                }}
              >
                <Info size={16} strokeWidth={1.6} />
              </summary>
              <div
                style={{
                  position: "absolute",
                  right: 0,
                  top: "100%",
                  width: "min(300px, 80vw)",
                  padding: "16px",
                  background: "var(--surface-overlay)",
                  border: "1px solid var(--line-strong)",
                  borderRadius: "var(--radius-sheet)",
                  zIndex: 50,
                  color: "var(--dust)",
                  fontSize: "0.85rem",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <strong style={{ color: "var(--bone)" }}>Analysis scope</strong>
                <p style={{ margin: 0 }}>
                  The map shows statically detected code relationships. Runtime wiring may be unresolved.
                </p>
                {commitSha ? (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span>Snapshot</span>
                    <code className="mono" style={{ overflowWrap: "anywhere", color: "var(--bone)" }}>
                      {commitSha}
                    </code>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => navigator.clipboard?.writeText(commitSha)}
                    >
                      Copy
                    </Button>
                  </div>
                ) : null}
                <Link href="/limits" style={{ color: "var(--verdigris)" }}>
                  Read the full limits
                </Link>
              </div>
            </details>
          </div>
        </div>
      </header>

      <main>{children}</main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        owner={owner}
        repo={repo}
        commitSha={commitSha || undefined}
      />
    </div>
  );
}
