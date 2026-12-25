"use client";

import {
  Activity,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCode2,
  Folder,
  FolderOpen,
  Maximize2,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sparkles,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ModeSelector } from "@/components/app/ModeSelector";
import { ContextInspector, type InspectorTab } from "@/components/app/ContextInspector";
import type { InvestigationHighlight } from "@/components/app/ChangeInvestigationPanel";
import { StrataTimeline } from "@/components/app/StrataTimeline";
import {
  type ArchitectureComponent,
  type ArchitectureConnection,
  type ArchitectureResponse,
  type CommitItem,
  type TreeFileItem,
} from "@/lib/api";

interface ArchitectureGraphProps {
  owner: string;
  repo: string;
  data: ArchitectureResponse;
  treeItems?: TreeFileItem[];
  commits?: CommitItem[];
}

interface TreeFolderNode {
  name: string;
  path: string;
  folders: Map<string, TreeFolderNode>;
  files: Array<{ name: string; path: string; componentId?: string }>;
}

const CANVAS_W = 1120;
const CANVAS_H = 700;

function folderLabel(filePath: string): string {
  const parts = filePath.split("/");
  if (parts.length <= 1) return "root";
  return parts.slice(0, -1).join("/");
}

function languageRoleLabel(lang: string, fileName: string): string {
  const lower = lang.toLowerCase();
  if (lower === "tsx" || lower === "jsx") return "React Component";
  if (lower === "typescript") return fileName.startsWith("use") ? "TypeScript Hook" : "TypeScript Module";
  if (lower === "javascript") return "JavaScript Module";
  if (lower === "python") return "Python Module";
  return `${lang || "Source"} File`;
}

