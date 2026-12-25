"use client";

import { Search } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CommandPalette } from "@/components/app/CommandPalette";
import { navigateWithTransition } from "@/lib/viewTransition";

interface RepoShellProps {
  owner: string;
  repo: string;
  commitSha?: string | null;
  status?: string | null;
  children: React.ReactNode;
}

const TABS = [
  { key: "overview", label: "Overview", suffix: "" },
  { key: "explore", label: "Explore", suffix: "/explore" },
  { key: "graph", label: "Graph", suffix: "/graph" },
  { key: "history", label: "History", suffix: "/history" },
  { key: "ask", label: "Ask", suffix: "/ask" },
  { key: "impact", label: "Impact", suffix: "/impact" },
  { key: "signals", label: "Signals", suffix: "/signals" },
];

export function RepoShell({ owner, repo, commitSha, status, children }: RepoShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);

  const base = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const activeKey =
    TABS.find((t) => t.suffix && pathname?.startsWith(`${base}${t.suffix}`))?.key || "overview";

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

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = TABS[(idx + 1) % TABS.length];
      navigateWithTransition(router, `${base}${next.suffix}`);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = TABS[(idx - 1 + TABS.length) % TABS.length];
      navigateWithTransition(router, `${base}${prev.suffix}`);
    }
  };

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
            paddingBlock: "12px 0",
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: "12px", flexWrap: "wrap" }}>
            <Link
              href="/"
              style={{
                fontSize: "0.8125rem",
                color: "var(--silt)",
                textDecoration: "none",
              }}
            >
              Commit Archaeology
            </Link>
            <span style={{ color: "var(--line-strong)" }}>/</span>
            <span
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: "1.25rem",
                letterSpacing: "-0.02em",
                viewTransitionName: "repo-identity",
              }}
            >
              {owner}/{repo}
            </span>
            {commitSha ? (
              <span className="mono" style={{ fontSize: "0.8125rem", color: "var(--silt)" }}>
                @{commitSha.slice(0, 8)}
              </span>
            ) : null}
            {status ? (
              <span className="mono" style={{ fontSize: "0.75rem", color: statusColor }}>
                {status}
              </span>
            ) : null}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Link
              href="/limits"
              style={{ fontSize: "0.8125rem", color: "var(--silt)", textDecoration: "none" }}
            >
              Limits
            </Link>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open search command palette"
              className="ca-btn ca-btn-secondary"
              style={{
                minHeight: "38px",
                padding: "6px 12px",
                color: "var(--dust)",
                fontSize: "0.8125rem",
              }}
            >
              <Search size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Search</span>
              <span className="mono" style={{ color: "var(--silt)", fontSize: "0.75rem" }}>
                Ctrl K
              </span>
            </button>
          </div>
        </div>

        {/* CP-03 Accessible Tab Bar with M-08 shared underline */}
        <nav
          className="ca-container"
          aria-label="Repository investigation views"
          style={{ overflowX: "auto" }}
        >
          <div
            role="tablist"
            style={{
              display: "flex",
              gap: "4px",
              paddingTop: "6px",
            }}
          >
            {TABS.map((t, idx) => {
              const selected = activeKey === t.key;
              return (
                <Link
                  key={t.key}
                  role="tab"
                  aria-selected={selected}
                  href={`${base}${t.suffix}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    navigateWithTransition(router, `${base}${t.suffix}`);
                  }}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  style={{
                    position: "relative",
                    padding: "10px 14px",
                    textDecoration: "none",
                    fontSize: "0.9375rem",
                    fontWeight: selected ? 600 : 400,
                    color: selected ? "var(--bone)" : "var(--dust)",
                    whiteSpace: "nowrap",
                    minHeight: "44px",
                    display: "inline-flex",
                    alignItems: "center",
                  }}
                >
                  {t.label}
                  {selected ? (
                    <motion.span
                      layoutId="repo-tab-underline"
                      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                      style={{
                        position: "absolute",
                        left: 14,
                        right: 14,
                        bottom: 0,
                        height: "2px",
                        background: "var(--ochre)",
                      }}
                    />
                  ) : null}
                </Link>
              );
            })}
          </div>
        </nav>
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
