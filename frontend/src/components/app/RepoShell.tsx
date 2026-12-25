"use client";

import { GitBranch, Info, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { CommandPalette } from "@/components/app/CommandPalette";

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
  const statusColor = isReady
    ? "#4ADE80"
    : status === "partial"
    ? "var(--ochre)"
    : status === "failed"
    ? "var(--madder)"
    : "var(--dust)";
  const statusLabel = isReady ? "Indexed" : status || "Indexing";

  return (
    <div style={{ minHeight: "100vh", background: "#09090D", color: "#F3F2F7" }}>
      <header
        style={{
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          background: "#0D0C12",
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
                color: "#F3F2F7",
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
                  background: "rgba(139, 92, 246, 0.16)",
                  border: "1px solid rgba(167, 139, 250, 0.35)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#C4B5FD",
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2L3 7v10l9 5 9-5V7l-9-5z" />
                  <circle cx="12" cy="12" r="2.2" fill="currentColor" />
                </svg>
              </span>
              <span>Commit Archaeology</span>
            </Link>

            <span style={{ color: "rgba(255, 255, 255, 0.16)" }}>|</span>

            <Link
              href={`/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`}
              style={{
                fontFamily: "var(--font-sans)",
                fontWeight: 600,
                fontSize: "0.9rem",
                letterSpacing: "-0.01em",
                textDecoration: "none",
                color: "#E4E3EC",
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
                  color: "#A1A0B0",
                  padding: "3px 8px",
                  borderRadius: "6px",
                  background: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.07)",
                }}
              >
                <GitBranch size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>{branch}</span>
              </span>
            ) : null}

            {commitSha ? (
              <span className="mono" style={{ fontSize: "0.74rem", color: "#717082" }}>
                @{commitSha.slice(0, 7)}
              </span>
            ) : null}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {status ? (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.78rem",
                  fontWeight: 500,
                  color: statusColor,
                  padding: "4px 10px",
                  background: isReady ? "rgba(74, 222, 128, 0.08)" : "rgba(255, 255, 255, 0.04)",
                  border: `1px solid ${isReady ? "rgba(74, 222, 128, 0.22)" : "rgba(255, 255, 255, 0.08)"}`,
                  borderRadius: "999px",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "999px",
                    background: statusColor,
                    boxShadow: isReady ? "0 0 8px rgba(74, 222, 128, 0.7)" : undefined,
                  }}
                />
                <span>{statusLabel}</span>
              </span>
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
                background: "rgba(255, 255, 255, 0.04)",
                border: "1px solid rgba(255, 255, 255, 0.09)",
                borderRadius: "8px",
                color: "#9A99AA",
                fontSize: "0.8125rem",
                cursor: "pointer",
              }}
            >
              <Search size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Search...</span>
              <span
                className="mono"
                style={{
                  color: "#717082",
                  fontSize: "0.7rem",
                  marginLeft: "10px",
                  padding: "1px 5px",
                  borderRadius: "4px",
                  background: "rgba(255, 255, 255, 0.05)",
                }}
              >
                Ctrl K
              </span>
            </button>

            <Link
              href="/limits"
              aria-label="Analysis scope and limitations"
              title="Analysis scope and limitations"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: "34px",
                minWidth: "34px",
                padding: "6px",
                borderRadius: "8px",
                background: "rgba(255, 255, 255, 0.04)",
                border: "1px solid rgba(255, 255, 255, 0.09)",
                color: "#9A99AA",
                textDecoration: "none",
              }}
            >
              <Info size={15} strokeWidth={1.6} aria-hidden="true" />
            </Link>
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