export function ArchitectureGraph({
  owner,
  repo,
  data,
  treeItems = [],
  commits = [],
}: ArchitectureGraphProps) {
  const router = useRouter();
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const [mode, setMode] = useState<"structure" | "investigation" | "evolution">("structure");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [fileQuery, setFileQuery] = useState("");
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [hoveredCompId, setHoveredCompId] = useState<string | null>(null);
  const [expandedComponentId, setExpandedComponentId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<ArchitectureConnection | null>(null);
  useEffect(() => {
    const sync = () => { document.documentElement.dataset.pageHidden = String(document.hidden); };
    sync(); document.addEventListener("visibilitychange", sync);
    return () => { document.removeEventListener("visibilitychange", sync); delete document.documentElement.dataset.pageHidden; };
  }, []);
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("details");
  const [investigationHighlight, setInvestigationHighlight] = useState<InvestigationHighlight | null>(null);
  const [showHints, setShowHints] = useState(true);
  const [quickQuestion, setQuickQuestion] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const compById = useMemo(() => {
    const m = new Map<string, ArchitectureComponent>();
    for (const c of data.components) m.set(c.id, c);
    return m;
  }, [data.components]);

  const compByPath = useMemo(() => {
    const m = new Map<string, ArchitectureComponent>();
    for (const c of data.components) m.set(c.path, c);
    return m;
  }, [data.components]);

  // Degree map for ranking hubs
  const degreeMap = useMemo(() => {
    const deg = new Map<string, number>();
    for (const c of data.components) deg.set(c.id, 0);
    for (const e of data.connections) {
      deg.set(e.source_id, (deg.get(e.source_id) || 0) + 1);
      deg.set(e.target_id, (deg.get(e.target_id) || 0) + 1);
    }
    return deg;
  }, [data.components, data.connections]);

  // Default central component (highest degree)
  const defaultHubId = useMemo(() => {
    if (data.components.length === 0) return null;
    let best = data.components[0];
    let bestDeg = degreeMap.get(best.id) || 0;
    for (const c of data.components) {
      const d = degreeMap.get(c.id) || 0;
      if (d > bestDeg) {
        best = c;
        bestDeg = d;
      }
    }
    return best.id;
  }, [data.components, degreeMap]);

  // Topology changes only on explicit expansion from the file tree or search.
  const visibleData = useMemo(() => {
    const ranked = [...data.components].filter(c => (degreeMap.get(c.id) || 0) > 0)
      .sort((a,b) => (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.path.localeCompare(b.path));
    const keepIds = new Set(ranked.slice(0, 52).map(c => c.id));
    if (expandedComponentId && compById.has(expandedComponentId)) keepIds.add(expandedComponentId);
    return { nodes: data.components.filter(c => keepIds.has(c.id)),
      edges: data.connections.filter(e => keepIds.has(e.source_id) && keepIds.has(e.target_id)), keepIds };
  }, [data.components, data.connections, degreeMap, expandedComponentId, compById]);

  // Stable 2D breadth-first layers preserve all observed cycles and cross-links.
  const layout = useMemo(() => {
    const nodes = [...visibleData.nodes].sort((a,b) => a.path.localeCompare(b.path));
    const edges = visibleData.edges;
    const pos = new Map<string, { x: number; y: number; r: number }>();
    const incoming = new Map(nodes.map(n => [n.id, 0]));
    const outgoing = new Map<string, string[]>();
    for (const e of edges) {
      incoming.set(e.target_id, (incoming.get(e.target_id) || 0) + 1);
      outgoing.set(e.source_id, [...(outgoing.get(e.source_id) || []), e.target_id]);
    }
    const entryPaths = new Set(data.summary.entry_points.map(e => e.path));
    const roots = nodes.filter(n => entryPaths.has(n.path) && incoming.get(n.id) === 0);
    if (!roots.length) roots.push(...nodes.filter(n => incoming.get(n.id) === 0));
    if (!roots.length && nodes.length) roots.push([...nodes].sort((a,b) =>
      (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.path.localeCompare(b.path))[0]);
    const levels = new Map<string, number>();
    const queue = roots.map(n => n.id);
    queue.forEach(id => levels.set(id, 0));
    for (let i = 0; i < queue.length; i++) {
      for (const next of outgoing.get(queue[i]) || []) {
        if (!levels.has(next)) { levels.set(next, (levels.get(queue[i]) || 0) + 1); queue.push(next); }
      }
    }
    const groups = new Map<number, typeof nodes>();
    for (const n of nodes) {
      const level = Math.min(5, levels.get(n.id) ?? 5);
      groups.set(level, [...(groups.get(level) || []), n]);
    }
    const maxLevel = Math.max(2, ...groups.keys());
    const step = (CANVAS_W - 200) / maxLevel;
    for (const [level, group] of groups) {
      const columns = Math.ceil(group.length / 10);
      const rows = Math.ceil(group.length / columns);
      const spacing = Math.min(104, step * 0.45 / Math.max(1, columns - 1));
      group.forEach((n, i) => {
        const column = Math.floor(i / rows);
        const row = i % rows;
        pos.set(n.id, {
          x: 100 + level * step + (column - (columns - 1) / 2) * spacing,
          y: 75 + (row + 1) * (CANVAS_H - 225) / (rows + 1),
          r: Math.min(13, Math.max(6.5, 6 + Math.sqrt(degreeMap.get(n.id) || 0) * 1.45)),
        });
      });
    }
    return { pos, edges };
  }, [visibleData, degreeMap, data.summary.entry_points]);

  // Position labels once per layout. Prefer the nearest free space around each node.
  const labelPositions = useMemo(() => {
    type Box = { x: number; y: number; w: number; h: number };
    const placed: Box[] = [];
    const result = new Map<string, { dx: number; dy: number; width: number }>();
    const nodes = [...visibleData.nodes].sort((a, b) =>
      (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.path.localeCompare(b.path));
    const overlaps = (a: Box, b: Box) =>
      Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const obstacles = [...layout.pos.values()].map(p => ({
      x: p.x - p.r - 3, y: p.y - p.r - 3, w: 2 * p.r + 6, h: 2 * p.r + 6
    }));
    for (const node of nodes) {
      const p = layout.pos.get(node.id);
      if (!p) continue;
      const file = node.file_name.length > 26 ? node.file_name.slice(0, 25) + "..." : node.file_name;
      const folder = folderLabel(node.path);
      const folderText = folder.length > 28 ? folder.slice(0, 27) + "..." : folder;
      const w = Math.max(file.length * 7.1, folderText.length * 6.0) + 18;
      const h = 34;
      const gap = p.r + 8;
      const candidates: Box[] = [];
      for (const extra of [0, 20, 42, 68]) {
        for (const [x, y] of [
          [p.x + gap + extra, p.y - h / 2],
          [p.x - gap - extra - w, p.y - h / 2],
          [p.x - w / 2, p.y - gap - extra - h],
          [p.x - w / 2, p.y + gap + extra],
          [p.x + gap + extra, p.y - h - 3],
          [p.x - gap - extra - w, p.y + 3],
        ]) {
          candidates.push({ x: Math.max(4, Math.min(CANVAS_W - w - 4, x)),
            y: Math.max(48, Math.min(CANVAS_H - h - 55, y)), w, h });
        }
      }
      const score = (box: Box) => placed.reduce((n, b) => n + overlaps(box, b) * 12, 0) +
        obstacles.reduce((n, b) => n + overlaps(box, b) * 8, 0) +
        Math.hypot(box.x + w / 2 - p.x, box.y + h / 2 - p.y) * 0.08;
      const box = candidates.reduce((best, candidate) => score(candidate) < score(best) ? candidate : best);
      placed.push(box);
      result.set(node.id, { dx: box.x - p.x + 6, dy: box.y - p.y + 12, width: w });
    }
    return result;
  }, [visibleData.nodes, layout.pos, degreeMap]);

  // Active focus from hover OR locked selection
  const activeCompId = hoveredCompId || selectedCompId;

  const { litEdges, litIncomingNodes, litOutgoingNodes } = useMemo(() => {
    const eSet = new Set<string>();
    const inNodes = new Set<string>();
    const outNodes = new Set<string>();
    if (!activeCompId) {
      return { litEdges: eSet, litIncomingNodes: inNodes, litOutgoingNodes: outNodes };
    }
    for (const e of layout.edges) {
      if (e.target_id === activeCompId) {
        eSet.add(e.id);
        inNodes.add(e.source_id);
      } else if (e.source_id === activeCompId) {
        eSet.add(e.id);
        outNodes.add(e.target_id);
      }
    }
    return { litEdges: eSet, litIncomingNodes: inNodes, litOutgoingNodes: outNodes };
  }, [activeCompId, layout.edges]);

  const searchMatches = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    if (!q) return null;
    const matched = new Set<string>();
    for (const c of data.components) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.file_name.toLowerCase().includes(q) ||
        c.path.toLowerCase().includes(q)
      ) {
        matched.add(c.id);
      }
    }
    return matched;
  }, [data.components, fileQuery]);

  // Build hierarchical file tree for left sidebar
  const fileTreeRoot = useMemo(() => {
    const root: TreeFolderNode = { name: "", path: "", folders: new Map(), files: [] };
    const sourcePaths =
      treeItems.length > 0
        ? treeItems.map((t) => t.path)
        : data.components.map((c) => c.path);

    const q = fileQuery.trim().toLowerCase();
    const filtered = q ? sourcePaths.filter((p) => p.toLowerCase().includes(q)) : sourcePaths;

    for (const p of filtered.slice(0, 260)) {
      const parts = p.split("/").filter(Boolean);
      let curr = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        if (!curr.folders.has(seg)) {
          curr.folders.set(seg, {
            name: seg,
            path: parts.slice(0, i + 1).join("/"),
            folders: new Map(),
            files: [],
          });
        }
        curr = curr.folders.get(seg)!;
      }
      const fileName = parts[parts.length - 1] || p;
      curr.files.push({
        name: fileName,
        path: p,
        componentId: compByPath.get(p)?.id,
      });
    }
    return root;
  }, [treeItems, data.components, fileQuery, compByPath]);

  // Auto-expand folders along selected component's path
  const selectedComp = selectedCompId ? compById.get(selectedCompId) || null : null;
  useEffect(() => {
    if (!selectedComp) return;
    const parts = selectedComp.path.split("/").filter(Boolean);
    if (parts.length <= 1) return;
    setExpandedFolders((prev) => {
      const next = { ...prev };
      for (let i = 0; i < parts.length - 1; i++) {
        next[parts.slice(0, i + 1).join("/")] = true;
      }
      return next;
    });
  }, [selectedComp]);

  const selectedCompConnections = useMemo(() => {
    if (!selectedComp) {
      return { outgoing: [] as ArchitectureConnection[], incoming: [] as ArchitectureConnection[] };
    }
    return {
      outgoing: data.connections.filter((e) => e.source_id === selectedComp.id),
      incoming: data.connections.filter((e) => e.target_id === selectedComp.id),
    };
  }, [selectedComp, data.connections]);

  const focusComponent = (compId: string) => {
    setSelectedEdge(null);
    setInspectorTab("details");
    if (!visibleData.keepIds.has(compId)) setExpandedComponentId(compId);
    setSelectedCompId(compId);
    setShowHints(false);
    setMode("structure");
  };

  const handleQuickAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuestion.trim();
    if (!q) return;
    router.push(`${basePath}/ask?q=${encodeURIComponent(q)}`);
  };

  const cleanSummaryText = useMemo(() => {
    const raw = (data.summary.text || "").replace(/\s*—\s*/g, ", ");
    if (raw.length <= 170) return raw;
    return `${raw.slice(0, 167).trimEnd()}...`;
  }, [data.summary.text]);

  const renderFolder = (folder: TreeFolderNode, depth = 0): React.ReactNode => {
    const sortedFolders = Array.from(folder.folders.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    const sortedFiles = [...folder.files].sort((a, b) => a.name.localeCompare(b.name));

    return (
      <div style={{ display: "grid", gap: "1px" }}>
        {sortedFolders.map((sub) => {
          const isOpen = fileQuery.trim().length > 0 || Boolean(expandedFolders[sub.path]);
          return (
            <div key={sub.path}>
              <button
                type="button"
                onClick={() =>
                  setExpandedFolders((prev) => ({ ...prev, [sub.path]: !prev[sub.path] }))
                }
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: `5px 8px 5px ${8 + depth * 12}px`,
                  background: "transparent",
                  border: 0,
                  borderRadius: "6px",
                  color: isOpen ? "var(--bone)" : "var(--dust)",
                  fontSize: "0.8rem",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                {isOpen ? (
                  <ChevronDown size={13} strokeWidth={1.7} style={{ color: "var(--silt)", flexShrink: 0 }} />
                ) : (
                  <ChevronRight size={13} strokeWidth={1.7} style={{ color: "var(--silt)", flexShrink: 0 }} />
                )}
                {isOpen ? (
                  <FolderOpen size={14} strokeWidth={1.6} style={{ color: "var(--dust)", flexShrink: 0 }} />
                ) : (
                  <Folder size={14} strokeWidth={1.6} style={{ color: "#848394", flexShrink: 0 }} />
                )}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {sub.name}
                </span>
              </button>
              {isOpen ? renderFolder(sub, depth + 1) : null}
            </div>
          );
        })}

        {sortedFiles.map((f) => {
          const isSelected = Boolean(f.componentId && f.componentId === selectedCompId);
          return (
            <button
              key={f.path}
              type="button"
              onClick={() => {
                if (f.componentId) {
                  focusComponent(f.componentId);
                } else {
                  router.push(`${basePath}/explore?file=${encodeURIComponent(f.path)}`);
                }
              }}
              onMouseEnter={() => {
                if (f.componentId && visibleData.keepIds.has(f.componentId)) {
                  setHoveredCompId(f.componentId);
                }
              }}
              onMouseLeave={() => {
                if (f.componentId) setHoveredCompId((cur) => (cur === f.componentId ? null : cur));
              }}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: "7px",
                padding: `5px 8px 5px ${22 + depth * 12}px`,
                background: isSelected ? "rgba(139, 92, 246, 0.16)" : "transparent",
                border: isSelected ? "1px solid rgba(167, 139, 250, 0.25)" : "1px solid transparent",
                borderRadius: "6px",
                color: isSelected ? "#EDE9FE" : f.componentId ? "#C9C8D4" : "var(--silt)",
                fontSize: "0.79rem",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <FileCode2
                size={13}
                strokeWidth={1.6}
                style={{ color: isSelected ? "var(--accent-graph)" : "var(--silt)", flexShrink: 0 }}
              />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {f.name}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="ca-workspace-shell"
      style={{
        display: "flex",
        minHeight: "calc(100vh - 53px)",
        background: "var(--soil-0)",
        color: "var(--bone)",
        position: "relative",
      }}
    >
      <style jsx global>{`
        @keyframes ca-arch-edge-pulse {
          0% {
            stroke-dashoffset: 22;
            opacity: 0.22;
          }
          18% {
            opacity: 0.96;
          }
          78% {
            opacity: 0.96;
          }
          100% {
            stroke-dashoffset: -100;
            opacity: 0.22;
          }
        }
        @keyframes ca-arch-arrow-illuminate {
          0%, 56% {
            opacity: 0.26;
          }
          76% {
            opacity: 1;
          }
          92%, 100% {
            opacity: 0.26;
          }
        }
        @keyframes ca-arch-idle-flow {
          from { stroke-dashoffset: 84; }
          to { stroke-dashoffset: 0; }
        }
        .ca-arch-idle-flow {
          animation: ca-arch-idle-flow 5s linear infinite;
          pointer-events: none;
        }
        html[data-page-hidden="true"] .ca-arch-idle-flow { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) {
          .ca-arch-idle-flow { display: none; animation: none; }
        }
        .ca-arch-pulse-beam {
          animation: ca-arch-edge-pulse 3.2s linear infinite;
        }
        .ca-arch-pulse-arrow {
          animation: ca-arch-arrow-illuminate 3.2s linear infinite;
        }
        html[data-page-hidden="true"] .ca-arch-pulse-beam,
        html[data-page-hidden="true"] .ca-arch-pulse-arrow { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) {
          .ca-arch-pulse-beam {
            animation: none !important;
            stroke-dasharray: none !important;
            stroke-dashoffset: 0 !important;
            opacity: 0.85 !important;
          }
          .ca-arch-pulse-arrow {
            animation: none !important;
            opacity: 0.9 !important;
          }
        }
        .ca-inspector-panel {
          position: absolute;
          top: 14px;
          right: 14px;
          bottom: 64px;
          width: 280px;
          z-index: 12;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.09);
          background: rgba(13, 12, 18, 0.9);
          backdrop-filter: blur(12px);
        }
        @media (max-width: 980px) {
          .ca-workspace-shell {
            flex-direction: column;
          }
          .ca-icon-rail {
            width: 100% !important;
            flex-direction: row !important;
            border-right: none !important;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            padding: 6px 10px !important;
          }
          .ca-repo-sidebar {
            width: 100% !important;
            max-height: 260px;
            border-right: none !important;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          }
          .ca-inspector-panel {
            position: static !important;
            width: 100% !important;
            border-radius: 0 !important;
            border-left: none !important;
            border-top: 1px solid rgba(255, 255, 255, 0.08);
          }
        }
      `}</style>

      {/* Far-left Icon Rail */}
      <nav
        aria-label="Workspace navigation"
        className="ca-icon-rail"
        style={{
          width: "44px",
          flexShrink: 0,
          background: "var(--soil-1)",
          borderRight: "1px solid rgba(255, 255, 255, 0.07)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 0",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            title="Structure graph"
            aria-label="Structure graph"
            onClick={() => setMode("structure")}
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "8px",
              border: mode === "structure" ? "1px solid rgba(167, 139, 250, 0.35)" : "1px solid transparent",
              background: mode === "structure" ? "rgba(139, 92, 246, 0.18)" : "transparent",
              color: mode === "structure" ? "var(--accent-graph)" : "var(--silt)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Network size={16} strokeWidth={1.7} />
          </button>

          <button
            type="button"
            title="Evolution timeline"
            aria-label="Evolution timeline"
            onClick={() => setMode("evolution")}
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "8px",
              border: mode === "evolution" ? "1px solid rgba(167, 139, 250, 0.35)" : "1px solid transparent",
              background: mode === "evolution" ? "rgba(139, 92, 246, 0.18)" : "transparent",
              color: mode === "evolution" ? "var(--accent-graph)" : "var(--silt)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Clock size={16} strokeWidth={1.7} />
          </button>

          <Link
            href={`${basePath}/explore`}
            title="Source explorer"
            aria-label="Source explorer"
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "8px",
              color: "var(--silt)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              textDecoration: "none",
            }}
          >
            <Search size={16} strokeWidth={1.7} />
          </Link>

          <button
            type="button"
            title="Investigations"
            aria-label="Investigations"
            onClick={() => setMode("investigation")}
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "8px",
              border: mode === "investigation" ? "1px solid rgba(167, 139, 250, 0.35)" : "1px solid transparent",
              background: mode === "investigation" ? "rgba(139, 92, 246, 0.18)" : "transparent",
              color: mode === "investigation" ? "var(--accent-graph)" : "var(--silt)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Sparkles size={16} strokeWidth={1.7} />
          </button>

          <Link
            href={`${basePath}/impact`}
            title="Impact trace"
            aria-label="Impact trace"
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "8px",
              color: "var(--silt)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              textDecoration: "none",
            }}
          >
            <Activity size={16} strokeWidth={1.7} />
          </Link>
        </div>

        <Link
          href="/limits"
          title="Analysis limits"
          aria-label="Analysis limits"
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "8px",
            color: "var(--silt)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            textDecoration: "none",
          }}
        >
          <Settings size={16} strokeWidth={1.7} />
        </Link>
      </nav>

      {/* Collapsible Repository Sidebar (compact <=224px to preserve >=75% canvas width) */}
      {sidebarOpen ? (
        <aside
          aria-label="Repository files"
          className="ca-repo-sidebar"
          style={{
            width: "224px",
            flexShrink: 0,
            background: "var(--soil-1)",
            borderRight: "1px solid rgba(255, 255, 255, 0.07)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div style={{ padding: "10px", display: "grid", gap: "8px", overflowY: "auto", maxHeight: "calc(100vh - 230px)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--bone)" }}>
                Explorer
              </span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Collapse repository sidebar"
                title="Collapse sidebar"
                style={{
                  background: "transparent",
                  border: 0,
                  color: "var(--silt)",
                  cursor: "pointer",
                  padding: "3px",
                  display: "inline-flex",
                }}
              >
                <PanelLeftClose size={13} strokeWidth={1.7} />
              </button>
            </div>

            {/* Compact Structure entry */}
            <button
              type="button"
              onClick={() => setMode("structure")}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "6px",
                padding: "6px 8px",
                borderRadius: "6px",
                border: mode === "structure" ? "1px solid rgba(167, 139, 250, 0.35)" : "1px solid rgba(255, 255, 255, 0.06)",
                background: mode === "structure" ? "rgba(139, 92, 246, 0.16)" : "rgba(255, 255, 255, 0.02)",
                color: mode === "structure" ? "#EDE9FE" : "#C9C8D4",
                fontSize: "0.76rem",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <Network size={13} strokeWidth={1.7} style={{ color: "var(--accent-graph)" }} />
                <span>Structure</span>
              </span>
              <span className="mono" style={{ fontSize: "0.68rem", color: "var(--dust)" }}>
                {data.summary.components_count}
              </span>
            </button>

            {/* Compact File search entry */}
            <div style={{ display: "grid", gap: "4px" }}>
              <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#7E7D91", textTransform: "uppercase", letterSpacing: "0.04em", paddingInline: "2px" }}>
                File search
              </div>
              <div style={{ position: "relative" }}>
                <Search
                  size={12}
                  strokeWidth={1.7}
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: "8px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--silt)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  type="search"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="Search files..."
                  aria-label="Search repository files"
                  style={{
                    width: "100%",
                    padding: "5px 8px 5px 25px",
                    fontSize: "0.75rem",
                    background: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "6px",
                    color: "var(--bone)",
                  }}
                />
              </div>
            </div>

            <div style={{ marginTop: "2px" }}>{renderFolder(fileTreeRoot)}</div>
            <details style={{ fontSize: "0.75rem", color: "var(--dust)", padding: "6px 2px" }}>
              <summary style={{ cursor: "pointer" }}>Unconnected files ({data.components.filter(c => !(degreeMap.get(c.id) || 0)).length})</summary>
              <p>No supported static relationship was found in this snapshot.</p>
              {data.components.filter(c => !(degreeMap.get(c.id) || 0)).slice(0, 100).map(c => (
                <button key={c.id} type="button" onClick={() => focusComponent(c.id)}
                  style={{ display: "block", textAlign: "left", color: "var(--dust)", background: "transparent", border: 0, overflowWrap: "anywhere", cursor: "pointer" }}>
                  {c.path}{c.unresolved_count ? " · unresolved references" : ""}
                </button>
              ))}
              {data.components.filter(c => !(degreeMap.get(c.id) || 0)).length > 100 && <p>Use file search for the remaining files.</p>}
            </details>
          </div>

          {/* Compact Investigations & Safe Removal */}
          <div
            style={{
              borderTop: "1px solid rgba(255, 255, 255, 0.07)",
              padding: "10px",
              display: "grid",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "0.7rem", fontWeight: 600, color: "var(--dust)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <Zap size={11} strokeWidth={1.8} style={{ color: "#FBBF24" }} />
              <span>Investigations</span>
            </div>
            <div style={{ display: "grid", gap: "3px" }}>
              <button
                type="button"
                onClick={() => {
                  const target = selectedCompId || defaultHubId;
                  if (target) setSelectedCompId(target);
                  setInspectorTab("history");
                }}
                style={{
                  padding: "5px 7px",
                  borderRadius: "5px",
                  background: inspectorTab === "history" && selectedCompId ? "rgba(139, 92, 246, 0.16)" : "rgba(255, 255, 255, 0.025)",
                  border: inspectorTab === "history" && selectedCompId ? "1px solid rgba(167, 139, 250, 0.3)" : "1px solid rgba(255, 255, 255, 0.05)",
                  color: "var(--bone)",
                  fontSize: "0.73rem",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                Why does this exist?
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = selectedCompId || defaultHubId;
                  if (target) setSelectedCompId(target);
                  setInspectorTab("impact");
                }}
                style={{
                  padding: "5px 7px",
                  borderRadius: "5px",
                  background: inspectorTab === "impact" && selectedCompId ? "rgba(251, 191, 36, 0.12)" : "rgba(255, 255, 255, 0.025)",
                  border: inspectorTab === "impact" && selectedCompId ? "1px solid rgba(251, 191, 36, 0.28)" : "1px solid rgba(255, 255, 255, 0.05)",
                  color: "var(--bone)",
                  fontSize: "0.73rem",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                What happens if I change this?
              </button>
            </div>

            <div
              style={{
                marginTop: "2px",
                padding: "6px 7px",
                borderRadius: "6px",
                background: "rgba(139, 92, 246, 0.07)",
                border: "1px solid rgba(167, 139, 250, 0.18)",
                display: "grid",
                gap: "3px",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const target = selectedCompId || defaultHubId;
                  if (target) setSelectedCompId(target);
                  setInspectorTab("impact");
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  background: "transparent",
                  border: 0,
                  padding: 0,
                  color: "#EDE9FE",
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span>Safe Removal</span>
                <span
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "999px",
                    background: "var(--accent-graph)",
                    flexShrink: 0,
                  }}
                />
              </button>
              <p style={{ margin: 0, fontSize: "0.66rem", lineHeight: 1.35, color: "var(--dust)" }}>
                Static references only — dynamic imports and runtime wiring are not detected.
              </p>
            </div>
          </div>
        </aside>
      ) : (
        <div
          style={{
            background: "var(--soil-1)",
            borderRight: "1px solid rgba(255, 255, 255, 0.07)",
            padding: "12px 6px",
          }}
        >
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Expand repository sidebar"
            title="Expand repository sidebar"
            style={{
              background: "transparent",
              border: 0,
              color: "var(--dust)",
              cursor: "pointer",
              padding: "4px",
              display: "inline-flex",
            }}
          >
            <PanelLeftOpen size={15} strokeWidth={1.7} />
          </button>
        </div>
      )}

      {/* Center Stage */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          position: "relative",
          background:
            "radial-gradient(circle at 50% 44%, rgba(124, 58, 237, 0.13) 0%, rgba(17, 24, 39, 0.12) 42%, var(--soil-0) 76%)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Top-center Segmented Mode Switch */}
        <div
          style={{
            position: "relative",
            zIndex: 10,
            display: "flex",
            justifyContent: "center",
            paddingTop: "14px",
            pointerEvents: "none",
          }}
        >
          <ModeSelector value={mode} onChange={setMode} />
        </div>

        {mode === "structure" ? (
          <div
            style={{
              position: "relative",
              flex: 1,
              minHeight: "540px",
              userSelect: "none",
            }}
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest("[data-graph-interactive='true']")) return;
              dragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origX: pan.x,
                origY: pan.y,
              };
            }}
            onMouseMove={(e) => {
              if (!dragRef.current.active) return;
              setPan({
                x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
                y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
              });
            }}
            onMouseUp={() => {
              dragRef.current.active = false;
            }}
            onMouseLeave={() => {
              dragRef.current.active = false;
            }}
            onWheel={(e) => {
              if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
                const factor = e.deltaY < 0 ? 0.08 : -0.08;
                setZoom((z) => Math.max(0.55, Math.min(1.9, Number((z + factor).toFixed(2)))));
              }
            }}
          >
            {/* Onboarding Callouts (dismissed on node click) */}
            {showHints ? (
              <div
                style={{
                  position: "absolute",
                  inset: "16px 24px auto 24px",
                  zIndex: 6,
                  display: "flex",
                  justifyContent: "space-between",
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{
                    padding: "6px 12px",
                    borderRadius: "8px",
                    background: "rgba(18, 17, 25, 0.86)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#D4D3E0",
                    fontSize: "0.75rem",
                  }}
                >
                  Arrows show dependency direction
                </div>
                <div
                  style={{
                    padding: "6px 12px",
                    borderRadius: "8px",
                    background: "rgba(18, 17, 25, 0.86)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    color: "#D4D3E0",
                    fontSize: "0.75rem",
                  }}
                >
                  Click to inspect a component
                </div>
              </div>
            ) : null}

            {/* Spatial Node-and-Edge SVG Graph */}
            <svg
              role="img"
              aria-label={`Architecture graph for ${owner}/${repo} with ${visibleData.nodes.length} visible components and ${layout.edges.length} connections`}
              viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
              style={{
                width: "100%",
                height: "100%",
                minHeight: "520px",
                display: "block",
                cursor: "grab",
              }}
              onClick={() => {
                setSelectedCompId(null);
              }}
            >
              <defs>
                <filter id="ca-node-glow" x="-80%" y="-80%" width="260%" height="260%">
                  <feGaussianBlur stdDeviation="5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>

                <filter id="ca-edge-glow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.8" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <motion.g
                animate={{ x: pan.x, y: pan.y, scale: zoom }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: `${CANVAS_W / 2}px ${CANVAS_H / 2}px` }}
              >
                {/* Edges retain visible direction and a subtle source-to-target flow at rest. */}
                {layout.edges.map((e, idx) => {
                  const s = layout.pos.get(e.source_id);
                  const t = layout.pos.get(e.target_id);
                  if (!s || !t) return null;

                  const dx = t.x - s.x;
                  const dy = t.y - s.y;
                  const len = Math.sqrt(dx * dx + dy * dy) || 1;
                  const curveSign = idx % 2 === 0 ? 1 : -1;
                  const offset = Math.min(28, len * 0.14) * curveSign;
                  const cx = (s.x + t.x) / 2 - (dy / len) * offset;
                  const cy = (s.y + t.y) / 2 + (dx / len) * offset;
                  const pathD = `M ${s.x} ${s.y} Q ${cx} ${cy} ${t.x} ${t.y}`;

                  const isLit = litEdges.has(e.id);
                  const isIncoming = isLit && e.target_id === activeCompId;
                  const isOutgoing = isLit && e.source_id === activeCompId;
                  const isHeuristic = e.resolution_status !== "direct_static";

                  const pulseColor = isIncoming
                    ? "var(--edge-incoming)"
                    : isOutgoing
                    ? "var(--edge-outgoing)"
                    : isHeuristic
                    ? "#FBBF24"
                    : "var(--accent-graph)";

                  const tx = t.x - cx;
                  const ty = t.y - cy;
                  const tLen = Math.sqrt(tx * tx + ty * ty) || 1;
                  const ux = tx / tLen;
                  const uy = ty / tLen;
                  const tipDist = t.r + 5;
                  const ax = t.x - ux * tipDist;
                  const ay = t.y - uy * tipDist;
                  const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
                  const delaySec = -((idx % 9) * 0.35);
                  const edgeOpacity = isLit ? 1 : activeCompId ? 0.48 : 1;

                  return (
                    <g key={e.id} opacity={edgeOpacity} onClick={ev => {
                      ev.stopPropagation(); setSelectedEdge(e); setSelectedCompId(null);
                    }}>
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={10} style={{ cursor: "pointer" }} />
                      {/* Base hairline guide track */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isLit ? pulseColor : isHeuristic ? "#D49A3A" : "var(--edge-idle)"}
                        strokeWidth={isLit ? 1.6 : 1.5}
                        strokeDasharray={isHeuristic ? "4 4" : undefined}
                        opacity={isLit ? 0.55 : 1}
                      />
                      {!activeCompId && !isHeuristic && <path
                        d={pathD} pathLength={100} fill="none" stroke="var(--accent-graph)"
                        strokeWidth={2} strokeLinecap="round" strokeDasharray="9 75"
                        className="ca-arch-idle-flow" opacity={0.8}
                        style={{ animationDelay: `${delaySec}s` }}
                      />}
                      {/* Slow travelling light pulse strictly from source -> target */}
                      {isLit && <path
                        d={pathD}
                        pathLength={100}
                        fill="none"
                        stroke={pulseColor}
                        strokeWidth={isLit ? 2.3 : 1.5}
                        strokeLinecap="round"
                        strokeDasharray="22 78"
                        filter={isLit ? "url(#ca-edge-glow)" : undefined}
                        className="ca-arch-pulse-beam"
                        style={{ animationDelay: `${delaySec}s` }}
                      />}
                      {/* Arrowhead illuminates as pulse arrives */}
                      <polygon
                        points="0,-3.5 7,0 0,3.5"
                        fill={pulseColor}
                        transform={`translate(${ax}, ${ay}) rotate(${angleDeg})`}
                        className={isLit ? "ca-arch-pulse-arrow" : undefined}
                        style={{ animationDelay: `${delaySec}s` }}
                      />
                    </g>
                  );
                })}

                {/* Nodes */}
                {visibleData.nodes.map((comp) => {
                  const p = layout.pos.get(comp.id);
                  if (!p) return null;

                  const isActive = comp.id === activeCompId;
                  const isIn = litIncomingNodes.has(comp.id);
                  const isOut = litOutgoingNodes.has(comp.id);
                  const isSearchHit = searchMatches ? searchMatches.has(comp.id) : false;
                  const isInvDirect = investigationHighlight?.directPaths.has(comp.path) ?? false;
                  const isInvTransitive = investigationHighlight?.transitivePaths.has(comp.path) ?? false;
                  const isInvUnresolved = investigationHighlight?.unresolvedPaths.has(comp.path) ?? false;
                  const hasInv = Boolean(investigationHighlight);
                  const isLit = hasInv
                    ? isActive || isInvDirect || isInvTransitive || isInvUnresolved
                    : isActive || isIn || isOut || isSearchHit;
                  const isDimmed = (hasInv || Boolean(activeCompId)) && !isLit;

                  const nodeColor = isActive
                    ? "var(--accent-graph)"
                    : hasInv
                    ? isInvDirect
                      ? "var(--accent-graph)"
                      : isInvTransitive
                      ? "#FBBF24"
                      : isInvUnresolved
                      ? "#A1A1AA"
                      : "#5B5A70"
                    : isIn
                    ? "var(--edge-incoming)"
                    : isOut
                    ? "var(--edge-outgoing)"
                    : isSearchHit
                    ? "#FBBF24"
                    : "#817598";

                  const haloColor = isActive
                    ? "rgba(167, 139, 250, 0.28)"
                    : hasInv
                    ? isInvDirect
                      ? "rgba(167, 139, 250, 0.26)"
                      : isInvTransitive
                      ? "rgba(251, 191, 36, 0.22)"
                      : "transparent"
                    : isIn
                    ? "rgba(96, 165, 250, 0.24)"
                    : isOut
                    ? "rgba(192, 132, 252, 0.24)"
                    : "transparent";

                  const radius = isActive ? Math.max(13, p.r + 3) : isLit ? Math.max(9.5, p.r + 1) : p.r;
                  const displayFile = comp.file_name.length > 26
                    ? `${comp.file_name.slice(0, 25)}...` : comp.file_name;
                  const subFolder = folderLabel(comp.path);
                  const displayFolder = subFolder.length > 28 ? `${subFolder.slice(0, 27)}...` : subFolder;
                  const label = labelPositions.get(comp.id);

                  return (
                    <g
                      key={comp.id}
                      data-graph-interactive="true"
                      transform={`translate(${p.x}, ${p.y})`}
                      onMouseEnter={() => setHoveredCompId(comp.id)}
                      onMouseLeave={() => setHoveredCompId((cur) => (cur === comp.id ? null : cur))}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        focusComponent(comp.id);
                      }}
                      style={{
                        cursor: "pointer",
                        opacity: isDimmed ? 0.72 : 1,
                        transition: "opacity 180ms ease",
                      }}
                    >
                      {/* Invisible hit area */}
                      <circle r={radius + 10} fill="transparent" />

                      {/* Outer glow halo */}
                      {isLit ? (
                        <circle
                          r={radius + 7}
                          fill={haloColor}
                          filter="url(#ca-node-glow)"
                        />
                      ) : null}

                      {/* Core circle */}
                      <circle
                        r={radius}
                        fill={nodeColor}
                        stroke={isActive ? "#EDE9FE" : isLit ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.14)"}
                        strokeWidth={isActive ? 1.8 : 1}
                        filter={isLit ? "url(#ca-node-glow)" : undefined}
                      />

                      {/* Floating node label */}
                      {label ? (
                        <g transform={`translate(${label.dx}, ${label.dy})`} style={{ pointerEvents: "none" }}>
                          <rect
                            x={-6}
                            y={-12}
                            width={label.width}
                            height={34}
                            rx={6}
                            fill="var(--soil-1)"
                            stroke="rgba(255, 255, 255, 0.09)"
                            strokeWidth={1}
                          />
                          <text
                            x={2}
                            y={2}
                            fill="var(--bone)"
                            fontSize="11.5"
                            fontWeight="600"
                            fontFamily="var(--font-sans)"
                          >
                            {displayFile}
                          </text>
                          <text
                            x={2}
                            y={15}
                            fill="var(--dust)"
                            fontSize="9.5"
                            fontFamily="var(--font-mono)"
                          >
                            {displayFolder}
                          </text>
                        </g>
                      ) : null}
                    </g>
                  );
                })}
              </motion.g>
            </svg>

            {/* Bottom-Left Floating "How {repo} works" Summary Card */}
            <div
              data-graph-interactive="true"
              style={{
                position: "absolute",
                left: "18px",
                bottom: "18px",
                zIndex: 8,
                maxWidth: "460px",
                padding: "14px 18px",
                borderRadius: "12px",
                background: "rgba(15, 14, 21, 0.9)",
                border: "1px solid rgba(255, 255, 255, 0.09)",
                backdropFilter: "blur(12px)",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "16px",
              }}
            >
              <div style={{ flex: "1 1 220px", display: "grid", gap: "6px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.84rem", fontWeight: 600, color: "var(--bone)" }}>
                  <Sparkles size={13} strokeWidth={1.8} style={{ color: "var(--accent-graph)" }} />
                  <span>How {repo} works</span>
                </div>
                <p style={{ margin: 0, fontSize: "0.76rem", lineHeight: 1.5, color: "var(--dust)" }}>
                  {cleanSummaryText}
                </p>
                {data.summary.entry_points.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "5px", marginTop: "2px" }}>
                    <span style={{ fontSize: "0.68rem", color: "var(--silt)" }}>Entry:</span>
                    {data.summary.entry_points.slice(0, 3).map((ep) => {
                      const target = compByPath.get(ep.path);
                      return (
                        <button
                          key={ep.path}
                          type="button"
                          onClick={() => target && focusComponent(target.id)}
                          className="mono"
                          style={{
                            fontSize: "0.68rem",
                            padding: "1px 6px",
                            borderRadius: "4px",
                            background: "rgba(139, 92, 246, 0.14)",
                            border: "1px solid rgba(167, 139, 250, 0.25)",
                            color: "var(--accent-graph)",
                            cursor: target ? "pointer" : "default",
                          }}
                        >
                          {ep.file}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "18px",
                  paddingLeft: "14px",
                  borderLeft: "1px solid rgba(255, 255, 255, 0.08)",
                }}
              >
                <div>
                  <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--accent-graph)" }}>
                    {data.summary.components_count}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--dust)" }}>Components</div>
                </div>
                <div>
                  <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--accent-graph)" }}>
                    {data.summary.connections_count}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--dust)" }}>Connections</div>
                </div>
              </div>
            </div>

            {/* Bottom-Right Zoom & Fit Controls */}
            <div
              data-graph-interactive="true"
              style={{
                position: "absolute",
                right: "18px",
                bottom: "18px",
                zIndex: 8,
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "4px",
                borderRadius: "10px",
                background: "rgba(15, 14, 21, 0.9)",
                border: "1px solid rgba(255, 255, 255, 0.09)",
              }}
            >
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))}
                style={{
                  width: "30px",
                  height: "30px",
                  borderRadius: "7px",
                  border: 0,
                  background: "transparent",
                  color: "#C9C8D4",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <ZoomIn size={14} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
                style={{
                  width: "30px",
                  height: "30px",
                  borderRadius: "7px",
                  border: 0,
                  background: "transparent",
                  color: "#C9C8D4",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <ZoomOut size={14} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                aria-label="Reset and fit graph"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                style={{
                  height: "30px",
                  padding: "0 10px",
                  borderRadius: "7px",
                  border: 0,
                  background: "rgba(255, 255, 255, 0.05)",
                  color: "var(--bone)",
                  fontSize: "0.75rem",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  cursor: "pointer",
                }}
              >
                <Maximize2 size={12} strokeWidth={1.7} />
                <span>Fit</span>
              </button>
            </div>
          </div>
        ) : mode === "investigation" ? (
          <div style={{ padding: "32px 28px", maxWidth: "720px", margin: "0 auto", width: "100%", display: "grid", gap: "20px" }}>
            <div style={{ display: "grid", gap: "6px" }}>
              <h2 className="h2-title" style={{ fontSize: "1.4rem" }}>Ask with receipts</h2>
              <p style={{ margin: 0, color: "var(--dust)", fontSize: "0.9rem" }}>
                Ask any question about {owner}/{repo}. Every claim points back to a file and commit.
              </p>
            </div>

            <form onSubmit={handleQuickAsk} style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                type="text"
                value={quickQuestion}
                onChange={(e) => setQuickQuestion(e.target.value)}
                placeholder={`Ask about ${selectedComp?.file_name || repo}...`}
                aria-label={`Ask a question about ${owner}/${repo}`}
                style={{
                  flex: "1 1 260px",
                  minHeight: "42px",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  background: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  color: "var(--bone)",
                  fontSize: "0.9rem",
                }}
              />
              <button
                type="submit"
                style={{
                  minHeight: "42px",
                  padding: "8px 16px",
                  borderRadius: "8px",
                  border: "1px solid rgba(167, 139, 250, 0.4)",
                  background: "rgba(139, 92, 246, 0.25)",
                  color: "#F5F3FF",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Ask
              </button>
            </form>

            <div style={{ display: "grid", gap: "8px" }}>
              <div style={{ fontSize: "0.78rem", color: "var(--dust)" }}>Quick investigations</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                <Link
                  href={`${basePath}/ask?q=${encodeURIComponent(`How does ${selectedComp?.file_name || repo} work?`)}`}
                  style={{
                    padding: "8px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    color: "#D4D3E0",
                    fontSize: "0.8rem",
                    textDecoration: "none",
                  }}
                >
                  How does {selectedComp?.file_name || repo} work?
                </Link>
                <Link
                  href={`${basePath}/impact`}
                  style={{
                    padding: "8px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    color: "#D4D3E0",
                    fontSize: "0.8rem",
                    textDecoration: "none",
                  }}
                >
                  Trace dependency impact
                </Link>
                <Link
                  href={`${basePath}/signals`}
                  style={{
                    padding: "8px 12px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    color: "#D4D3E0",
                    fontSize: "0.8rem",
                    textDecoration: "none",
                  }}
                >
                  View codebase signals
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ padding: "24px 28px", overflowY: "auto", display: "grid", gap: "18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
              <div>
                <h2 className="h2-title" style={{ fontSize: "1.35rem" }}>Commit density strata</h2>
                <p style={{ margin: "4px 0 0", color: "var(--dust)", fontSize: "0.86rem" }}>
                  See where commits pile up and which files keep changing.
                </p>
              </div>
              <Link
                href={`${basePath}/history`}
                style={{
                  padding: "7px 12px",
                  borderRadius: "8px",
                  background: "rgba(139, 92, 246, 0.2)",
                  border: "1px solid rgba(167, 139, 250, 0.35)",
                  color: "#F5F3FF",
                  fontSize: "0.8rem",
                  textDecoration: "none",
                }}
              >
                Open full history
              </Link>
            </div>
            <StrataTimeline
              commits={commits}
              onSelectCommit={(sha) => router.push(`${basePath}/history?commit=${encodeURIComponent(sha)}`)}
            />
          </div>
        )}
      </div>

      {selectedEdge && <aside className="ca-inspector-panel" aria-label="Relationship inspector" style={{ padding: 16, color: "var(--bone)" }}>
        <button type="button" onClick={() => setSelectedEdge(null)}>Close relationship</button>
        <h3>Relationship</h3>
        <p>{selectedEdge.edge_type} · {selectedEdge.resolution_status}</p>
        <p className="mono">{selectedEdge.source_label} → {selectedEdge.target_label}</p>
        <p>Source line {selectedEdge.source_line_start}</p>
        <button type="button" onClick={() => focusComponent(selectedEdge.source_id)}>Inspect source</button>
        <button type="button" onClick={() => focusComponent(selectedEdge.target_id)}>Inspect target</button>
      </aside>}
      {/* Right-hand Contextual Inspector */}
      <AnimatePresence>
        {selectedComp ? (
          <ContextInspector
            owner={owner}
            repo={repo}
            repositoryUrl={data.repository_url}
            snapshotSha={data.commit_sha}
            basePath={basePath}
            component={selectedComp}
            incoming={selectedCompConnections.incoming}
            outgoing={selectedCompConnections.outgoing}
            compById={compById}
            commits={commits}
            isLiveFallback={Boolean(data.is_live_github_fallback)}
            roleLabel={languageRoleLabel(selectedComp.language, selectedComp.file_name)}
            activeTab={inspectorTab}
            onChangeTab={setInspectorTab}
            onFocusComponent={(id) => {
              setInspectorTab("details");
              setInvestigationHighlight(null);
              focusComponent(id);
            }}
            onFocusPath={(filePath) => {
              const target = compByPath.get(filePath);
              if (target) {
                setInspectorTab("details");
                focusComponent(target.id);
              }
            }}
            onHighlight={setInvestigationHighlight}
            onClose={() => {
              setInspectorTab("details");
              setInvestigationHighlight(null);
              setSelectedCompId(null);
            }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
