"use client";

import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { EvidenceChip } from "@/components/ui/EvidenceChip";
import type {
  ArchitectureComponent,
  ArchitectureConnection,
  ArchitectureResponse,
} from "@/lib/api";

interface ArchitectureGraphProps {
  owner: string;
  repo: string;
  data: ArchitectureResponse;
}

const EDGE_VERB: Record<string, string> = {
  imports: "imports",
  renders: "renders",
  calls: "calls",
  tested_by: "tested by",
  possible_test_for: "possible test",
  references: "references",
};

const PILL_W = 196;
const PILL_H = 54;
const PILL_GAP_Y = 18;
const GROUP_PAD_X = 18;
const GROUP_HEADER_H = 38;
const GROUP_GAP_X = 76;
const GROUP_GAP_Y = 36;

export function ArchitectureGraph({ owner, repo, data }: ArchitectureGraphProps) {
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const [query, setQuery] = useState("");
  const [relFilter, setRelFilter] = useState<string>("all");
  const [showUncertain, setShowUncertain] = useState<boolean>(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [hoveredCompId, setHoveredCompId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const filteredConnections = useMemo(() => {
    return data.connections.filter((c) => {
      if (!showUncertain && c.resolution_status !== "direct_static") return false;
      if (relFilter !== "all" && c.edge_type !== relFilter) return false;
      return true;
    });
  }, [data.connections, relFilter, showUncertain]);

  const compById = useMemo(() => {
    const m = new Map<string, ArchitectureComponent>();
    for (const c of data.components) m.set(c.id, c);
    return m;
  }, [data.components]);

  const searchMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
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
  }, [data.components, query]);

  // Arrange groups in a clean 2D directional grid (max 3 columns of groups)
  const layout = useMemo(() => {
    const groups = [...data.groups].sort((a, b) => b.edge_count - a.edge_count || a.name.localeCompare(b.name));
    const cols = Math.min(3, Math.max(1, groups.length));
    const colHeights = new Array(cols).fill(24);
    const groupBoxes: Array<{
      name: string;
      x: number;
      y: number;
      w: number;
      h: number;
      collapsed: boolean;
      componentCount: number;
      edgeCount: number;
      items: Array<ArchitectureComponent & { x: number; y: number }>;
    }> = [];
    const nodePos = new Map<string, { x: number; y: number; cx: number; cy: number; collapsedToGroup?: string }>();
    const groupPos = new Map<string, { cx: number; cy: number }>();

    const groupW = PILL_W + GROUP_PAD_X * 2;

    for (const g of groups) {
      // Pick shortest column so the canvas stays balanced
      let colIdx = 0;
      for (let i = 1; i < cols; i++) {
        if (colHeights[i] < colHeights[colIdx]) colIdx = i;
      }
      const gx = 28 + colIdx * (groupW + GROUP_GAP_X);
      const gy = colHeights[colIdx];
      const collapsed = Boolean(collapsedGroups[g.name]);

      const comps = g.component_ids
        .map((id) => compById.get(id))
        .filter((c): c is ArchitectureComponent => Boolean(c));

      const items: Array<ArchitectureComponent & { x: number; y: number }> = [];
      let gh = GROUP_HEADER_H + 14;
      if (!collapsed) {
        comps.forEach((c, idx) => {
          const px = gx + GROUP_PAD_X;
          const py = gy + GROUP_HEADER_H + idx * (PILL_H + PILL_GAP_Y);
          items.push({ ...c, x: px, y: py });
          nodePos.set(c.id, {
            x: px,
            y: py,
            cx: px + PILL_W / 2,
            cy: py + PILL_H / 2,
          });
        });
        gh = GROUP_HEADER_H + comps.length * PILL_H + Math.max(0, comps.length - 1) * PILL_GAP_Y + 18;
      } else {
        gh = GROUP_HEADER_H + 26;
        for (const c of comps) {
          nodePos.set(c.id, {
            x: gx,
            y: gy,
            cx: gx + groupW / 2,
            cy: gy + gh / 2,
            collapsedToGroup: g.name,
          });
        }
      }

      groupPos.set(g.name, { cx: gx + groupW / 2, cy: gy + gh / 2 });
      groupBoxes.push({
        name: g.name,
        x: gx,
        y: gy,
        w: groupW,
        h: gh,
        collapsed,
        componentCount: comps.length,
        edgeCount: g.edge_count,
        items,
      });
      colHeights[colIdx] = gy + gh + GROUP_GAP_Y;
    }

    const totalW = Math.max(820, cols * (groupW + GROUP_GAP_X) + 40);
    const totalH = Math.max(460, Math.max(...colHeights) + 28);
    return { groupBoxes, nodePos, totalW, totalH };
  }, [data.groups, compById, collapsedGroups]);

  // Active focus set from hover OR locked selection
  const activeCompId = hoveredCompId || selectedCompId;
  const activeEdgeId = hoveredEdgeId || selectedEdgeId;

  const { litNodes, litEdges } = useMemo(() => {
    const nSet = new Set<string>();
    const eSet = new Set<string>();
    if (activeEdgeId) {
      const ed = filteredConnections.find((e) => e.id === activeEdgeId);
      if (ed) {
        eSet.add(ed.id);
        nSet.add(ed.source_id);
        nSet.add(ed.target_id);
      }
      return { litNodes: nSet, litEdges: eSet };
    }
    if (activeCompId) {
      nSet.add(activeCompId);
      for (const e of filteredConnections) {
        if (e.source_id === activeCompId || e.target_id === activeCompId) {
          eSet.add(e.id);
          nSet.add(e.source_id);
          nSet.add(e.target_id);
        }
      }
      return { litNodes: nSet, litEdges: eSet };
    }
    return { litNodes: null as Set<string> | null, litEdges: null as Set<string> | null };
  }, [activeCompId, activeEdgeId, filteredConnections]);

  const selectedComp = selectedCompId ? compById.get(selectedCompId) || null : null;
  const selectedEdge = selectedEdgeId
    ? filteredConnections.find((e) => e.id === selectedEdgeId) || null
    : null;

  const selectedCompConnections = useMemo(() => {
    if (!selectedComp) return { outgoing: [] as ArchitectureConnection[], incoming: [] as ArchitectureConnection[] };
    return {
      outgoing: filteredConnections.filter((e) => e.source_id === selectedComp.id),
      incoming: filteredConnections.filter((e) => e.target_id === selectedComp.id),
    };
  }, [selectedComp, filteredConnections]);

  const focusComponent = (compId: string) => {
    setSelectedEdgeId(null);
    setSelectedCompId(compId);
    const pos = layout.nodePos.get(compId);
    if (pos) {
      const comp = compById.get(compId);
      if (comp && collapsedGroups[comp.group]) {
        setCollapsedGroups((prev) => ({ ...prev, [comp.group]: false }));
      }
      setZoom(1.1);
      setPan({
        x: layout.totalW / 2 - pos.cx * 1.1,
        y: Math.min(0, 220 - pos.cy * 1.1),
      });
    }
  };

  const allCollapsed =
    data.groups.length > 0 && data.groups.every((g) => Boolean(collapsedGroups[g.name]));

  const toggleAllGroups = () => {
    if (allCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of data.groups) next[g.name] = true;
      setCollapsedGroups(next);
    }
  };

  return (
    <div style={{ display: "grid", gap: "24px" }}>
      {/* Compact Graph Toolbar */}
      <div
        data-cursor-ignore="true"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          padding: "10px 14px",
          background: "var(--soil-1)",
          border: "1px solid var(--line)",
          borderRadius: "var(--radius-control)",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", flex: "1 1 320px" }}>
          <div style={{ position: "relative", flex: "1 1 210px", maxWidth: "300px" }}>
            <Search
              size={14}
              strokeWidth={1.5}
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "10px",
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--silt)",
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                const val = e.target.value.trim().toLowerCase();
                if (val) {
                  const first = data.components.find(
                    (c) =>
                      c.name.toLowerCase().includes(val) ||
                      c.file_name.toLowerCase().includes(val)
                  );
                  if (first) setHoveredCompId(first.id);
                } else {
                  setHoveredCompId(null);
                }
              }}
              placeholder="Search files and components..."
              aria-label="Search files and components"
              style={{
                width: "100%",
                minHeight: "36px",
                padding: "6px 10px 6px 30px",
                fontSize: "0.8125rem",
                fontFamily: "var(--font-mono)",
                background: "var(--soil-0)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
                color: "var(--bone)",
              }}
            />
          </div>

          <select
            aria-label="Filter relationship type"
            value={relFilter}
            onChange={(e) => setRelFilter(e.target.value)}
            style={{
              minHeight: "36px",
              padding: "6px 10px",
              fontSize: "0.8125rem",
              background: "var(--soil-0)",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-control)",
              color: "var(--bone)",
            }}
          >
            <option value="all">All relationships ({data.connections.length})</option>
            <option value="imports">Imports</option>
            <option value="renders">Renders</option>
            <option value="calls">Calls</option>
            <option value="tested_by">Tests</option>
          </select>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "0.78rem",
              color: "var(--dust)",
              cursor: "pointer",
              paddingInline: "4px",
            }}
          >
            <input
              type="checkbox"
              checked={showUncertain}
              onChange={(e) => setShowUncertain(e.target.checked)}
            />
            <span>Uncertain links</span>
          </label>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={toggleAllGroups}
            className="ca-btn ca-btn-secondary"
            style={{ minHeight: "34px", padding: "4px 10px", fontSize: "0.78rem" }}
          >
            {allCollapsed ? "Expand groups" : "Collapse groups"}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in"
            className="ca-btn ca-btn-secondary"
            style={{ minHeight: "34px", minWidth: "34px", padding: "4px" }}
          >
            <ZoomIn size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out"
            className="ca-btn ca-btn-secondary"
            style={{ minHeight: "34px", minWidth: "34px", padding: "4px" }}
          >
            <ZoomOut size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              setSelectedCompId(null);
              setSelectedEdgeId(null);
            }}
            aria-label="Reset and fit graph"
            className="ca-btn ca-btn-secondary"
            style={{ minHeight: "34px", padding: "4px 10px", fontSize: "0.78rem" }}
          >
            <Maximize2 size={13} strokeWidth={1.5} />
            <span>Fit</span>
          </button>
        </div>
      </div>

      {/* Main Canvas + Contextual Inspector */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            selectedComp || selectedEdge ? "minmax(0, 1fr) minmax(290px, 350px)" : "1fr",
          gap: "18px",
          alignItems: "start",
        }}
      >
        <div
          style={{
            position: "relative",
            border: "1px solid var(--line)",
            background: "var(--soil-1)",
            borderRadius: "var(--radius-control)",
            overflow: "auto",
            minHeight: "500px",
            maxHeight: "76vh",
          }}
        >
          <svg
            role="img"
            aria-label={`Architecture graph for ${owner}/${repo} with ${data.components.length} components and ${filteredConnections.length} connections`}
            viewBox={`0 0 ${layout.totalW} ${layout.totalH}`}
            style={{
              width: "100%",
              minWidth: "740px",
              height: "auto",
              display: "block",
            }}
            onClick={() => {
              setSelectedCompId(null);
              setSelectedEdgeId(null);
            }}
          >
            <defs>
              <marker
                id="arch-arrow-muted"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#686257" />
              </marker>
              <marker
                id="arch-arrow-lit"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#6FB8A4" />
              </marker>
              <marker
                id="arch-arrow-ochre"
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#D49A3A" />
              </marker>
            </defs>

            <motion.g
              animate={{ x: pan.x, y: pan.y, scale: zoom }}
              transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: "0px 0px" }}
            >
              {/* Group containers */}
              {layout.groupBoxes.map((gb) => (
                <g key={`group-${gb.name}`}>
                  <rect
                    x={gb.x}
                    y={gb.y}
                    width={gb.w}
                    height={gb.h}
                    rx={8}
                    fill="#100E0C"
                    stroke="#2A2621"
                    strokeWidth={1}
                  />
                  <g
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setCollapsedGroups((prev) => ({ ...prev, [gb.name]: !prev[gb.name] }));
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    <text
                      x={gb.x + 14}
                      y={gb.y + 24}
                      fill="#B3AB9A"
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="var(--font-mono)"
                      style={{ textTransform: "uppercase", letterSpacing: "0.06em" }}
                    >
                      {gb.collapsed ? "▸" : "▾"} {gb.name} ({gb.componentCount})
                    </text>
                  </g>
                </g>
              ))}

              {/* Curved directional connection lines */}
              {filteredConnections.map((e) => {
                const s = layout.nodePos.get(e.source_id);
                const t = layout.nodePos.get(e.target_id);
                if (!s || !t) return null;
                if (s.collapsedToGroup && s.collapsedToGroup === t.collapsedToGroup) return null;

                const isLit = litEdges ? litEdges.has(e.id) : false;
                const isDimmed = litEdges !== null && !isLit;

                // Connect from right/left edge or center depending on relative X
                const sameCol = Math.abs(s.cx - t.cx) < 40;
                const x1 = sameCol ? s.cx + PILL_W / 2 : s.cx < t.cx ? s.x + PILL_W : s.x;
                const y1 = s.cy;
                const x2 = sameCol ? t.cx + PILL_W / 2 : s.cx < t.cx ? t.x : t.x + PILL_W;
                const y2 = t.cy;
                const dx = sameCol ? 54 : Math.max(46, Math.abs(x2 - x1) * 0.45);
                const c1x = sameCol ? x1 + dx : s.cx < t.cx ? x1 + dx : x1 - dx;
                const c2x = sameCol ? x2 + dx : s.cx < t.cx ? x2 - dx : x2 + dx;
                const pathD = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
                const midX = (x1 + 2 * ((c1x + c2x) / 2) + x2) / 4;
                const midY = (y1 + 2 * ((y1 + y2) / 2) + y2) / 4;

                const isHeuristic = e.resolution_status !== "direct_static";
                const litColor = isHeuristic ? "#D49A3A" : "#6FB8A4";
                const litMarker = isHeuristic ? "url(#arch-arrow-ochre)" : "url(#arch-arrow-lit)";

                return (
                  <g
                    key={e.id}
                    onMouseEnter={() => setHoveredEdgeId(e.id)}
                    onMouseLeave={() => setHoveredEdgeId((cur) => (cur === e.id ? null : cur))}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedCompId(null);
                      setSelectedEdgeId(e.id);
                    }}
                    style={{
                      cursor: "pointer",
                      opacity: isDimmed ? 0.14 : 1,
                      transition: "opacity 150ms ease-out",
                    }}
                  >
                    {/* Wide invisible hit target */}
                    <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />

                    {/* Base path */}
                    <path
                      d={pathD}
                      fill="none"
                      stroke={isLit ? litColor : "#3A352E"}
                      strokeWidth={isLit ? 2 : 1.15}
                      strokeDasharray={isHeuristic ? "5 4" : undefined}
                      markerEnd={isLit ? litMarker : "url(#arch-arrow-muted)"}
                    />

                    {/* GitDiagram-style directional light pulse when hovered/selected */}
                    {isLit ? (
                      <motion.path
                        key={`lit-${activeCompId || activeEdgeId}-${e.id}`}
                        d={pathD}
                        fill="none"
                        stroke={litColor}
                        strokeWidth={2.4}
                        initial={{ pathLength: 0, opacity: 0.9 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                      />
                    ) : null}

                    {/* Relationship verb label on lit connections */}
                    {isLit ? (
                      <g transform={`translate(${midX}, ${midY})`} style={{ pointerEvents: "none" }}>
                        <rect
                          x={-34}
                          y={-10}
                          width={68}
                          height={18}
                          rx={4}
                          fill="#12100E"
                          stroke={litColor}
                          strokeWidth={0.9}
                        />
                        <text
                          y={3}
                          textAnchor="middle"
                          fill="#EDE6D5"
                          fontSize="9.5"
                          fontFamily="var(--font-mono)"
                        >
                          {EDGE_VERB[e.edge_type] || e.edge_type}
                        </text>
                      </g>
                    ) : null}
                  </g>
                );
              })}

              {/* Component Pills */}
              {layout.groupBoxes.flatMap((gb) =>
                gb.items.map((comp) => {
                  const isSelected = selectedCompId === comp.id;
                  const isHovered = hoveredCompId === comp.id;
                  const isLit = litNodes ? litNodes.has(comp.id) : false;
                  const isSearchHit = searchMatches ? searchMatches.has(comp.id) : false;
                  const isDimmed =
                    (litNodes !== null && !isLit) ||
                    (searchMatches !== null && !isSearchHit && !isLit);

                  const borderColor = isSelected
                    ? "#EDE6D5"
                    : isHovered || isSearchHit
                    ? "#6FB8A4"
                    : isLit
                    ? "#6FB8A4"
                    : "#3A352E";

                  const pillFill = isSelected || isHovered ? "#24201B" : "#181512";

                  return (
                    <motion.g
                      key={comp.id}
                      transform={`translate(${comp.x}, ${comp.y})`}
                      animate={{ opacity: isDimmed ? 0.28 : 1 }}
                      transition={{ duration: 0.15, ease: "easeOut" }}
                      onMouseEnter={() => setHoveredCompId(comp.id)}
                      onMouseLeave={() => setHoveredCompId((cur) => (cur === comp.id ? null : cur))}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        focusComponent(comp.id);
                      }}
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        width={PILL_W}
                        height={PILL_H}
                        rx={8}
                        fill={pillFill}
                        stroke={borderColor}
                        strokeWidth={isSelected || isHovered ? 1.8 : 1}
                      />
                      <text
                        x={12}
                        y={23}
                        fill="#EDE6D5"
                        fontSize="12.5"
                        fontWeight="600"
                        fontFamily="var(--font-sans)"
                      >
                        {comp.name.length > 22 ? `${comp.name.slice(0, 21)}…` : comp.name}
                      </text>
                      <text
                        x={12}
                        y={40}
                        fill="#8A8373"
                        fontSize="10.5"
                        fontFamily="var(--font-mono)"
                      >
                        {comp.file_name.length > 24
                          ? `${comp.file_name.slice(0, 23)}…`
                          : comp.file_name}
                      </text>
                    </motion.g>
                  );
                })
              )}
            </motion.g>
          </svg>
        </div>

        {/* Contextual Inspector (only visible when a component or connection is clicked) */}
        <AnimatePresence>
          {selectedComp || selectedEdge ? (
            <motion.aside
              key={selectedComp?.id || selectedEdge?.id}
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 18 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              style={{
                border: "1px solid var(--line-strong)",
                background: "var(--soil-1)",
                borderRadius: "var(--radius-control)",
                padding: "16px",
                display: "grid",
                gap: "14px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: "8px" }}>
                <div>
                  <div className="mono" style={{ fontSize: "0.72rem", color: "var(--verdigris)", textTransform: "uppercase" }}>
                    {selectedComp ? `${selectedComp.group} · ${selectedComp.language}` : "Connection"}
                  </div>
                  <h3 className="h3-title" style={{ marginTop: "4px", overflowWrap: "anywhere" }}>
                    {selectedComp
                      ? selectedComp.name
                      : `${selectedEdge?.source_label} → ${selectedEdge?.target_label}`}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCompId(null);
                    setSelectedEdgeId(null);
                  }}
                  aria-label="Close inspector"
                  className="ca-btn ca-btn-secondary"
                  style={{ minHeight: "32px", minWidth: "32px", padding: "4px" }}
                >
                  <X size={14} strokeWidth={1.5} />
                </button>
              </div>

              {selectedComp ? (
                <>
                  <div className="mono" style={{ fontSize: "0.78rem", color: "var(--dust)", overflowWrap: "anywhere" }}>
                    {selectedComp.path} · {selectedComp.line_count} lines
                  </div>

                  <div>
                    <div style={{ fontSize: "0.78rem", color: "var(--silt)", marginBottom: "6px" }}>
                      Uses ({selectedCompConnections.outgoing.length})
                    </div>
                    {selectedCompConnections.outgoing.length === 0 ? (
                      <div style={{ fontSize: "0.8rem", color: "var(--silt)" }}>No outgoing static edges.</div>
                    ) : (
                      <div style={{ display: "grid", gap: "4px" }}>
                        {selectedCompConnections.outgoing.slice(0, 8).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => focusComponent(c.target_id)}
                            className="mono"
                            style={{
                              textAlign: "left",
                              background: "var(--soil-0)",
                              border: "1px solid var(--line)",
                              borderRadius: "var(--radius-data)",
                              padding: "6px 8px",
                              fontSize: "0.75rem",
                              color: "var(--bone)",
                              cursor: "pointer",
                            }}
                          >
                            <span style={{ color: "var(--verdigris)" }}>{c.edge_type}</span> → {c.target_label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: "0.78rem", color: "var(--silt)", marginBottom: "6px" }}>
                      Used by ({selectedCompConnections.incoming.length})
                    </div>
                    {selectedCompConnections.incoming.length === 0 ? (
                      <div style={{ fontSize: "0.8rem", color: "var(--silt)" }}>No incoming static edges.</div>
                    ) : (
                      <div style={{ display: "grid", gap: "4px" }}>
                        {selectedCompConnections.incoming.slice(0, 8).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => focusComponent(c.source_id)}
                            className="mono"
                            style={{
                              textAlign: "left",
                              background: "var(--soil-0)",
                              border: "1px solid var(--line)",
                              borderRadius: "var(--radius-data)",
                              padding: "6px 8px",
                              fontSize: "0.75rem",
                              color: "var(--bone)",
                              cursor: "pointer",
                            }}
                          >
                            {c.source_label} <span style={{ color: "var(--ochre)" }}>({c.edge_type})</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", paddingTop: "6px", borderTop: "1px solid var(--line)" }}>
                    <a
                      href={selectedComp.github_url}
                      target="_blank"
                      rel="noreferrer"
                      className="ca-btn ca-btn-secondary"
                      style={{ minHeight: "34px", padding: "6px 10px", fontSize: "0.78rem" }}
                    >
                      <ExternalLink size={13} strokeWidth={1.5} />
                      <span>GitHub source</span>
                    </a>
                    <Link
                      href={`${basePath}/explore?file=${encodeURIComponent(selectedComp.path)}`}
                      className="ca-btn ca-btn-secondary"
                      style={{ minHeight: "34px", padding: "6px 10px", fontSize: "0.78rem" }}
                    >
                      Inspect file
                    </Link>
                    <Link
                      href={`${basePath}/impact`}
                      className="ca-btn ca-btn-secondary"
                      style={{ minHeight: "34px", padding: "6px 10px", fontSize: "0.78rem" }}
                    >
                      Trace impact
                    </Link>
                  </div>
                </>
              ) : selectedEdge ? (
                <div style={{ display: "grid", gap: "10px" }}>
                  <div className="mono" style={{ fontSize: "0.8125rem", color: "var(--dust)" }}>
                    Relationship: <span style={{ color: "var(--bone)" }}>{selectedEdge.edge_type}</span>
                  </div>
                  <EvidenceChip
                    path={selectedEdge.source_path}
                    lineStart={selectedEdge.source_line_start}
                    evidenceType={selectedEdge.evidence_type}
                    edgeClass={selectedEdge.resolution_status}
                  />
                  <div style={{ fontSize: "0.8rem", color: "var(--silt)" }}>
                    {selectedEdge.resolution_status === "direct_static"
                      ? "Directly established from static AST extraction."
                      : "Possible relationship inferred heuristically."}
                  </div>
                </div>
              ) : null}
            </motion.aside>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Underneath the graph: "How {owner}/{repo} works" */}
      <section
        aria-label={`How ${owner}/${repo} works`}
        style={{
          borderTop: "1px solid var(--line)",
          paddingTop: "24px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: "24px",
          alignItems: "start",
        }}
      >
        <div style={{ display: "grid", gap: "10px" }}>
          <h2 className="h3-title">How {owner}/{repo} works</h2>
          <p style={{ margin: 0, color: "var(--dust)", fontSize: "0.9375rem", lineHeight: 1.65, maxWidth: "64ch" }}>
            {data.summary.text}
          </p>
          <div style={{ display: "flex", gap: "24px", paddingTop: "8px" }}>
            <div>
              <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, color: "var(--bone)" }}>
                {data.summary.components_count}
              </div>
              <div style={{ fontSize: "0.78rem", color: "var(--silt)" }}>Components</div>
            </div>
            <div>
              <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 700, color: "var(--verdigris)" }}>
                {data.summary.connections_count}
              </div>
              <div style={{ fontSize: "0.78rem", color: "var(--silt)" }}>Connections</div>
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gap: "10px" }}>
          <h3 style={{ margin: 0, fontSize: "0.875rem", color: "var(--dust)", fontWeight: 600 }}>
            Main entry points
          </h3>
          <div style={{ display: "grid", gap: "8px" }}>
            {data.summary.entry_points.map((ep) => {
              const comp = data.components.find((c) => c.path === ep.path);
              return (
                <button
                  key={ep.path}
                  type="button"
                  onClick={() => comp && focusComponent(comp.id)}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: "12px",
                    textAlign: "left",
                    padding: "8px 12px",
                    background: "var(--soil-1)",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--radius-data)",
                    cursor: comp ? "pointer" : "default",
                  }}
                >
                  <span className="mono" style={{ fontSize: "0.8125rem", color: "var(--bone)" }}>
                    {ep.file}
                  </span>
                  <span style={{ fontSize: "0.78rem", color: "var(--silt)" }}>{ep.role}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
