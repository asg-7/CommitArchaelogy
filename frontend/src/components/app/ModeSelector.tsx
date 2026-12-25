"use client";

import { useRef, useState } from "react";

export const WORKSPACE_MODES = ["structure", "investigation", "evolution"] as const;
export type WorkspaceMode = typeof WORKSPACE_MODES[number];

export function ModeSelector({ value, onChange }: { value: WorkspaceMode; onChange: (mode: WorkspaceMode) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const start = useRef<number | null>(null);
  const dragged = useRef(false);
  const [preview, setPreview] = useState<number | null>(null);
  const index = WORKSPACE_MODES.indexOf(value);
  const position = (x: number) => {
    const rect = track.current?.getBoundingClientRect();
    return rect ? Math.max(0, Math.min(2, (x - rect.left) / rect.width * 3 - 0.5)) : index;
  };
  return (
    <div ref={track} role="tablist" aria-label="Workspace view mode"
      onPointerDown={e => { start.current = e.clientX; dragged.current = false; }}
      onPointerMove={e => {
        if (start.current === null || Math.abs(e.clientX - start.current) < 7 && !dragged.current) return;
        dragged.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        setPreview(position(e.clientX));
      }}
      onPointerUp={e => {
        if (dragged.current) {
          const next = Math.round(position(e.clientX));
          onChange(WORKSPACE_MODES[next]);
          buttons.current[next]?.focus();
        }
        start.current = null;
        setPreview(null);
      }}
      onPointerCancel={() => { start.current = null; dragged.current = false; setPreview(null); }}
      className="workspace-mode-selector">
      <span aria-hidden="true" className="workspace-mode-indicator"
        style={{ transform: `translateX(${(preview ?? index) * 100}%)`, transition: preview === null ? undefined : "none" }} />
      {WORKSPACE_MODES.map((mode, i) => (
        <button key={mode} ref={el => { buttons.current[i] = el; }} type="button" role="tab"
          aria-selected={value === mode} tabIndex={value === mode ? 0 : -1}
          onClick={() => { if (!dragged.current) onChange(mode); dragged.current = false; }}
          onKeyDown={e => {
            const next = e.key === "ArrowRight" ? (i + 1) % 3 : e.key === "ArrowLeft" ? (i + 2) % 3 :
              e.key === "Home" ? 0 : e.key === "End" ? 2 : -1;
            if (next < 0) return;
            e.preventDefault(); onChange(WORKSPACE_MODES[next]); buttons.current[next]?.focus();
          }}>
          {mode[0].toUpperCase() + mode.slice(1)}
        </button>
      ))}
    </div>
  );
}
