"use client";

import { Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { apiFetch } from "@/lib/api";
import { navigateWithTransition } from "@/lib/viewTransition";

interface SearchResponse {
  commit_sha: string;
  query: string;
  files: Array<{ id: string; path: string; language: string | null; line_count: number }>;
  symbols: Array<{
    id: string;
    path: string;
    qualified_name: string;
    kind: string;
    line_start: number;
  }>;
  commits: Array<{ sha: string; author_name: string; message: string; authored_at: string }>;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  owner: string;
  repo: string;
  commitSha?: string;
}

/**
 * SC-07 Command Palette built on native <dialog>.
 * Opens via Cmd/Ctrl+K; groups Files, Symbols, Commits; full keyboard navigation.
 */
export function CommandPalette({ open, onClose, owner, repo, commitSha }: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) dlg.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const term = query.trim();
    if (!term) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const byName = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
        const res = await apiFetch<SearchResponse>(
          `/api/repositories/by-name/${byName}/search?q=${encodeURIComponent(term)}&limit=8`
        );
        setResults(res);
        setActiveIndex(0);
      } catch {
        setResults(null);
      } finally {
        setLoading(false);
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [open, query, owner, repo]);

  const flatItems: Array<{ label: string; meta: string; group: string; href: string }> = [];
  if (results) {
    for (const f of results.files) {
      flatItems.push({
        group: "Files",
        label: f.path,
        meta: `${f.language || "text"} · ${f.line_count} lines · @${results.commit_sha.slice(0, 7)}`,
        href: `/r/${owner}/${repo}/explore?file=${encodeURIComponent(f.path)}`,
      });
    }
    for (const s of results.symbols) {
      flatItems.push({
        group: "Symbols",
        label: s.qualified_name,
        meta: `${s.kind} · ${s.path}:${s.line_start}`,
        href: `/r/${owner}/${repo}/explore?file=${encodeURIComponent(s.path)}&line=${s.line_start}&symbol=${encodeURIComponent(s.qualified_name)}`,
      });
    }
    for (const c of results.commits) {
      flatItems.push({
        group: "Commits",
        label: c.message,
        meta: `${c.sha.slice(0, 8)} · ${c.author_name}`,
        href: `/r/${owner}/${repo}/history?commit=${encodeURIComponent(c.sha)}`,
      });
    }
  }

  const navigateItem = (href: string) => {
    onClose();
    navigateWithTransition(router, href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (flatItems.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % flatItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = flatItems[activeIndex];
      if (target) navigateItem(target.href);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-label="Search files, symbols, and commits"
      data-cursor-ignore="true"
      style={{
        width: "min(680px, 92vw)",
        maxHeight: "76vh",
        padding: 0,
        border: "1px solid var(--line-strong)",
        borderRadius: "var(--radius-control)",
        background: "var(--soil-2)",
        color: "var(--bone)",
        margin: "10vh auto auto",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          padding: "12px 16px",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <Search size={16} strokeWidth={1.5} aria-hidden="true" style={{ color: "var(--silt)" }} />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={`Search ${owner}/${repo} files, symbols, commits...`}
          aria-label="Search repository"
          style={{
            flex: 1,
            background: "transparent",
            border: 0,
            outline: "none",
            fontSize: "16px",
            color: "var(--bone)",
          }}
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close search palette"
          style={{
            background: "transparent",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-data)",
            minWidth: "36px",
            minHeight: "36px",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <X size={15} strokeWidth={1.5} />
        </button>
      </div>

      <div style={{ padding: "8px 0 12px", overflowY: "auto", maxHeight: "58vh" }}>
        {!query.trim() ? (
          <p style={{ padding: "12px 16px", margin: 0, color: "var(--silt)", fontSize: "0.875rem" }}>
            Type a file path, symbol name, or commit SHA at{" "}
            <span className="mono">{commitSha ? commitSha.slice(0, 8) : "HEAD"}</span>.
          </p>
        ) : loading ? (
          <p style={{ padding: "12px 16px", margin: 0, color: "var(--dust)", fontSize: "0.875rem" }}>
            Searching indexed records...
          </p>
        ) : flatItems.length === 0 ? (
          <div style={{ padding: "14px 16px", fontSize: "0.875rem", color: "var(--dust)" }}>
            <p style={{ margin: "0 0 4px" }}>
              No indexed files, symbols, or commits matched <span className="mono">“{query}”</span>.
            </p>
            <p style={{ margin: 0, color: "var(--silt)" }}>
              Try a partial filename, function name, or commit author.
            </p>
          </div>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }} role="listbox">
            {flatItems.map((item, idx) => {
              const showHeader = idx === 0 || flatItems[idx - 1].group !== item.group;
              const active = idx === activeIndex;
              return (
                <li key={`${item.group}-${idx}`}>
                  {showHeader ? (
                    <div
                      style={{
                        padding: "8px 16px 4px",
                        fontSize: "0.75rem",
                        color: "var(--silt)",
                        borderTop: idx > 0 ? "1px solid var(--line)" : "none",
                      }}
                    >
                      {item.group}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => navigateItem(item.href)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 16px",
                      background: active ? "var(--soil-1)" : "transparent",
                      border: 0,
                      borderLeft: active ? "2px solid var(--ochre)" : "2px solid transparent",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    <span className="mono" style={{ fontSize: "0.875rem", color: "var(--bone)" }}>
                      {item.label}
                    </span>
                    <span className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
                      {item.meta}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </dialog>
  );
}
