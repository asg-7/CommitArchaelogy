"use client";

import {
  Activity,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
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
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { StrataTimeline } from "@/components/app/StrataTimeline";
import {
  apiFetch,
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

function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return "Latest snapshot";
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return "Latest snapshot";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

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
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [showHints, setShowHints] = useState(true);
  const [quickQuestion, setQuickQuestion] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [fileCommitMap, setFileCommitMap] = useState<Record<string, CommitItem | null>>({});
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

  // Pre-select the central hub on initial load
  useEffect(() => {
    if (!selectedCompId && defaultHubId) {
      setSelectedCompId(defaultHubId);
    }
  }, [defaultHubId, selectedCompId]);

  // Keep visible graph clean (up to 52 highest-degree nodes + selected node + its neighbors)
  const visibleData = useMemo(() => {
    const maxNodes = 52;
    const ranked = [...data.components].sort(
      (a, b) => (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.path.localeCompare(b.path)
    );
    const keepIds = new Set<string>(ranked.slice(0, maxNodes).map((c) => c.id));
    if (selectedCompId && compById.has(selectedCompId)) {
      keepIds.add(selectedCompId);
      for (const e of data.connections) {
        if (e.source_id === selectedCompId) keepIds.add(e.target_id);
        if (e.target_id === selectedCompId) keepIds.add(e.source_id);
      }
    }
    const nodes = data.components.filter((c) => keepIds.has(c.id));
    const edges = data.connections.filter((e) => keepIds.has(e.source_id) && keepIds.has(e.target_id));
    return { nodes, edges, keepIds };
  }, [data.components, data.connections, degreeMap, selectedCompId, compById]);

  // Deterministic force-directed spatial constellation layout
  const layout = useMemo(() => {
    const nodes = visibleData.nodes;
    const edges = visibleData.edges;
    const pos = new Map<string, { x: number; y: number; r: number }>();
    if (nodes.length === 0) return { pos, edges };

    const sorted = [...nodes].sort(
      (a, b) => (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0) || a.path.localeCompare(b.path)
    );

    const cx = CANVAS_W / 2;
    const cy = CANVAS_H / 2 - 24;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    const state = sorted.map((c, idx) => {
      const deg = degreeMap.get(c.id) || 0;
      const radius = idx === 0 ? 0 : 88 + Math.sqrt(idx) * 64;
      const angle = idx * goldenAngle;
      return {
        id: c.id,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius * 0.72,
        vx: 0,
        vy: 0,
        deg,
        r: Math.min(13, Math.max(6.5, 6 + Math.sqrt(deg) * 1.45)),
      };
    });

    const idxById = new Map<string, number>();
    state.forEach((n, i) => idxById.set(n.id, i));

    // Deterministic relaxation
    const iterations = 130;
    for (let step = 0; step < iterations; step++) {
      const alpha = 1 - step / iterations;
      // Repulsion
      for (let i = 0; i < state.length; i++) {
        for (let j = i + 1; j < state.length; j++) {
          const a = state[i];
          const b = state[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 0.01;
          const dist = Math.sqrt(distSq);
          const minDist = 148;
          if (dist < 380) {
            const rep = ((minDist * minDist) / distSq) * 1.15 * alpha;
            dx = (dx / dist) * rep;
            dy = (dy / dist) * rep;
            a.vx -= dx;
            a.vy -= dy;
            b.vx += dx;
            b.vy += dy;
          }
        }
      }

      // Spring attraction along edges
      for (const e of edges) {
        const si = idxById.get(e.source_id);
        const ti = idxById.get(e.target_id);
        if (si === undefined || ti === undefined) continue;
        const a = state[si];
        const b = state[ti];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetDist = 215;
        const force = ((dist - targetDist) / dist) * 0.055 * alpha;
        a.vx += dx * force;
        a.vy += dy * force;
        b.vx -= dx * force;
        b.vy -= dy * force;
      }

      // Gentle center gravity + bottom-left summary card avoidance
      for (const n of state) {
        const pull = (0.0055 + Math.min(0.012, n.deg * 0.0012)) * alpha;
        n.vx += (cx - n.x) * pull;
        n.vy += (cy - n.y) * pull;

        // Nudge nodes out of the bottom-left summary card zone
        if (n.x < 480 && n.y > CANVAS_H - 185) {
          n.vy -= 4.2 * alpha;
          n.vx += 2.2 * alpha;
        }

        n.x += Math.max(-22, Math.min(22, n.vx));
        n.y += Math.max(-22, Math.min(22, n.vy));
        n.vx *= 0.65;
        n.vy *= 0.65;

        n.x = Math.max(96, Math.min(CANVAS_W - 175, n.x));
        n.y = Math.max(82, Math.min(CANVAS_H - 125, n.y));
      }
    }

    // Post-layout label-box separation pass for clearer pills
    for (let pass = 0; pass < 16; pass++) {
      for (let i = 0; i < state.length; i++) {
        for (let j = i + 1; j < state.length; j++) {
          const a = state[i];
          const b = state[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const absX = Math.abs(dx);
          const absY = Math.abs(dy);
          if (absX < 105 && absY < 48) {
            const pushY = (48 - absY) * 0.35;
            const pushX = (105 - absX) * 0.18;
            const sy = dy >= 0 ? 1 : -1;
            const sx = dx >= 0 ? 1 : -1;
            a.y = Math.max(82, a.y - sy * pushY);
            b.y = Math.min(CANVAS_H - 125, b.y + sy * pushY);
            a.x = Math.max(96, a.x - sx * pushX);
            b.x = Math.min(CANVAS_W - 175, b.x + sx * pushX);
          }
        }
      }
    }

    for (const n of state) {
      pos.set(n.id, { x: n.x, y: n.y, r: n.r });
    }
    return { pos, edges };
  }, [visibleData, degreeMap]);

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

  const latestCommit = commits[0] || null;

  // Match the selected file's last commit from preloaded commits or fetch on demand
  const matchedCommitInList = useMemo(() => {
    if (!selectedComp) return null;
    return (
      commits.find((c) =>
        (c.files || []).some((f) => f.path === selectedComp.path)
      ) || null
    );
  }, [selectedComp, commits]);

  useEffect(() => {
    if (!selectedComp) return;
    if (matchedCommitInList) return;
    if (selectedComp.path in fileCommitMap) return;

    let cancelled = false;
    const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    apiFetch<{ items: CommitItem[] }>(
      `/api/repositories/by-name/${byNamePath}/commits?path=${encodeURIComponent(selectedComp.path)}&limit=1`
    )
      .then((res) => {
        if (cancelled) return;
        setFileCommitMap((prev) => ({
          ...prev,
          [selectedComp.path]: res.items?.[0] || null,
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setFileCommitMap((prev) => ({ ...prev, [selectedComp.path]: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedComp, matchedCommitInList, fileCommitMap, owner, repo]);

  const selectedFileCommit =
    matchedCommitInList ||
    (selectedComp ? fileCommitMap[selectedComp.path] : undefined) ||
    latestCommit;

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
                  color: isOpen ? "#E4E3EC" : "#9A99AA",
                  fontSize: "0.8rem",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                {isOpen ? (
                  <ChevronDown size={13} strokeWidth={1.7} style={{ color: "#717082", flexShrink: 0 }} />
                ) : (
                  <ChevronRight size={13} strokeWidth={1.7} style={{ color: "#717082", flexShrink: 0 }} />
                )}
                {isOpen ? (
                  <FolderOpen size={14} strokeWidth={1.6} style={{ color: "#A1A0B0", flexShrink: 0 }} />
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
                color: isSelected ? "#EDE9FE" : f.componentId ? "#C9C8D4" : "#717082",
                fontSize: "0.79rem",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <FileCode2
                size={13}
                strokeWidth={1.6}
                style={{ color: isSelected ? "#C4B5FD" : "#717082", flexShrink: 0 }}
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
        background: "#09090D",
        color: "#F3F2F7",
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
        .ca-arch-pulse-beam {
          animation: ca-arch-edge-pulse 3.2s linear infinite;
        }
        .ca-arch-pulse-arrow {
          animation: ca-arch-arrow-illuminate 3.2s linear infinite;
        }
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
          background: "#0D0C12",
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
              color: mode === "structure" ? "#C4B5FD" : "#717082",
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
              color: mode === "evolution" ? "#C4B5FD" : "#717082",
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
              color: "#717082",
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
              color: mode === "investigation" ? "#C4B5FD" : "#717082",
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
              color: "#717082",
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
            color: "#717082",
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
            background: "#0D0C12",
            borderRight: "1px solid rgba(255, 255, 255, 0.07)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div style={{ padding: "10px", display: "grid", gap: "8px", overflowY: "auto", maxHeight: "calc(100vh - 230px)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#E4E3EC" }}>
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
                  color: "#717082",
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
                <Network size={13} strokeWidth={1.7} style={{ color: "#A78BFA" }} />
                <span>Structure</span>
              </span>
              <span className="mono" style={{ fontSize: "0.68rem", color: "#9A99AA" }}>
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
                    color: "#717082",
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
                    color: "#E4E3EC",
                  }}
                />
              </div>
            </div>

            <div style={{ marginTop: "2px" }}>{renderFolder(fileTreeRoot)}</div>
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
            <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "0.7rem", fontWeight: 600, color: "#9A99AA", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              <Zap size={11} strokeWidth={1.8} style={{ color: "#FBBF24" }} />
              <span>Investigations</span>
            </div>
            <div style={{ display: "grid", gap: "3px" }}>
              <Link
                href={`${basePath}/ask?q=${encodeURIComponent(
                  "What ideas or approaches were tried and reverted or rejected in this repository?"
                )}`}
                style={{
                  padding: "4px 7px",
                  borderRadius: "5px",
                  background: "rgba(255, 255, 255, 0.025)",
                  border: "1px solid rgba(255, 255, 255, 0.05)",
                  color: "#D1D0DC",
                  fontSize: "0.73rem",
                  textDecoration: "none",
                }}
              >
                Rejected Idea Check
              </Link>
              <Link
                href={`${basePath}/signals`}
                style={{
                  padding: "4px 7px",
                  borderRadius: "5px",
                  background: "rgba(255, 255, 255, 0.025)",
                  border: "1px solid rgba(255, 255, 255, 0.05)",
                  color: "#D1D0DC",
                  fontSize: "0.73rem",
                  textDecoration: "none",
                }}
              >
                Repo Liveness
              </Link>
              <Link
                href={`${basePath}/ask?q=${encodeURIComponent(
                  "Which dependencies or core modules have risky upgrade or breaking-change history?"
                )}`}
                style={{
                  padding: "4px 7px",
                  borderRadius: "5px",
                  background: "rgba(255, 255, 255, 0.025)",
                  border: "1px solid rgba(255, 255, 255, 0.05)",
                  color: "#D1D0DC",
                  fontSize: "0.73rem",
                  textDecoration: "none",
                }}
              >
                Dependency Upgrade Check
              </Link>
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
              <Link
                href={`${basePath}/ask?q=${encodeURIComponent(
                  `Can we safely remove ${selectedComp?.file_name || "this file"}?`
                )}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  color: "#EDE9FE",
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                <span>Safe Removal</span>
                <span
                  style={{
                    width: "6px",
                    height: "6px",
                    borderRadius: "999px",
                    background: "#A78BFA",
                    flexShrink: 0,
                  }}
                />
              </Link>
              <p style={{ margin: 0, fontSize: "0.66rem", lineHeight: 1.35, color: "#8E8D9E" }}>
                Static imports only — dynamic imports, reflection, and runtime wiring are not detected.
              </p>
            </div>
          </div>
        </aside>
      ) : (
        <div
          style={{
            background: "#0D0C12",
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
              color: "#9A99AA",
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
            "radial-gradient(circle at 50% 44%, rgba(124, 58, 237, 0.13) 0%, rgba(17, 24, 39, 0.12) 42%, #09090D 76%)",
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
          <div
            role="tablist"
            aria-label="Workspace view mode"
            style={{
              pointerEvents: "auto",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: "4px",
              borderRadius: "999px",
              background: "rgba(18, 17, 24, 0.9)",
              border: "1px solid rgba(255, 255, 255, 0.09)",
              backdropFilter: "blur(10px)",
            }}
          >
            {(
              [
                ["structure", "Structure"],
                ["investigation", "Investigation"],
                ["evolution", "Evolution"],
              ] as const
            ).map(([key, label]) => {
              const active = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(key)}
                  style={{
                    padding: "5px 14px",
                    borderRadius: "999px",
                    border: active ? "1px solid rgba(167, 139, 250, 0.36)" : "1px solid transparent",
                    background: active ? "rgba(139, 92, 246, 0.24)" : "transparent",
                    color: active ? "#F5F3FF" : "#8E8D9E",
                    fontSize: "0.79rem",
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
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
                  Hover to see connected files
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
                {/* Every directional edge animates a slow travelling light pulse from source -> target */}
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
                    ? "#60A5FA"
                    : isOutgoing
                    ? "#C084FC"
                    : isHeuristic
                    ? "#FBBF24"
                    : "#A78BFA";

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
                  const edgeOpacity = isLit ? 1 : activeCompId ? 0.38 : 0.72;

                  return (
                    <g key={e.id} opacity={edgeOpacity}>
                      {/* Base hairline guide track */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isLit ? pulseColor : "#2E2D3E"}
                        strokeWidth={isLit ? 1.4 : 1}
                        strokeDasharray={isHeuristic ? "4 4" : undefined}
                        opacity={isLit ? 0.45 : 0.7}
                      />
                      {/* Slow travelling light pulse strictly from source -> target */}
                      <path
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
                      />
                      {/* Arrowhead illuminates as pulse arrives */}
                      <polygon
                        points="0,-3.5 7,0 0,3.5"
                        fill={pulseColor}
                        transform={`translate(${ax}, ${ay}) rotate(${angleDeg})`}
                        className="ca-arch-pulse-arrow"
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
                  const isLit = isActive || isIn || isOut || isSearchHit;
                  const isDimmed = Boolean(activeCompId) && !isLit;

                  const nodeColor = isActive
                    ? "#A78BFA"
                    : isIn
                    ? "#60A5FA"
                    : isOut
                    ? "#C084FC"
                    : isSearchHit
                    ? "#FBBF24"
                    : "#5B5A70";

                  const haloColor = isActive
                    ? "rgba(167, 139, 250, 0.28)"
                    : isIn
                    ? "rgba(96, 165, 250, 0.24)"
                    : isOut
                    ? "rgba(192, 132, 252, 0.24)"
                    : "transparent";

                  const radius = isActive ? Math.max(13, p.r + 3) : isLit ? Math.max(9.5, p.r + 1) : p.r;
                  const showLabel = isActive || isIn || isOut || isSearchHit;
                  const subFolder = folderLabel(comp.path);
                  const displayFile =
                    comp.file_name.length > 26
                      ? `${comp.file_name.slice(0, 25)}...`
                      : comp.file_name;
                  const displayFolder =
                    subFolder.length > 28 ? `${subFolder.slice(0, 27)}...` : subFolder;
                  const labelW = Math.max(displayFile.length * 7.1, displayFolder.length * 6.0) + 18;
                  const placeLeft = p.x > CANVAS_W * 0.74;
                  const labelOffsetX = placeLeft ? -(radius + 10 + labelW) : radius + 10;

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
                        opacity: isDimmed ? 0.36 : 1,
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
                      {showLabel ? (
                        <g transform={`translate(${labelOffsetX}, -6)`} style={{ pointerEvents: "none" }}>
                          <rect
                            x={-6}
                            y={-12}
                            width={labelW}
                            height={34}
                            rx={6}
                            fill="rgba(12, 11, 18, 0.88)"
                            stroke="rgba(255, 255, 255, 0.09)"
                            strokeWidth={1}
                          />
                          <text
                            x={2}
                            y={2}
                            fill="#F3F2F7"
                            fontSize="11.5"
                            fontWeight="600"
                            fontFamily="var(--font-sans)"
                          >
                            {displayFile}
                          </text>
                          <text
                            x={2}
                            y={15}
                            fill="#8E8D9E"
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
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.84rem", fontWeight: 600, color: "#E4E3EC" }}>
                  <Sparkles size={13} strokeWidth={1.8} style={{ color: "#A78BFA" }} />
                  <span>How {repo} works</span>
                </div>
                <p style={{ margin: 0, fontSize: "0.76rem", lineHeight: 1.5, color: "#9A99AA" }}>
                  {cleanSummaryText}
                </p>
                {data.summary.entry_points.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "5px", marginTop: "2px" }}>
                    <span style={{ fontSize: "0.68rem", color: "#717082" }}>Entry:</span>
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
                            color: "#C4B5FD",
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
                  <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 700, color: "#A78BFA" }}>
                    {data.summary.components_count}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "#8E8D9E" }}>Components</div>
                </div>
                <div>
                  <div className="mono" style={{ fontSize: "1.15rem", fontWeight: 700, color: "#A78BFA" }}>
                    {data.summary.connections_count}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "#8E8D9E" }}>Connections</div>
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
                  color: "#E4E3EC",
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
              <p style={{ margin: 0, color: "#9A99AA", fontSize: "0.9rem" }}>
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
                  color: "#F3F2F7",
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
              <div style={{ fontSize: "0.78rem", color: "#8E8D9E" }}>Quick investigations</div>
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
                <p style={{ margin: "4px 0 0", color: "#9A99AA", fontSize: "0.86rem" }}>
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

      {/* Right-hand Contextual Inspector */}
      <AnimatePresence>
        {selectedComp ? (
          <motion.aside
            key={selectedComp.id}
            aria-label="Component inspector"
            className="ca-inspector-panel"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            style={{
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "16px",
              overflowY: "auto",
            }}
          >
            <div style={{ display: "grid", gap: "16px" }}>
              {/* Header */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                <div style={{ display: "flex", gap: "10px", alignItems: "center", minWidth: 0 }}>
                  <span
                    style={{
                      width: "34px",
                      height: "34px",
                      borderRadius: "8px",
                      background: "rgba(139, 92, 246, 0.16)",
                      border: "1px solid rgba(167, 139, 250, 0.28)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#C4B5FD",
                      flexShrink: 0,
                    }}
                  >
                    <FileCode2 size={17} strokeWidth={1.7} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <h3
                      style={{
                        margin: 0,
                        fontSize: "0.95rem",
                        fontWeight: 600,
                        color: "#F3F2F7",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {selectedComp.file_name}
                    </h3>
                    <div style={{ fontSize: "0.75rem", color: "#8E8D9E" }}>
                      {languageRoleLabel(selectedComp.language, selectedComp.file_name)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCompId(null)}
                  aria-label="Close inspector"
                  style={{
                    background: "transparent",
                    border: 0,
                    color: "#717082",
                    cursor: "pointer",
                    padding: "4px",
                  }}
                >
                  <X size={15} strokeWidth={1.7} />
                </button>
              </div>

              <p style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.5, color: "#A1A0B0" }}>
                Located at <span className="mono" style={{ color: "#D4D3E0" }}>{selectedComp.path}</span>.{" "}
                {selectedComp.line_count > 0 ? `${selectedComp.line_count} lines.` : ""}
              </p>

              {/* Used by */}
              <div style={{ display: "grid", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#D4D3E0" }}>Used by</span>
                  <span
                    className="mono"
                    style={{
                      fontSize: "0.72rem",
                      padding: "1px 7px",
                      borderRadius: "6px",
                      background: "rgba(139, 92, 246, 0.16)",
                      color: "#C4B5FD",
                    }}
                  >
                    {selectedCompConnections.incoming.length}
                  </span>
                </div>
                {selectedCompConnections.incoming.length === 0 ? (
                  <div style={{ fontSize: "0.76rem", color: "#717082" }}>No incoming static edges.</div>
                ) : (
                  <div style={{ display: "grid", gap: "4px" }}>
                    {selectedCompConnections.incoming.slice(0, 8).map((c) => {
                      const src = compById.get(c.source_id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => focusComponent(c.source_id)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            textAlign: "left",
                            padding: "6px 8px",
                            borderRadius: "7px",
                            background: "rgba(255, 255, 255, 0.03)",
                            border: "1px solid rgba(255, 255, 255, 0.06)",
                            color: "#D4D3E0",
                            fontSize: "0.78rem",
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ color: "#60A5FA", fontSize: "0.72rem" }}>↙</span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {src?.file_name || c.source_label}
                          </span>
                        </button>
                      );
                    })}
                    {selectedCompConnections.incoming.length > 8 ? (
                      <div style={{ fontSize: "0.72rem", color: "#717082", paddingLeft: "4px" }}>
                        +{selectedCompConnections.incoming.length - 8} more callers
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              {/* Uses */}
              <div style={{ display: "grid", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#D4D3E0" }}>Uses</span>
                  <span
                    className="mono"
                    style={{
                      fontSize: "0.72rem",
                      padding: "1px 7px",
                      borderRadius: "6px",
                      background: "rgba(139, 92, 246, 0.16)",
                      color: "#C4B5FD",
                    }}
                  >
                    {selectedCompConnections.outgoing.length}
                  </span>
                </div>
                {selectedCompConnections.outgoing.length === 0 ? (
                  <div style={{ fontSize: "0.76rem", color: "#717082" }}>No outgoing static edges.</div>
                ) : (
                  <div style={{ display: "grid", gap: "4px" }}>
                    {selectedCompConnections.outgoing.slice(0, 8).map((c) => {
                      const tgt = compById.get(c.target_id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => focusComponent(c.target_id)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            textAlign: "left",
                            padding: "6px 8px",
                            borderRadius: "7px",
                            background: "rgba(255, 255, 255, 0.03)",
                            border: "1px solid rgba(255, 255, 255, 0.06)",
                            color: "#D4D3E0",
                            fontSize: "0.78rem",
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ color: "#C084FC", fontSize: "0.72rem" }}>↗</span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {tgt?.file_name || c.target_label}
                          </span>
                        </button>
                      );
                    })}
                    {selectedCompConnections.outgoing.length > 8 ? (
                      <div style={{ fontSize: "0.72rem", color: "#717082", paddingLeft: "4px" }}>
                        +{selectedCompConnections.outgoing.length - 8} more dependencies
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              {/* Last modified */}
              <div style={{ display: "grid", gap: "6px", paddingTop: "8px", borderTop: "1px solid rgba(255, 255, 255, 0.07)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.78rem", color: "#A1A0B0", fontWeight: 600 }}>
                  <Clock size={12} strokeWidth={1.7} />
                  <span>Last modified</span>
                </div>
                <div style={{ fontSize: "0.78rem", color: "#D4D3E0" }}>
                  {formatRelativeTime(selectedFileCommit?.authored_at)}
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: "0.73rem",
                    color: "#8E8D9E",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {(selectedFileCommit?.sha || data.commit_sha).slice(0, 7)}
                  {selectedFileCommit?.message ? ` · ${selectedFileCommit.message}` : ""}
                </div>
              </div>
            </div>

            {/* Bottom Actions */}
            <div style={{ display: "grid", gap: "8px", paddingTop: "12px", borderTop: "1px solid rgba(255, 255, 255, 0.07)" }}>
              <a
                href={selectedComp.github_url}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  minHeight: "38px",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  background: "rgba(255, 255, 255, 0.06)",
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  color: "#F3F2F7",
                  fontSize: "0.8rem",
                  fontWeight: 500,
                  textDecoration: "none",
                }}
              >
                <ExternalLink size={14} strokeWidth={1.7} />
                <span>View on GitHub →</span>
              </a>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem", paddingInline: "2px" }}>
                <Link
                  href={`${basePath}/explore?file=${encodeURIComponent(selectedComp.path)}`}
                  style={{ color: "#9A99AA", textDecoration: "none" }}
                >
                  Inspect source
                </Link>
                <Link
                  href={`${basePath}/impact`}
                  style={{ color: "#9A99AA", textDecoration: "none" }}
                >
                  Trace impact
                </Link>
              </div>
            </div>
          </motion.aside>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
