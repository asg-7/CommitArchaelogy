"use client";

import { useEffect, useMemo, useState } from "react";

import type { CommitItem } from "@/lib/api";

interface StrataTimelineProps {
  commits: CommitItem[];
  selectedSha?: string | null;
  onSelectCommit: (sha: string) => void;
}

/**
 * SC-05 / CP-10 Strata Timeline:
 * - Rows = top-level directories (click to split into children)
 * - X axis = time
 * - Ticks = commits touching that path; height = log-scale lines changed
 * - Ochre filled tick = edit; hollow tick = rename; Bone = selected
 */
export function StrataTimeline({ commits, selectedSha, onSelectCommit }: StrataTimelineProps) {
  const [expandedDir, setExpandedDir] = useState<string | null>(null);
  const [hoveredCommit, setHoveredCommit] = useState<CommitItem | null>(null);
  const [viewMode, setViewMode] = useState<"strata" | "table">("strata");

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setViewMode("table");
    }
  }, []);

  const { rows, minTs, maxTs } = useMemo(() => {
    const dirMap = new Map<
      string,
      Array<{ commit: CommitItem; lines: number; isRename: boolean }>
    >();

    let minT = Infinity;
    let maxT = -Infinity;

    for (const c of commits) {
      const ts = new Date(c.authored_at).getTime();
      if (!Number.isNaN(ts)) {
        minT = Math.min(minT, ts);
        maxT = Math.max(maxT, ts);
      }

      const files = c.files || [];
      if (files.length === 0) {
        const key = ".";
        const list = dirMap.get(key) || [];
        list.push({ commit: c, lines: c.insertions + c.deletions, isRename: false });
        dirMap.set(key, list);
        continue;
      }

      const perRow = new Map<string, { lines: number; isRename: boolean }>();
      for (const f of files) {
        const parts = f.path.split("/");
        let bucket = parts.length > 1 ? parts[0] : ".";
        if (expandedDir && parts[0] === expandedDir && parts.length > 2) {
          bucket = `${parts[0]}/${parts[1]}`;
        }
        const cur = perRow.get(bucket) || { lines: 0, isRename: false };
        cur.lines += f.insertions + f.deletions;
        if (f.change_type === "renamed") cur.isRename = true;
        perRow.set(bucket, cur);
      }

      for (const [bucket, info] of perRow.entries()) {
        const list = dirMap.get(bucket) || [];
        list.push({ commit: c, lines: info.lines, isRename: info.isRename });
        dirMap.set(bucket, list);
      }
    }

    const sortedRows = Array.from(dirMap.entries())
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, 12);

    return {
      rows: sortedRows,
      minTs: minT === Infinity ? Date.now() - 86_400_000 : minT,
      maxTs: maxT === -Infinity ? Date.now() : maxT,
    };
  }, [commits, expandedDir]);

  const spanMs = Math.max(1, maxTs - minTs);

  return (
    <div style={{ display: "grid", gap: "14px" }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: "12px",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", fontSize: "0.8125rem", color: "var(--dust)" }}>
          <span>Tick height = lines changed (log scale)</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span
              style={{
                width: "8px",
                height: "14px",
                background: "var(--ochre)",
                display: "inline-block",
              }}
            />
            Edit
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span
              style={{
                width: "8px",
                height: "14px",
                border: "1.5px solid var(--ochre)",
                display: "inline-block",
              }}
            />
            Rename
          </span>
          {expandedDir ? (
            <button
              type="button"
              onClick={() => setExpandedDir(null)}
              style={{
                background: "transparent",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-data)",
                padding: "2px 8px",
                color: "var(--bone)",
                cursor: "pointer",
                fontSize: "0.75rem",
              }}
            >
              Collapse {expandedDir}/
            </button>
          ) : null}
        </div>

        <div style={{ display: "inline-flex", gap: "6px" }}>
          <button
            type="button"
            onClick={() => setViewMode("strata")}
            className={`ca-btn ${viewMode === "strata" ? "ca-btn-primary" : "ca-btn-secondary"}`}
            style={{ minHeight: "36px", padding: "6px 12px" }}
          >
            Strata
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`ca-btn ${viewMode === "table" ? "ca-btn-primary" : "ca-btn-secondary"}`}
            style={{ minHeight: "36px", padding: "6px 12px" }}
          >
            Table twin ({commits.length})
          </button>
        </div>
      </div>

      {viewMode === "strata" ? (
        <div
          data-cursor-region="true"
          data-cursor="Drag to scrub"
          style={{
            border: "1px solid var(--line)",
            background: "var(--soil-1)",
            borderRadius: "var(--radius-data)",
            padding: "16px",
          }}
        >
          {hoveredCommit ? (
            <div
              className="mono"
              style={{
                padding: "8px 10px",
                marginBottom: "12px",
                background: "var(--soil-2)",
                borderLeft: "2px solid var(--ochre)",
                fontSize: "0.8125rem",
                color: "var(--bone)",
              }}
            >
              {hoveredCommit.sha.slice(0, 8)} · {hoveredCommit.author_name} ·{" "}
              {hoveredCommit.authored_at.slice(0, 10)} · {hoveredCommit.message}
            </div>
          ) : (
            <div className="mono" style={{ padding: "8px 10px", marginBottom: "12px", fontSize: "0.8125rem", color: "var(--silt)" }}>
              {new Date(minTs).toISOString().slice(0, 10)} → {new Date(maxTs).toISOString().slice(0, 10)} ·
              Focus or click any tick to open commit details.
            </div>
          )}

          <div style={{ display: "grid", gap: "10px" }}>
            {rows.map(([dir, entries]) => (
              <div
                key={dir}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(96px, 140px) minmax(0, 1fr)",
                  gap: "12px",
                  alignItems: "center",
                  paddingBlock: "6px",
                  borderTop: "1px solid var(--line)",
                }}
              >
                <button
                  type="button"
                  onClick={() => setExpandedDir((cur) => (cur === dir ? null : dir))}
                  className="mono"
                  title="Click to split directory"
                  style={{
                    textAlign: "left",
                    background: "transparent",
                    border: 0,
                    padding: 0,
                    color: expandedDir === dir ? "var(--ochre)" : "var(--dust)",
                    fontSize: "0.8125rem",
                    cursor: "pointer",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {dir === "." ? "(root)" : `${dir}/`} ({entries.length})
                </button>

                <div
                  style={{
                    position: "relative",
                    height: "30px",
                    background: "var(--soil-0)",
                    borderRadius: "var(--radius-data)",
                  }}
                >
                  {entries.map((item, idx) => {
                    const ts = new Date(item.commit.authored_at).getTime();
                    const pct =
                      spanMs <= 1
                        ? ((idx + 1) / (entries.length + 1)) * 92 + 4
                        : ((ts - minTs) / spanMs) * 92 + 4;
                    const heightPx = Math.max(
                      8,
                      Math.min(26, Math.round(Math.log2(Math.max(1, item.lines) + 1) * 3.5))
                    );
                    const selected = selectedSha === item.commit.sha;
                    return (
                      <button
                        key={`${dir}-${item.commit.sha}-${idx}`}
                        type="button"
                        aria-label={`Commit ${item.commit.sha.slice(0, 8)} ${item.commit.message}`}
                        data-cursor="Open commit"
                        onMouseEnter={() => setHoveredCommit(item.commit)}
                        onFocus={() => setHoveredCommit(item.commit)}
                        onClick={() => onSelectCommit(item.commit.sha)}
                        style={{
                          position: "absolute",
                          left: `${pct}%`,
                          bottom: "2px",
                          transform: "translateX(-50%)",
                          width: selected ? "9px" : "6px",
                          height: `${heightPx}px`,
                          padding: 0,
                          border: item.isRename
                            ? `1.5px solid ${selected ? "#EDE6D5" : "#D49A3A"}`
                            : "none",
                          background: item.isRename
                            ? "transparent"
                            : selected
                            ? "#EDE6D5"
                            : "#D49A3A",
                          cursor: "pointer",
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ overflowX: "auto", border: "1px solid var(--line)", borderRadius: "var(--radius-data)" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--line-strong)", color: "var(--silt)", textAlign: "left" }}>
                <th style={{ padding: "10px 12px" }}>SHA</th>
                <th style={{ padding: "10px 12px" }}>Date</th>
                <th style={{ padding: "10px 12px" }}>Author</th>
                <th style={{ padding: "10px 12px" }}>Message</th>
                <th style={{ padding: "10px 12px" }}>Files / Diff</th>
              </tr>
            </thead>
            <tbody>
              {commits.map((c) => (
                <tr
                  key={c.sha}
                  onClick={() => onSelectCommit(c.sha)}
                  style={{
                    borderBottom: "1px solid var(--line)",
                    background: selectedSha === c.sha ? "var(--soil-2)" : "transparent",
                    cursor: "pointer",
                  }}
                >
                  <td className="mono" style={{ padding: "9px 12px", color: "var(--ochre)" }}>
                    {c.sha.slice(0, 8)}
                  </td>
                  <td className="mono" style={{ padding: "9px 12px", color: "var(--silt)" }}>
                    {c.authored_at.slice(0, 10)}
                  </td>
                  <td style={{ padding: "9px 12px", color: "var(--dust)" }}>{c.author_name}</td>
                  <td style={{ padding: "9px 12px", color: "var(--bone)" }}>{c.message}</td>
                  <td className="mono" style={{ padding: "9px 12px", color: "var(--silt)" }}>
                    {c.files_changed_count} (+{c.insertions}/-{c.deletions})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
