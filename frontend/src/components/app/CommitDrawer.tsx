"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { apiFetch } from "@/lib/api";
import { useState } from "react";

export interface CommitDetailPayload {
  sha: string;
  parent_shas: string[];
  author_name: string;
  author_email: string;
  authored_at: string;
  committer_name: string;
  committer_at: string;
  message: string;
  files_changed_count: number;
  insertions: number;
  deletions: number;
  files: Array<{
    path: string;
    old_path: string | null;
    change_type: string;
    insertions: number;
    deletions: number;
    is_binary: boolean;
  }>;
  linked_symbols: Array<{
    id: string;
    path: string;
    qualified_name: string;
    kind: string;
    line_start: number;
    line_end: number;
  }>;
}

interface CommitDrawerProps {
  commitSha: string | null;
  repositoryId: string;
  owner: string;
  repo: string;
  onClose: () => void;
}

/**
 * SC-06 / M-11 Commit Drawer: slides from right (240ms), moves focus in, returns on Esc.
 */
export function CommitDrawer({ commitSha, repositoryId, owner, repo, onClose }: CommitDrawerProps) {
  const [detail, setDetail] = useState<CommitDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!commitSha) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    setTimeout(() => closeBtnRef.current?.focus(), 20);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prevFocusRef.current?.focus();
    };
  }, [commitSha, onClose]);

  useEffect(() => {
    if (!commitSha) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch<CommitDetailPayload>(
      `/api/commits/${encodeURIComponent(commitSha)}?repository_id=${encodeURIComponent(repositoryId)}`
    )
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [commitSha, repositoryId]);

  if (!commitSha) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Commit ${commitSha.slice(0, 8)}`}
      data-cursor-ignore="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        justifyContent: "flex-end",
        background: "rgba(11, 10, 9, 0.72)",
      }}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(520px, 96vw)",
          height: "100%",
          background: "var(--soil-2)",
          borderLeft: "1px solid var(--line-strong)",
          padding: "24px",
          overflowY: "auto",
          transition: "transform var(--dur-base) var(--ease-out)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            paddingBottom: "16px",
            borderBottom: "1px solid var(--line)",
          }}
        >
          <div>
            <div className="mono" style={{ fontSize: "0.875rem", color: "var(--ochre)" }}>
              {commitSha.slice(0, 12)}
            </div>
            <div style={{ fontSize: "0.8125rem", color: "var(--silt)" }}>Commit record</div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close commit drawer"
            className="ca-btn ca-btn-secondary"
            style={{ minWidth: "44px", padding: "8px" }}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {loading ? (
          <div className="ca-skeleton" style={{ height: "140px", marginTop: "20px" }} />
        ) : error ? (
          <p style={{ color: "var(--madder)", marginTop: "20px" }}>{error}</p>
        ) : detail ? (
          <div style={{ marginTop: "20px", display: "grid", gap: "20px" }}>
            <div>
              <h2 className="h3-title" style={{ marginBottom: "8px" }}>
                {detail.message}
              </h2>
              <p className="mono" style={{ fontSize: "0.8125rem", color: "var(--dust)", margin: 0 }}>
                {detail.author_name} &lt;{detail.author_email}&gt;
              </p>
              <p className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)", margin: "4px 0 0" }}>
                Authored {new Date(detail.authored_at).toISOString().slice(0, 19).replace("T", " ")} UTC
                {" · "}+{detail.insertions} / -{detail.deletions}
              </p>
              {detail.parent_shas.length > 0 ? (
                <p className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)", margin: "6px 0 0" }}>
                  Parents: {detail.parent_shas.map((p) => p.slice(0, 8)).join(", ")}
                </p>
              ) : null}
            </div>

            <div>
              <h3 style={{ fontSize: "0.875rem", color: "var(--dust)", margin: "0 0 8px" }}>
                Changed files ({detail.files.length})
              </h3>
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {detail.files.map((f) => (
                  <li
                    key={`${f.change_type}-${f.path}`}
                    style={{
                      padding: "8px 0",
                      borderTop: "1px solid var(--line)",
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "12px",
                      fontSize: "0.8125rem",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <Link
                        href={`/r/${owner}/${repo}/explore?file=${encodeURIComponent(f.path)}`}
                        onClick={onClose}
                        className="mono"
                        style={{ textDecoration: "none", color: "var(--bone)", overflowWrap: "anywhere" }}
                      >
                        {f.path}
                      </Link>
                      {f.old_path ? (
                        <div className="mono" style={{ fontSize: "0.75rem", color: "var(--ochre)" }}>
                          renamed from {f.old_path}
                        </div>
                      ) : null}
                    </div>
                    <span className="mono" style={{ color: "var(--silt)", whiteSpace: "nowrap" }}>
                      {f.change_type} +{f.insertions}/-{f.deletions}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {detail.linked_symbols.length > 0 ? (
              <div>
                <h3 style={{ fontSize: "0.875rem", color: "var(--dust)", margin: "0 0 8px" }}>
                  Symbols in touched files
                </h3>
                <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                  {detail.linked_symbols.slice(0, 15).map((s) => (
                    <li
                      key={s.id}
                      style={{
                        padding: "6px 0",
                        borderTop: "1px solid var(--line)",
                        fontSize: "0.8125rem",
                      }}
                    >
                      <Link
                        href={`/r/${owner}/${repo}/explore?file=${encodeURIComponent(s.path)}&line=${s.line_start}&symbol=${encodeURIComponent(s.qualified_name)}`}
                        onClick={onClose}
                        className="mono"
                        style={{ textDecoration: "none", color: "var(--verdigris)" }}
                      >
                        {s.qualified_name}
                      </Link>
                      <span className="mono" style={{ color: "var(--silt)", marginLeft: "8px" }}>
                        {s.kind} · {s.path}:{s.line_start}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
