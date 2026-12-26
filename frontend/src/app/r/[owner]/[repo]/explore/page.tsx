"use client";

import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useMemo, useRef, useState } from "react";

import { RepoShell } from "@/components/app/RepoShell";
import { EvidenceChip } from "@/components/ui/EvidenceChip";
import { apiFetch, type EdgeItem, type SymbolItem, type TreeFileItem } from "@/lib/api";

interface FileContentResponse {
  commit_sha: string;
  file: TreeFileItem & { parser_version: string };
  content: string | null;
  symbols: SymbolItem[];
  edges: EdgeItem[];
}

function ExploreInner({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedPath = searchParams.get("file") || "";
  const selectedLine = Number(searchParams.get("line") || "0");
  const selectedSymbolName = searchParams.get("symbol") || "";

  const [tree, setTree] = useState<TreeFileItem[]>([]);
  const [commitSha, setCommitSha] = useState<string>("");
  const [filterText, setFilterText] = useState("");
  const [fileData, setFileData] = useState<FileContentResponse | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  useEffect(() => {
    apiFetch<{ commit_sha: string; items: TreeFileItem[] }>(
      `/api/repositories/${slug}/tree?limit=500`
    )
      .then((res) => {
        setTree(res.items);
        setCommitSha(res.commit_sha);
        if (!selectedPath && res.items.length > 0) {
          const firstParsed = res.items.find((f) => f.parse_status === "parsed") || res.items[0];
          router.replace(`${basePath}/explore?file=${encodeURIComponent(firstParsed.path)}`);
        }
      })
      .catch((err: Error) => setError(err.message));
  }, [slug, basePath, router, selectedPath]);

  useEffect(() => {
    if (!selectedPath) return;
    apiFetch<FileContentResponse>(
      `/api/repositories/${slug}/files/content?path=${encodeURIComponent(selectedPath)}`
    )
      .then((res) => {
        setFileData(res);
        setCommitSha(res.commit_sha);
        if (selectedSymbolName) {
          const match = res.symbols.find((s) => s.qualified_name === selectedSymbolName);
          setSelectedSymbol(match || res.symbols[0] || null);
        } else {
          setSelectedSymbol(res.symbols[0] || null);
        }
      })
      .catch((err: Error) => setError(err.message));
  }, [slug, selectedPath, selectedSymbolName]);

  useEffect(() => {
    if (selectedLine > 0 && lineRefs.current[selectedLine]) {
      lineRefs.current[selectedLine]?.scrollIntoView({ block: "center", behavior: "auto" });
    }
  }, [selectedLine, fileData]);

  const filteredTree = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return tree;
    return tree.filter((f) => f.path.toLowerCase().includes(q));
  }, [tree, filterText]);

  const groupedFolders = useMemo(() => {
    const map = new Map<string, TreeFileItem[]>();
    for (const f of filteredTree) {
      const idx = f.path.indexOf("/");
      const folder = idx === -1 ? "." : f.path.slice(0, idx);
      const list = map.get(folder) || [];
      list.push(f);
      map.set(folder, list);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (a[0] === ".") return 1;
      if (b[0] === ".") return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [filteredTree]);

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (groupedFolders.length === 0) return;
    const activeFolder = selectedPath.includes("/") ? selectedPath.slice(0, selectedPath.indexOf("/")) : ".";
    setExpandedFolders((prev) => {
      if (Object.keys(prev).length > 0 && prev[activeFolder]) return prev;
      const next = { ...prev };
      if (Object.keys(prev).length === 0) {
        groupedFolders.slice(0, 3).forEach(([folder]) => {
          next[folder] = true;
        });
      }
      if (activeFolder) next[activeFolder] = true;
      return next;
    });
  }, [groupedFolders, selectedPath]);

  const toggleFolder = (folder: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }));
  };

  const openFile = (path: string, line = 0, symName = "") => {
    const params = new URLSearchParams();
    params.set("file", path);
    if (line > 0) params.set("line", String(line));
    if (symName) params.set("symbol", symName);
    router.push(`${basePath}/explore?${params.toString()}`);
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowDown" && idx + 1 < filteredTree.length) {
      e.preventDefault();
      const next = e.currentTarget.parentElement?.nextElementSibling?.querySelector("button");
      (next as HTMLElement | null)?.focus();
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      const prev = e.currentTarget.parentElement?.previousElementSibling?.querySelector("button");
      (prev as HTMLElement | null)?.focus();
    }
  };

  const lines = useMemo(() => {
    if (!fileData?.content) return [];
    return fileData.content.split(/\r?\n/);
  }, [fileData]);

  return (
    <RepoShell owner={owner} repo={repo} commitSha={commitSha} status={error ? "error" : "ready"}>
      <div className="ca-container ca-explore-grid">
        <style jsx global>{`
          .ca-explore-grid {
            display: grid;
            grid-template-columns: minmax(220px, 270px) minmax(0, 1fr) minmax(250px, 330px);
            gap: 0;
            min-height: calc(100svh - 110px);
          }
          @media (max-width: 920px) {
            .ca-explore-grid {
              grid-template-columns: 1fr;
            }
          }
        `}</style>
        {/* Left Rail: File Tree (CP-04) */}
        <aside
          data-cursor-ignore="true"
          aria-label="Repository file tree"
          style={{
            borderRight: "1px solid var(--line)",
            padding: "16px 14px 32px 0",
            overflowY: "auto",
            maxHeight: "calc(100svh - 110px)",
          }}
        >
          <label
            htmlFor="tree-filter"
            style={{ display: "block", fontSize: "0.75rem", color: "var(--silt)", marginBottom: "6px" }}
          >
            Filter files ({filteredTree.length})
          </label>
          <input
            id="tree-filter"
            type="search"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="path/to/file"
            style={{
              width: "100%",
              padding: "8px 10px",
              fontSize: "16px",
              fontFamily: "var(--font-mono)",
              background: "var(--soil-1)",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-control)",
              color: "var(--bone)",
              marginBottom: "12px",
            }}
          />
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "2px" }}>
            {groupedFolders.map(([folder, files]) => {
              const isFiltering = filterText.trim().length > 0;
              const isOpen = isFiltering || Boolean(expandedFolders[folder]);
              return (
                <li key={folder} style={{ marginBottom: "2px" }}>
                  <button
                    type="button"
                    onClick={() => toggleFolder(folder)}
                    aria-expanded={isOpen}
                    className="mono"
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      textAlign: "left",
                      padding: "6px 6px",
                      fontSize: "0.78rem",
                      background: "transparent",
                      border: 0,
                      borderRadius: "var(--radius-data)",
                      color: isOpen ? "var(--bone)" : "var(--dust)",
                      cursor: "pointer",
                    }}
                  >
                    <motion.span
                      animate={{ rotate: isOpen ? 90 : 0 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      style={{ display: "inline-flex", color: "var(--silt)", flexShrink: 0 }}
                    >
                      <ChevronRight size={13} strokeWidth={1.75} />
                    </motion.span>
                    <span style={{ display: "inline-flex", color: "var(--ochre)", flexShrink: 0 }}>
                      {isOpen ? <FolderOpen size={13} strokeWidth={1.5} /> : <Folder size={13} strokeWidth={1.5} />}
                    </span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {folder === "." ? "(root)" : `${folder}/`}
                    </span>
                    <span style={{ marginLeft: "auto", color: "var(--silt)", fontSize: "0.7rem" }}>
                      {files.length}
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen ? (
                      <motion.ul
                        key={`folder-${folder}`}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        style={{
                          listStyle: "none",
                          padding: "0 0 4px 14px",
                          margin: 0,
                          overflow: "hidden",
                        }}
                      >
                        {files.map((f, idx) => {
                          const active = f.path === selectedPath;
                          return (
                            <motion.li
                              key={f.id}
                              initial={{ opacity: 0, x: -4 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{
                                duration: 0.16,
                                delay: Math.min(idx, 8) * 0.02,
                                ease: [0.16, 1, 0.3, 1],
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => openFile(f.path)}
                                onKeyDown={(e) => handleTreeKeyDown(e, idx)}
                                className="mono"
                                style={{
                                  width: "100%",
                                  textAlign: "left",
                                  padding: "5px 8px",
                                  fontSize: "0.8rem",
                                  background: active ? "var(--soil-2)" : "transparent",
                                  border: 0,
                                  borderLeft: active
                                    ? "2px solid var(--verdigris)"
                                    : "2px solid transparent",
                                  color:
                                    f.parse_status === "excluded"
                                      ? "var(--silt)"
                                      : f.parse_status === "partial"
                                      ? "var(--ochre)"
                                      : active
                                      ? "var(--bone)"
                                      : "var(--dust)",
                                  cursor: "pointer",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {f.path}
                              </button>
                            </motion.li>
                          );
                        })}
                      </motion.ul>
                    ) : null}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Centre: Source Viewer (CP-05) */}
        <section
          data-cursor-ignore="true"
          aria-label="Source code viewer"
          style={{
            borderRight: "1px solid var(--line)",
            background: "var(--soil-1)",
            minWidth: 0,
            overflowX: "auto",
          }}
        >
          {fileData ? (
            <>
              <div
                style={{
                  padding: "12px 18px",
                  borderBottom: "1px solid var(--line)",
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "8px",
                  background: "var(--soil-0)",
                }}
              >
                <span className="mono" style={{ fontSize: "0.875rem", color: "var(--bone)" }}>
                  {fileData.file.path}
                </span>
                <span className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
                  {fileData.file.language || "text"} · {fileData.file.line_count} lines ·{" "}
                  {fileData.file.parse_status}
                </span>
              </div>

              {fileData.file.parse_status === "partial" ? (
                <div
                  role="status"
                  style={{
                    padding: "10px 18px",
                    background: "var(--soil-2)",
                    borderBottom: "1px solid var(--ochre)",
                    color: "var(--ochre)",
                    fontSize: "0.8125rem",
                  }}
                >
                  Partial parse: {fileData.file.parse_error || "Syntax error"} (line{" "}
                  {fileData.file.parse_error_line || 1}). Extracted symbols above or around the error
                  remain inspectable.
                </div>
              ) : null}

              {fileData.symbols.length > 0 ? (
                <div
                  style={{
                    padding: "8px 18px",
                    borderBottom: "1px solid var(--line)",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  {fileData.symbols.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSymbol(s);
                        openFile(fileData.file.path, s.line_start, s.qualified_name);
                      }}
                      className="mono"
                      style={{
                        padding: "3px 8px",
                        fontSize: "0.75rem",
                        background: selectedSymbol?.id === s.id ? "var(--soil-2)" : "transparent",
                        border: "1px solid var(--line-strong)",
                        borderRadius: "var(--radius-data)",
                        color: selectedSymbol?.id === s.id ? "var(--verdigris)" : "var(--dust)",
                        cursor: "pointer",
                      }}
                    >
                      {s.qualified_name} :{s.line_start}
                    </button>
                  ))}
                </div>
              ) : null}

              {fileData.file.parse_status === "excluded" || fileData.content === null ? (
                <div style={{ padding: "24px 18px", color: "var(--dust)", fontSize: "0.875rem" }}>
                  This file was excluded from indexing ({fileData.file.excluded_reason || "binary"}).
                </div>
              ) : (
                <div style={{ padding: "12px 0" }}>
                  {lines.map((lineText, idx) => {
                    const lineNo = idx + 1;
                    const highlighted =
                      selectedLine === lineNo ||
                      (selectedSymbol &&
                        selectedLine === 0 &&
                        lineNo >= selectedSymbol.line_start &&
                        lineNo <= selectedSymbol.line_end);
                    return (
                      <div
                        key={lineNo}
                        ref={(el) => {
                          lineRefs.current[lineNo] = el;
                        }}
                        className={highlighted ? "ca-line-highlight" : undefined}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "54px 1fr",
                          paddingInline: "12px",
                          fontFamily: "var(--font-mono)",
                          fontSize: "0.8125rem",
                          lineHeight: 1.55,
                        }}
                      >
                        <a
                          href={`${basePath}/explore?file=${encodeURIComponent(fileData.file.path)}&line=${lineNo}`}
                          onClick={(e) => {
                            e.preventDefault();
                            openFile(fileData.file.path, lineNo, selectedSymbol?.qualified_name || "");
                          }}
                          style={{
                            color: selectedLine === lineNo ? "var(--ochre)" : "var(--silt)",
                            textDecoration: "none",
                            userSelect: "none",
                            textAlign: "right",
                            paddingRight: "14px",
                          }}
                        >
                          {lineNo}
                        </a>
                        <pre style={{ margin: 0, whiteSpace: "pre", overflowX: "visible" }}>
                          {lineText || " "}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div style={{ padding: "24px" }}>
              <div className="ca-skeleton" style={{ height: "220px" }} />
            </div>
          )}
        </section>

        {/* Right Rail: Symbol & Edge Inspector (CP-06) */}
        <aside
          aria-label="Symbol and edge inspector"
          style={{
            padding: "16px 0 32px 18px",
            display: "flex",
            flexDirection: "column",
            gap: "20px",
          }}
        >
          {selectedSymbol ? (
            <div>
              <div className="mono" style={{ fontSize: "0.75rem", color: "var(--verdigris)" }}>
                {selectedSymbol.kind}
              </div>
              <h2 className="h3-title" style={{ marginTop: "4px", overflowWrap: "anywhere" }}>
                {selectedSymbol.qualified_name}
              </h2>
              <p className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)", margin: "6px 0" }}>
                Lines {selectedSymbol.line_start}–{selectedSymbol.line_end} ·{" "}
                {selectedSymbol.parser_version}
              </p>
              {selectedSymbol.signature ? (
                <pre
                  className="mono"
                  style={{
                    padding: "8px 10px",
                    background: "var(--soil-1)",
                    border: "1px solid var(--line)",
                    fontSize: "0.75rem",
                    overflowX: "auto",
                  }}
                >
                  {selectedSymbol.signature}
                </pre>
              ) : null}
              {selectedSymbol.docstring ? (
                <p style={{ fontSize: "0.875rem", color: "var(--dust)", marginTop: "8px" }}>
                  {selectedSymbol.docstring}
                </p>
              ) : null}
            </div>
          ) : (
            <div>
              <h2 className="h3-title">File Inspector</h2>
              <p style={{ fontSize: "0.8125rem", color: "var(--silt)" }}>
                Select a symbol above the source to inspect its span and signature.
              </p>
            </div>
          )}

          {fileData ? (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "10px",
                }}
              >
                <h3 style={{ fontSize: "0.875rem", margin: 0, color: "var(--dust)" }}>
                  Provenance edges ({fileData.edges.length})
                </h3>
                <Link
                  href={`${basePath}/graph?center_path=${encodeURIComponent(fileData.file.path)}`}
                  style={{ fontSize: "0.75rem", color: "var(--verdigris)" }}
                >
                  Open in graph
                </Link>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {fileData.edges.slice(0, 24).map((edge) => (
                  <div key={edge.id} style={{ display: "grid", gap: "4px" }}>
                    <span className="mono" style={{ fontSize: "0.75rem", color: "var(--dust)" }}>
                      {edge.edge_type}: {edge.source_label} → {edge.target_label}
                    </span>
                    <EvidenceChip
                      path={edge.source_path}
                      lineStart={edge.source_line_start}
                      lineEnd={edge.source_line_end}
                      evidenceType={edge.evidence_type}
                      edgeClass={edge.resolution_status}
                      parserVersion={edge.parser_version}
                      onClick={() => openFile(edge.source_path, edge.source_line_start)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </RepoShell>
  );
}

export default function ExplorePage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  return (
    <Suspense fallback={<div className="ca-container" style={{ paddingBlock: "48px" }}>Loading explorer...</div>}>
      <ExploreInner owner={owner} repo={repo} />
    </Suspense>
  );
}
