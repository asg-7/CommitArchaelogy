export function ProvenanceLegend() {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "20px",
        alignItems: "center",
        padding: "10px 14px",
        border: "1px solid var(--border-hairline)",
        background: "var(--bg-panel)",
        borderRadius: "var(--radius-data)",
        fontSize: "0.8125rem",
      }}
      aria-label="Dependency edge provenance legend"
    >
      <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
        <svg width="36" height="12" viewBox="0 0 36 12" aria-hidden="true">
          <line x1="0" y1="6" x2="26" y2="6" stroke="var(--verdigris)" strokeWidth="1.5" />
          <polygon points="26,2 34,6 26,10" fill="var(--verdigris)" />
        </svg>
        <span style={{ color: "var(--bone)" }}>Direct static</span>
        <span className="mono" style={{ color: "var(--silt)", fontSize: "0.75rem" }}>
          (direct)
        </span>
      </div>

      <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
        <svg width="36" height="12" viewBox="0 0 36 12" aria-hidden="true">
          <line
            x1="0"
            y1="6"
            x2="26"
            y2="6"
            stroke="var(--dust)"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          <polyline
            points="25,2 33,6 25,10"
            fill="none"
            stroke="var(--dust)"
            strokeWidth="1.5"
          />
        </svg>
        <span style={{ color: "var(--dust)" }}>Heuristic</span>
        <span className="mono" style={{ color: "var(--silt)", fontSize: "0.75rem" }}>
          (possible)
        </span>
      </div>

      <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
        <svg width="38" height="14" viewBox="0 0 38 14" aria-hidden="true">
          <line
            x1="0"
            y1="7"
            x2="22"
            y2="7"
            stroke="var(--madder)"
            strokeWidth="1.5"
            strokeDasharray="1 4"
            strokeLinecap="round"
          />
          <circle cx="29" cy="7" r="5" fill="none" stroke="var(--madder)" strokeWidth="1.5" />
          <text
            x="29"
            y="10"
            textAnchor="middle"
            fill="var(--madder)"
            fontSize="8"
            fontFamily="monospace"
          >
            ?
          </text>
        </svg>
        <span style={{ color: "var(--madder)" }}>Unresolved / dynamic</span>
        <span className="mono" style={{ color: "var(--silt)", fontSize: "0.75rem" }}>
          (unresolved)
        </span>
      </div>
    </div>
  );
}
