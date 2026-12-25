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
  const [edgeCap, setEdgeCap] = useState<number>(18);
  const [selectedEdge, setSelectedEdge] = useState<EdgeItem | null>(edges[0] || null);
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

  useEffect(() => {
    setEdgeCap(18);
  }, [centerNodeId, depth]);

  const displayedEdges = useMemo(() => edges.slice(0, edgeCap), [edges, edgeCap]);
  const hiddenEdgesCount = truncatedCount + Math.max(0, edges.length - displayedEdges.length);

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
    setSelectedEdge(edges[0] || null);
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
    const cx = 430;
    const cy = 250;
    const others = displayedNodes.filter((n) => n.id !== centerNodeId);
    const center = displayedNodes.find((n) => n.id === centerNodeId);
    const map = new Map<string, GraphNodeItem & { x: number; y: number }>();
    if (center) {
      map.set(center.id, { ...center, x: cx, y: cy });
    }
    const radius = compact ? 165 : 190;
    others.forEach((n, idx) => {
      const angle = (idx / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2;
      const ring = idx % 2 === 0 ? radius : radius * 0.72;
      map.set(n.id, {
        ...n,
        x: cx + Math.cos(angle) * ring * 1.65,
        y: cy + Math.sin(angle) * ring * 0.96,
      });
    });
    return map;
  }, [displayedNodes, centerNodeId, compact]);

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
              border: "1px solid var(--line)",
              background: "var(--soil-1)",
              borderRadius: "var(--radius-data)",
              overflow: "hidden",
            }}
          >
            <svg
              role="img"
              tabIndex={0}
              onKeyDown={handleSvgKeyDown}
              aria-label={`Focused dependency neighbourhood around ${selectedNode?.label || centerNodeId} at depth ${depth} showing ${displayedEdges.length} edges`}
              viewBox="0 0 860 500"
              style={{ width: "100%", height: "auto", display: "block" }}
            >
              <defs>
                <marker
                  id="arrow-direct"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#6FB8A4" />
                </marker>
                <marker
                  id="arrow-heuristic"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9" fill="none" stroke="#B3AB9A" strokeWidth="1.5" />
                </marker>
                <marker
                  id="mark-unresolved"
                  viewBox="0 0 14 14"
                  refX="18"
                  refY="7"
                  markerWidth="10"
                  markerHeight="10"
                  orient="auto"
                >
                  <circle cx="7" cy="7" r="5" fill="#12100E" stroke="#E5484D" strokeWidth="1.5" />
                </marker>
              </defs>

              <motion.g
                animate={{ x: camera.x, y: camera.y, scale: camera.scale }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: "0px 0px" }}
              >
              {/* Edges */}
              {displayedEdges.map((e) => {
                const s = positionedNodes.get(e.source_node_id);
                const t = positionedNodes.get(e.target_node_id);
                if (!s || !t) return null;
                const isSel = selectedEdge?.id === e.id;
                const isHoveredEdge = hoveredEdgeIds ? hoveredEdgeIds.has(e.id) : false;
                const isDimmedEdge = hoveredEdgeIds !== null && !isHoveredEdge;
                const stroke =
                  e.resolution_status === "direct_static"
                    ? "#6FB8A4"
                    : e.resolution_status === "heuristic"
                    ? "#B3AB9A"
                    : "#E5484D";
                const dash =
                  e.resolution_status === "direct_static"
                    ? undefined
                    : e.resolution_status === "heuristic"
                    ? "6 4"
                    : "1 4";
                const markerEnd =
                  e.resolution_status === "direct_static"
                    ? "url(#arrow-direct)"
                    : e.resolution_status === "heuristic"
                    ? "url(#arrow-heuristic)"
                    : "url(#mark-unresolved)";

                return (
                  <g
                    key={e.id}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedEdge(e);
                    }}
                    style={{
                      cursor: "pointer",
                      opacity: isDimmedEdge ? 0.18 : 1,
                      transition: "opacity 150ms ease-out",
                    }}
                  >
                    <line
                      x1={s.x}
                      y1={s.y}
                      x2={t.x}
                      y2={t.y}
                      stroke="transparent"
                      strokeWidth={12}
                    />
                    <line
                      x1={s.x}
                      y1={s.y}
                      x2={t.x}
                      y2={t.y}
                      stroke={isSel || isHoveredEdge ? "#EDE6D5" : stroke}
                      strokeWidth={isSel || isHoveredEdge ? 2.2 : 1.5}
                      strokeDasharray={dash}
                      strokeLinecap={e.resolution_status === "unresolved" ? "round" : "butt"}
                      markerEnd={markerEnd}
                    />
                    {isHoveredEdge ? (
                      <motion.line
                        key={`hover-draw-${hoveredNodeId}-${e.id}`}
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        stroke="#EDE6D5"
                        strokeWidth={2.2}
                        initial={{ pathLength: 0, opacity: 0.9 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                      />
                    ) : null}
                  </g>
                );
              })}

              {/* Nodes (§16 shapes) */}
              <AnimatePresence>
              {Array.from(positionedNodes.values()).map((n) => {
                const isCenter = n.id === centerNodeId;
                const isSel = selectedNode?.id === n.id;
                const isDimmedNode = hoveredNeighbors !== null && !hoveredNeighbors.has(n.id);
                const fill =
                  n.node_type === "unresolved"
                    ? "#1A1714"
                    : isCenter
                    ? "#1A1714"
                    : "#0B0A09";
                const stroke = isCenter
                  ? "#EDE6D5"
                  : isSel
                  ? "#D49A3A"
                  : n.node_type === "unresolved"
                  ? "#E5484D"
                  : "#6FB8A4";
                const shortLabel =
                  n.label.includes("/") ? n.label.split("/").slice(-2).join("/") : n.label;

                return (
                  <motion.g
                    key={n.id}
                    initial={{ opacity: 0, scale: 0.55 }}
                    animate={{
                      opacity: isDimmedNode ? 0.3 : 1,
                      scale: hoveredNodeId === n.id ? 1.06 : 1,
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
                    {n.node_type === "class" ? (
                      <>
                        <rect
                          x={-16}
                          y={-12}
                          width={32}
                          height={24}
                          rx={2}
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
                          stroke="#E5484D"
                          strokeWidth={1.5}
                          strokeDasharray="2 3"
                        />
                        <text
                          y={4}
                          textAnchor="middle"
                          fill="#E5484D"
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
                        rx={2}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isCenter ? 2 : 1.5}
                      />
                    )}

                    <text
                      y={26}
                      textAnchor="middle"
                      fill={isCenter ? "#EDE6D5" : "#B3AB9A"}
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
                  borderTop: "1px solid var(--line)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  fontSize: "0.8125rem",
                  color: "var(--dust)",
                }}
              >
                <span>{hiddenEdgesCount} more not shown</span>
                <div style={{ display: "flex", gap: "8px" }}>
                  {edges.length > displayedEdges.length ? (
                    <button
                      type="button"
                      onClick={() => setEdgeCap((c) => c + 18)}
                      className="ca-btn ca-btn-secondary"
                      style={{ minHeight: "34px", padding: "4px 10px" }}
                    >
                      Show more
                    </button>
                  ) : null}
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
