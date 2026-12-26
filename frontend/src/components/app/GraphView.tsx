"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { EvidenceChip } from "@/components/ui/EvidenceChip";
import { ProvenanceLegend } from "@/components/ui/ProvenanceLegend";
import type { EdgeItem, GraphNodeItem } from "@/lib/api";

interface GraphViewProps {
  owner: string;
  repo: string;
  centerNodeId: string;
  depth: number;
  truncatedCount: number;
  nodes: GraphNodeItem[];
  edges: EdgeItem[];
  onChangeDepth?: (depth: number) => void;
  onRecenter?: (nodeId: string) => void;
  edgeClassFilter?: string;
  onChangeEdgeClass?: (cls: string) => void;
  directoryFilter?: string;
  onChangeDirectory?: (dir: string) => void;
  compact?: boolean;
}

const CLASS_LABEL: Record<string, string> = {
  direct_static: "direct",
  heuristic: "possible",
  unresolved: "unresolved",
};

/**
 * SC-04 Focused Neighbourhood Graph + Table Twin (CP-11 + CP-12).
 * Implements §16 node shapes and 3-class grayscale-safe edge provenance.
 */
export function GraphView({
  owner,
  repo,
  centerNodeId,
  depth,
  truncatedCount,
  nodes,
  edges,
  onChangeDepth,
  onRecenter,
  edgeClassFilter = "",
  onChangeEdgeClass,
  directoryFilter = "",
  onChangeDirectory,
  compact = false,
}: GraphViewProps) {
  const [viewMode, setViewMode] = useState<"graph" | "table">("graph");
  const [selectedEdge, setSelectedEdge] = useState<EdgeItem | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeItem | null>(
    nodes.find((n) => n.id === centerNodeId) || nodes[0] || null
  );
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [camera, setCamera] = useState<{ x: number; y: number; scale: number }>({
    x: 0,
    y: 0,
    scale: 1,
  });
  const [focusIdx, setFocusIdx] = useState(0);

  const displayedEdges = edges;
  const hiddenEdgesCount = truncatedCount;

  const displayedNodes = useMemo(() => {
    const ids = new Set<string>([centerNodeId]);
    for (const e of displayedEdges) {
      ids.add(e.source_node_id);
      ids.add(e.target_node_id);
    }
    return nodes.filter((n) => ids.has(n.id));
  }, [nodes, displayedEdges, centerNodeId]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setViewMode("table");
    }
  }, []);

  useEffect(() => {
    setSelectedEdge(null);
    setSelectedNode(nodes.find((n) => n.id === centerNodeId) || nodes[0] || null);
    setCamera({ x: 0, y: 0, scale: 1 });
  }, [edges, nodes, centerNodeId]);

  const { hoveredNeighbors, hoveredEdgeIds } = useMemo(() => {
    if (!hoveredNodeId) {
      return { hoveredNeighbors: null as Set<string> | null, hoveredEdgeIds: null as Set<string> | null };
    }
    const nSet = new Set<string>([hoveredNodeId]);
    const eSet = new Set<string>();
    for (const e of displayedEdges) {
      if (e.source_node_id === hoveredNodeId || e.target_node_id === hoveredNodeId) {
        eSet.add(e.id);
        nSet.add(e.source_node_id);
        nSet.add(e.target_node_id);
      }
    }
    return { hoveredNeighbors: nSet, hoveredEdgeIds: eSet };
  }, [hoveredNodeId, displayedEdges]);

  const focusNodeCamera = (nodeX: number, nodeY: number) => {
    const targetScale = 1.16;
    const tx = 430 - nodeX * targetScale;
    const ty = 250 - nodeY * targetScale;
    setCamera({ x: tx, y: ty, scale: targetScale });
  };

  const positionedNodes = useMemo(() => {
    const width = 860;
    const height = 500;
    const cx = width / 2;
    const cy = height / 2;
    const map = new Map<string, GraphNodeItem & { x: number; y: number; r: number }>();
    if (displayedNodes.length === 0) return map;

    const hashSeed = (str: string): number => {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    };

    const degree = new Map<string, number>();
    for (const n of displayedNodes) degree.set(n.id, 0);
    for (const e of displayedEdges) {
      degree.set(e.source_node_id, (degree.get(e.source_node_id) || 0) + 1);
      degree.set(e.target_node_id, (degree.get(e.target_node_id) || 0) + 1);
    }

    const sorted = [...displayedNodes].sort((a, b) => {
      if (a.id === centerNodeId) return -1;
      if (b.id === centerNodeId) return 1;
      return (degree.get(b.id) || 0) - (degree.get(a.id) || 0) || a.id.localeCompare(b.id);
    });

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const state = sorted.map((n, idx) => {
      const isCenter = n.id === centerNodeId;
      const seed = hashSeed(n.id);
      const jitterAngle = ((seed % 360) / 360) * 0.45;
      const radius = isCenter ? 0 : (compact ? 72 : 84) + Math.sqrt(idx) * (compact ? 44 : 52);
      const angle = idx * goldenAngle + jitterAngle;
      const deg = degree.get(n.id) || 0;
      return {
        node: n,
        isCenter,
        x: cx + Math.cos(angle) * radius * 1.25,
        y: cy + Math.sin(angle) * radius * 0.85,
        vx: 0,
        vy: 0,
        deg,
        r: isCenter ? 15 : Math.min(13, Math.max(8, 7.5 + Math.sqrt(deg) * 1.2)),
      };
    });

    const idxById = new Map<string, number>();
    state.forEach((s, i) => idxById.set(s.node.id, i));

    const iterations = 130;
    for (let step = 0; step < iterations; step++) {
      const alpha = 1 - step / iterations;
      for (let i = 0; i < state.length; i++) {
        for (let j = i + 1; j < state.length; j++) {
          const a = state[i];
          const b = state[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 0.01;
          const dist = Math.sqrt(distSq);
          const minDist = compact ? 108 : 124;
          if (dist < 320) {
            const rep = ((minDist * minDist) / distSq) * 1.05 * alpha;
            dx = (dx / dist) * rep;
            dy = (dy / dist) * rep;
            if (!a.isCenter) {
              a.vx -= dx;
              a.vy -= dy;
            }
            if (!b.isCenter) {
              b.vx += dx;
              b.vy += dy;
            }
          }
        }
      }

      for (const e of displayedEdges) {
        const si = idxById.get(e.source_node_id);
        const ti = idxById.get(e.target_node_id);
        if (si === undefined || ti === undefined || si === ti) continue;
        const a = state[si];
        const b = state[ti];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetDist = compact ? 118 : 142;
        const force = ((dist - targetDist) / dist) * 0.06 * alpha;
        if (!a.isCenter) {
          a.vx += dx * force;
          a.vy += dy * force;
        }
        if (!b.isCenter) {
          b.vx -= dx * force;
          b.vy -= dy * force;
        }
      }

      for (const s of state) {
        if (s.isCenter) {
          s.x += (cx - s.x) * 0.25;
          s.y += (cy - s.y) * 0.25;
          continue;
        }
        const pull = (0.008 + Math.min(0.014, s.deg * 0.0014)) * alpha;
        s.vx += (cx - s.x) * pull;
        s.vy += (cy - s.y) * pull;
        s.x += Math.max(-18, Math.min(18, s.vx));
        s.y += Math.max(-18, Math.min(18, s.vy));
        s.vx *= 0.65;
        s.vy *= 0.65;
        s.x = Math.max(76, Math.min(width - 76, s.x));
        s.y = Math.max(52, Math.min(height - 60, s.y));
      }
    }

    for (let pass = 0; pass < 12; pass++) {
      for (let i = 0; i < state.length; i++) {
        for (let j = i + 1; j < state.length; j++) {
          const a = state[i];
          const b = state[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const absX = Math.abs(dx);
          const absY = Math.abs(dy);
          if (absX < 88 && absY < 38) {
            const pushY = (38 - absY) * 0.35;
            const pushX = (88 - absX) * 0.16;
            const sy = dy >= 0 ? 1 : -1;
            const sx = dx >= 0 ? 1 : -1;
            if (!a.isCenter) {
              a.y = Math.max(52, a.y - sy * pushY);
              a.x = Math.max(76, a.x - sx * pushX);
            }
            if (!b.isCenter) {
              b.y = Math.min(height - 60, b.y + sy * pushY);
              b.x = Math.min(width - 76, b.x + sx * pushX);
            }
          }
        }
      }
    }

    for (const s of state) {
      map.set(s.node.id, { ...s.node, x: s.x, y: s.y, r: s.r });
    }
    return map;
  }, [displayedNodes, displayedEdges, centerNodeId, compact]);

  const orderedNodeIds = useMemo(() => Array.from(positionedNodes.keys()), [positionedNodes]);

  const handleSvgKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (orderedNodeIds.length === 0) return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = (focusIdx + 1) % orderedNodeIds.length;
      setFocusIdx(next);
      const node = positionedNodes.get(orderedNodeIds[next]);
      if (node) setSelectedNode(node);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = (focusIdx - 1 + orderedNodeIds.length) % orderedNodeIds.length;
      setFocusIdx(prev);
      const node = positionedNodes.get(orderedNodeIds[prev]);
      if (node) setSelectedNode(node);
    } else if (e.key === "Enter") {
      const node = positionedNodes.get(orderedNodeIds[focusIdx]);
      if (node && onRecenter) onRecenter(node.id);
    }
  };

  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {/* Controls & Provenance Legend */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: "12px",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          {onChangeDepth ? (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.8125rem" }}>
              <span style={{ color: "var(--dust)" }}>Depth</span>
              <select
                value={depth}
                onChange={(e) => onChangeDepth(Number(e.target.value))}
                style={{
                  background: "var(--soil-1)",
                  border: "1px solid var(--line-strong)",
                  borderRadius: "var(--radius-control)",
                  padding: "6px 10px",
                  color: "var(--bone)",
                }}
              >
                <option value={1}>1 hop (default)</option>
                <option value={2}>2 hops</option>
                <option value={3}>3 hops (max)</option>
              </select>
            </label>
          ) : null}

          {onChangeEdgeClass ? (
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.8125rem" }}>
              <span style={{ color: "var(--dust)" }}>Edge class</span>
              <select
                value={edgeClassFilter}
                onChange={(e) => onChangeEdgeClass(e.target.value)}
                style={{
                  background: "var(--soil-1)",
                  border: "1px solid var(--line-strong)",
                  borderRadius: "var(--radius-control)",
                  padding: "6px 10px",
                  color: "var(--bone)",
                }}
              >
                <option value="">All classes</option>
                <option value="direct_static">Direct static</option>
                <option value="heuristic">Heuristic</option>
                <option value="unresolved">Unresolved</option>
              </select>
            </label>
          ) : null}

          {onChangeDirectory ? (
            <input
              type="text"
              value={directoryFilter}
              onChange={(e) => onChangeDirectory(e.target.value)}
              placeholder="Filter directory (e.g. src/)"
              aria-label="Filter by directory"
              style={{
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
                padding: "6px 10px",
                fontSize: "16px",
                fontFamily: "var(--font-mono)",
                color: "var(--bone)",
              }}
            />
          ) : null}
        </div>

        <div style={{ display: "inline-flex", gap: "6px", alignItems: "center" }} role="group" aria-label="Graph view mode">
          {camera.scale !== 1 ? (
            <button
              type="button"
              onClick={() => setCamera({ x: 0, y: 0, scale: 1 })}
              className="ca-btn ca-btn-secondary"
              style={{ minHeight: "38px", padding: "6px 10px", fontSize: "0.8125rem" }}
            >
              Reset zoom
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setViewMode("graph")}
            aria-pressed={viewMode === "graph"}
            className={`ca-btn ${viewMode === "graph" ? "ca-btn-primary" : "ca-btn-secondary"}`}
            style={{ minHeight: "38px", padding: "6px 12px" }}
          >
            Graph
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            aria-pressed={viewMode === "table"}
            className={`ca-btn ${viewMode === "table" ? "ca-btn-primary" : "ca-btn-secondary"}`}
            style={{ minHeight: "38px", padding: "6px 12px" }}
          >
            Table twin ({displayedEdges.length})
          </button>
        </div>
      </div>

      <ProvenanceLegend />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: compact ? "1fr" : "minmax(0, 1fr) minmax(260px, 340px)",
          gap: "20px",
          alignItems: "start",
        }}
      >
        {/* Graph or Table Twin */}
        {viewMode === "graph" ? (
          <div
            data-cursor-region="true"
            data-cursor="Expand neighbours"
            style={{
              border: "1px solid var(--border-hairline)",
              background:
                "radial-gradient(circle at 50% 45%, var(--soil-2) 0%, var(--soil-1) 44%, var(--soil-0) 78%)",
              borderRadius: "10px",
              overflow: "hidden",
            }}
          >
            <style jsx global>{`
              @keyframes ca-gv-edge-pulse {
                0% {
                  stroke-dashoffset: 24;
                  opacity: 0.25;
                }
                18% {
                  opacity: 0.95;
                }
                78% {
                  opacity: 0.95;
                }
                100% {
                  stroke-dashoffset: -100;
                  opacity: 0.25;
                }
              }
              @keyframes ca-gv-arrow-illuminate {
                0%, 56% {
                  opacity: 0.28;
                }
                76% {
                  opacity: 1;
                }
                92%, 100% {
                  opacity: 0.28;
                }
              }
              .ca-gv-pulse-beam {
                animation: ca-gv-edge-pulse 3.2s linear infinite;
              }
              .ca-gv-pulse-arrow {
                animation: ca-gv-arrow-illuminate 3.2s linear infinite;
              }
              html[data-page-hidden="true"] .ca-gv-pulse-beam,
              html[data-page-hidden="true"] .ca-gv-pulse-arrow { animation-play-state: paused; }
              @media (prefers-reduced-motion: reduce) {
                .ca-gv-pulse-beam {
                  animation: none !important;
                  stroke-dasharray: none !important;
                  stroke-dashoffset: 0 !important;
                  opacity: 0.85 !important;
                }
                .ca-gv-pulse-arrow {
                  animation: none !important;
                  opacity: 0.9 !important;
                }
              }
            `}</style>
            <svg
              role="img"
              tabIndex={0}
              onKeyDown={handleSvgKeyDown}
              aria-label={`Focused dependency neighbourhood around ${selectedNode?.label || centerNodeId} at depth ${depth} showing ${displayedEdges.length} edges`}
              viewBox="0 0 860 500"
              style={{ width: "100%", height: "auto", display: "block" }}
            >
              <defs>
                <filter id="ca-gv-node-glow" x="-80%" y="-80%" width="260%" height="260%">
                  <feGaussianBlur stdDeviation="4.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="ca-gv-edge-glow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <motion.g
                animate={{ x: camera.x, y: camera.y, scale: camera.scale }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: "0px 0px" }}
              >
              {/* Directional Curved Edges with Travelling Light Pulse */}
              {displayedEdges.map((e, idx) => {
                const s = positionedNodes.get(e.source_node_id);
                const t = positionedNodes.get(e.target_node_id);
                if (!s || !t) return null;
                const isSel = selectedEdge?.id === e.id;
                const isHoveredEdge = hoveredEdgeIds ? hoveredEdgeIds.has(e.id) : false;
                const isDimmedEdge = hoveredEdgeIds !== null && !isHoveredEdge;
                const focusId = hoveredNodeId || selectedNode?.id || centerNodeId;
                const isIncoming = Boolean(focusId && e.target_node_id === focusId);
                const isOutgoing = Boolean(focusId && e.source_node_id === focusId);

                const dx = t.x - s.x;
                const dy = t.y - s.y;
                const len = Math.sqrt(dx * dx + dy * dy) || 1;
                const curveSign = idx % 2 === 0 ? 1 : -1;
                const offset = Math.min(24, len * 0.13) * curveSign;
                const cx = (s.x + t.x) / 2 - (dy / len) * offset;
                const cy = (s.y + t.y) / 2 + (dx / len) * offset;
                const pathD = `M ${s.x} ${s.y} Q ${cx} ${cy} ${t.x} ${t.y}`;

                const tx = t.x - cx;
                const ty = t.y - cy;
                const tLen = Math.sqrt(tx * tx + ty * ty) || 1;
                const ux = tx / tLen;
                const uy = ty / tLen;
                const tipDist = t.r + 6;
                const ax = t.x - ux * tipDist;
                const ay = t.y - uy * tipDist;
                const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;

                const pulseColor =
                  e.resolution_status === "heuristic"
                    ? "var(--ochre)"
                    : isIncoming
                    ? "var(--edge-incoming)"
                    : isOutgoing
                    ? "var(--edge-outgoing)"
                    : "var(--accent-graph)";
                const baseStroke =
                  e.resolution_status === "unresolved"
                    ? "var(--madder)"
                    : isSel || isHoveredEdge
                    ? pulseColor
                    : "var(--edge-idle)";
                const baseDash =
                  e.resolution_status === "direct_static"
                    ? undefined
                    : e.resolution_status === "heuristic"
                    ? "5 4"
                    : "2 4";
                const delaySec = -((idx % 8) * 0.4);

                return (
                  <g
                    key={e.id}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedEdge(e);
                    }}
                    style={{
                      cursor: "pointer",
                      opacity: isDimmedEdge ? 0.16 : 1,
                      transition: "opacity 150ms ease-out",
                    }}
                  >
                    <path d={pathD} fill="none" stroke="transparent" strokeWidth={12} />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={baseStroke}
                      strokeWidth={isSel || isHoveredEdge ? 1.8 : 1.1}
                      strokeDasharray={baseDash}
                      strokeLinecap={e.resolution_status === "unresolved" ? "round" : "butt"}
                      opacity={isSel || isHoveredEdge ? 0.85 : 0.55}
                    />
                    {/* Travelling light pulse strictly from source -> target */}
                    {(isSel || isHoveredEdge) && <path
                      d={pathD}
                      pathLength={100}
                      fill="none"
                      stroke={pulseColor}
                      strokeWidth={isSel || isHoveredEdge ? 2.4 : 1.8}
                      strokeLinecap="round"
                      strokeDasharray="24 76"
                      filter="url(#ca-gv-edge-glow)"
                      className="ca-gv-pulse-beam"
                      style={{ animationDelay: `${delaySec}s` }}
                    />}
                    {e.resolution_status === "unresolved" ? (
                      <circle
                        cx={ax}
                        cy={ay}
                        r={4}
                        fill="var(--soil-0)"
                        stroke="var(--madder)"
                        strokeWidth={1.5}
                      />
                    ) : (
                      <polygon
                        points="0,-3.5 7,0 0,3.5"
                        fill={pulseColor}
                        transform={`translate(${ax}, ${ay}) rotate(${angleDeg})`}
                        className={isSel || isHoveredEdge ? "ca-gv-pulse-arrow" : undefined}
                        style={{ animationDelay: `${delaySec}s` }}
                      />
                    )}
                  </g>
                );
              })}

              {/* Nodes (§16 shapes in Obsidian + GitDiagram aesthetic) */}
              <AnimatePresence>
              {Array.from(positionedNodes.values()).map((n) => {
                const isCenter = n.id === centerNodeId;
                const isSel = selectedNode?.id === n.id;
                const isHovered = hoveredNodeId === n.id;
                const isDimmedNode = hoveredNeighbors !== null && !hoveredNeighbors.has(n.id);
                const fill =
                  n.node_type === "unresolved"
                    ? "var(--soil-1)"
                    : isCenter
                    ? "var(--soil-2)"
                    : "var(--soil-1)";
                const stroke = isCenter
                  ? "var(--accent-graph)"
                  : isSel
                  ? "var(--edge-outgoing)"
                  : n.node_type === "unresolved"
                  ? "var(--madder)"
                  : isHovered
                  ? "var(--edge-incoming)"
                  : "var(--silt)";
                const shortLabel =
                  n.label.includes("/") ? n.label.split("/").slice(-2).join("/") : n.label;

                return (
                  <motion.g
                    key={n.id}
                    initial={{ opacity: 0, scale: 0.55 }}
                    animate={{
                      opacity: isDimmedNode ? 0.28 : 1,
                      scale: isHovered ? 1.07 : 1,
                    }}
                    exit={{ opacity: 0, scale: 0.65 }}
                    transition={{
                      opacity: { duration: 0.15, ease: "easeOut" },
                      scale: { duration: 0.2, ease: [0.16, 1, 0.3, 1] },
                    }}
                    transform={`translate(${n.x}, ${n.y})`}
                    onMouseEnter={() => setHoveredNodeId(n.id)}
                    onMouseLeave={() => setHoveredNodeId((cur) => (cur === n.id ? null : cur))}
                    onClick={() => {
                      setSelectedNode(n);
                      focusNodeCamera(n.x, n.y);
                      const firstEdge = edges.find(
                        (ed) => ed.source_node_id === n.id || ed.target_node_id === n.id
                      );
                      if (firstEdge) setSelectedEdge(firstEdge);
                      if (!isCenter && onRecenter && n.node_type !== "unresolved") {
                        onRecenter(n.id);
                      }
                    }}
                    style={{
                      cursor: "pointer",
                      transformOrigin: "0px 0px",
                      transition: "transform 360ms cubic-bezier(0.16, 1, 0.3, 1)",
                    }}
                  >
                    {isCenter || isSel || isHovered ? (
                      <circle
                        r={n.r + 7}
                        fill={isCenter ? "var(--accent-graph-soft)" : "var(--edge-incoming-soft)"}
                        filter="url(#ca-gv-node-glow)"
                      />
                    ) : null}
                    {n.node_type === "class" ? (
                      <>
                        <rect
                          x={-16}
                          y={-12}
                          width={32}
                          height={24}
                          rx={4}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={isCenter ? 2 : 1.5}
                        />
                        <line x1={-11} y1={-12} x2={-11} y2={12} stroke={stroke} strokeWidth={1.5} />
                      </>
                    ) : n.node_type === "function" || n.node_type === "method" ? (
                      <circle
                        r={isCenter ? 15 : 11}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isCenter ? 2 : 1.5}
                      />
                    ) : n.node_type === "test_candidate" ? (
                      <polygon
                        points="0,-14 14,0 0,14 -14,0"
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={1.5}
                      />
                    ) : n.node_type === "unresolved" ? (
                      <>
                        <circle
                          r={12}
                          fill={fill}
                          stroke="var(--madder)"
                          strokeWidth={1.5}
                          strokeDasharray="2 3"
                        />
                        <text
                          y={4}
                          textAnchor="middle"
                          fill="var(--madder)"
                          fontSize="11"
                          fontFamily="monospace"
                        >
                          ?
                        </text>
                      </>
                    ) : (
                      <rect
                        x={isCenter ? -18 : -14}
                        y={isCenter ? -13 : -10}
                        width={isCenter ? 36 : 28}
                        height={isCenter ? 26 : 20}
                        rx={4}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isCenter ? 2 : 1.5}
                      />
                    )}

                    <text
                      y={26}
                      textAnchor="middle"
                      fill={isCenter ? "var(--bone)" : "var(--dust)"}
                      fontSize="10.5"
                      fontFamily="var(--font-mono)"
                    >
                      {shortLabel}
                    </text>
                  </motion.g>
                );
              })}
              </AnimatePresence>
              </motion.g>
            </svg>
            {hiddenEdgesCount > 0 ? (
              <div
                style={{
                  padding: "10px 14px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.07)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  fontSize: "0.8125rem",
                  color: "var(--dust)",
                }}
              >
                <span>{hiddenEdgesCount} more truncated by server depth limit</span>
                <div style={{ display: "flex", gap: "8px" }}>
                  {onChangeDepth && depth < 3 ? (
                    <button
                      type="button"
                      onClick={() => onChangeDepth(depth + 1)}
                      className="ca-btn ca-btn-secondary"
                      style={{ minHeight: "34px", padding: "4px 10px" }}
                    >
                      Expand depth
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          /* CP-12 Table Twin */
          <div style={{ overflowX: "auto", border: "1px solid var(--line)", borderRadius: "var(--radius-data)" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--line-strong)", color: "var(--silt)", textAlign: "left" }}>
                  <th style={{ padding: "10px 12px" }}>From</th>
                  <th style={{ padding: "10px 12px" }}>To</th>
                  <th style={{ padding: "10px 12px" }}>Edge</th>
                  <th style={{ padding: "10px 12px" }}>Class</th>
                  <th style={{ padding: "10px 12px" }}>Location</th>
                  <th style={{ padding: "10px 12px" }}>Parser</th>
                </tr>
              </thead>
              <tbody>
                {displayedEdges.map((e) => (
                  <tr
                    key={e.id}
                    onClick={() => setSelectedEdge(e)}
                    style={{
                      borderBottom: "1px solid var(--line)",
                      background: selectedEdge?.id === e.id ? "var(--soil-2)" : "transparent",
                      cursor: "pointer",
                    }}
                  >
                    <td className="mono" style={{ padding: "9px 12px", color: "var(--bone)" }}>
                      {e.source_label}
                    </td>
                    <td className="mono" style={{ padding: "9px 12px", color: "var(--dust)" }}>
                      {e.target_label}
                    </td>
                    <td className="mono" style={{ padding: "9px 12px" }}>
                      {e.edge_type}
                    </td>
                    <td
                      className="mono"
                      style={{
                        padding: "9px 12px",
                        color:
                          e.resolution_status === "direct_static"
                            ? "var(--verdigris)"
                            : e.resolution_status === "unresolved"
                            ? "var(--madder)"
                            : "var(--dust)",
                      }}
                    >
                      {CLASS_LABEL[e.resolution_status] || e.resolution_status}
                    </td>
                    <td className="mono" style={{ padding: "9px 12px" }}>
                      {e.source_path}:{e.source_line_start}
                    </td>
                    <td className="mono" style={{ padding: "9px 12px", color: "var(--silt)" }}>
                      {e.parser_version}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Provenance Inspector */}
        <motion.aside
          key={selectedNode?.id || selectedEdge?.id || "inspector-idle"}
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          style={{
            border: "1px solid var(--line)",
            background: "var(--soil-1)",
            padding: "16px",
            borderRadius: "var(--radius-data)",
            display: "grid",
            gap: "14px",
          }}
        >
          <h3 className="h3-title">Provenance inspector</h3>
          {selectedNode ? (
            <div style={{ borderBottom: "1px solid var(--line)", paddingBottom: "12px" }}>
              <div className="mono" style={{ fontSize: "0.75rem", color: "var(--verdigris)" }}>
                Node · {selectedNode.node_type}
              </div>
              <div className="mono" style={{ fontSize: "0.875rem", overflowWrap: "anywhere", marginTop: "4px" }}>
                {selectedNode.label}
              </div>
              {selectedNode.path && selectedNode.node_type !== "unresolved" ? (
                <Link
                  href={`${basePath}/explore?file=${encodeURIComponent(selectedNode.path)}`}
                  style={{ fontSize: "0.8125rem", color: "var(--dust)", display: "inline-block", marginTop: "6px" }}
                >
                  Open in Explorer
                </Link>
              ) : null}
            </div>
          ) : null}

          {selectedEdge ? (
            <div style={{ display: "grid", gap: "8px" }}>
              <div className="mono" style={{ fontSize: "0.75rem", color: "var(--dust)" }}>
                {selectedEdge.source_label} —[{selectedEdge.edge_type}]→ {selectedEdge.target_label}
              </div>
              <EvidenceChip
                path={selectedEdge.source_path}
                lineStart={selectedEdge.source_line_start}
                lineEnd={selectedEdge.source_line_end}
                evidenceType={selectedEdge.evidence_type}
                edgeClass={selectedEdge.resolution_status}
                parserVersion={selectedEdge.parser_version}
              />
              {selectedEdge.unresolved_reason ? (
                <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--madder)" }}>
                  {selectedEdge.unresolved_reason}
                </p>
              ) : null}
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--silt)" }}>
              Select a node or edge to inspect its source location and evidence class.
            </p>
          )}
        </motion.aside>
      </div>
    </div>
  );
}
