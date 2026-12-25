"use client";

import { Info, Search } from "lucide-react";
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

  const statusColor =
    status === "ready"
      ? "var(--verdigris)"
      : status === "partial"
      ? "var(--ochre)"
      : status === "failed"
      ? "var(--madder)"
      : "var(--dust)";

  return (
    <div style={{ minHeight: "100vh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <header
        style={{
          borderBottom: "1px solid var(--line)",
          background: "var(--soil-0)",
          position: "sticky",
          top: 0,
          zIndex: 40,
        }}
      >
        <div
          className="ca-container"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            minHeight: "56px",
            paddingBlock: "10px",
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
            <Link
              href="/"
              style={{
                fontSize: "0.8125rem",
                color: "var(--silt)",
                textDecoration: "none",
                fontWeight: 500,
              }}
            >
              Commit Archaeology
            </Link>
            <span style={{ color: "var(--line-strong)" }}>/</span>
            <Link
              href={`/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`}
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: "1.125rem",
                letterSpacing: "-0.02em",
                textDecoration: "none",
                viewTransitionName: "repo-identity",
              }}
            >
              {owner}/{repo}
            </Link>
            {branch ? (
              <span className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)" }}>
                {branch}
              </span>
            ) : null}
            {commitSha ? (
              <span className="mono" style={{ fontSize: "0.78rem", color: "var(--silt)" }}>
                @{commitSha.slice(0, 7)}
              </span>
            ) : null}
            {status ? (
              <span
                className="mono"
                style={{
                  fontSize: "0.72rem",
                  color: statusColor,
                  padding: "2px 7px",
                  border: `1px solid ${statusColor}`,
                  borderRadius: "999px",
                  opacity: 0.9,
                }}
              >
                {status}
              </span>
            ) : null}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open search command palette"
              className="ca-btn ca-btn-secondary"
              style={{
                minHeight: "36px",
                padding: "6px 12px",
                color: "var(--dust)",
                fontSize: "0.8125rem",
              }}
            >
              <Search size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Search</span>
              <span className="mono" style={{ color: "var(--silt)", fontSize: "0.72rem" }}>
                Ctrl K
              </span>
            </button>
            <Link
              href="/limits"
              aria-label="Analysis scope and limitations"
              title="Analysis scope and limitations"
              className="ca-btn ca-btn-secondary"
              style={{
                minHeight: "36px",
                minWidth: "36px",
                padding: "6px",
                color: "var(--silt)",
              }}
            >
              <Info size={15} strokeWidth={1.5} aria-hidden="true" />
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
