import { EvidenceChip } from "@/components/ui/EvidenceChip";
import { ProvenanceLegend } from "@/components/ui/ProvenanceLegend";
import { MagneticButton } from "@/components/motion/MagneticButton";
import { ParallaxStrata } from "@/components/motion/ParallaxStrata";
import { StaggerReveal } from "@/components/motion/StaggerReveal";
import { RepoInput } from "@/components/ui/RepoInput";

const FIXTURE_STRATA = [
  { label: "2026-01-10", density: 0.72 },
  { label: "2026-01-15", density: 0.95 },
  { label: "2026-01-20", density: 0.34 },
  { label: "2026-02-01", density: 0.58 },
  { label: "2026-02-05", density: 0.88 },
  { label: "2026-03-01", density: 0.41 },
];

export default function DesignLockPage() {
  return (
    <main style={{ minHeight: "100svh", background: "var(--soil-0)", color: "var(--bone)" }}>
      {/* Section 1: Marketing Opening Lock */}
      <section
        data-cursor-region="true"
        style={{
          position: "relative",
          minHeight: "min(88vh, 800px)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          paddingBlock: "32px 64px",
          borderBottom: "1px solid var(--line)",
          overflow: "hidden",
        }}
      >
        <ParallaxStrata bands={FIXTURE_STRATA} caption="Sample strata from fixture_py_basic @ d413d62c" />
        <header
          className="ca-container"
          style={{
            position: "relative",
            zIndex: 1,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <span
            style={{
              fontFamily: "var(--font-display)",
              fontWeight: 800,
              fontSize: "1.125rem",
              letterSpacing: "-0.02em",
            }}
          >
            Commit Archaeology
          </span>
          <span className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
            STAGE D · DESIGN LOCK · SAMPLE DATA FROM FIXTURES
          </span>
        </header>

        <div className="ca-container" style={{ position: "relative", zIndex: 1, paddingTop: "48px" }}>
          <h1 className="display-xl" style={{ maxWidth: "14ch" }}>
            How did this code get here?
          </h1>
          <p
            style={{
              maxWidth: "58ch",
              color: "var(--dust)",
              fontSize: "1.125rem",
              marginBlock: "24px 32px",
            }}
          >
            Paste a public GitHub repository. Get its structure, its history, and answers that point
            to the exact file and commit.
          </p>
          <RepoInput magnetic={true} cursorLabel="Paste a repo" />
        </div>
      </section>

      {/* Section 2: Provenance Language & Evidence Chips (Real Stage 1 fixture_py_basic output) */}
      <section className="ca-container" style={{ paddingBlock: "64px", borderBottom: "1px solid var(--line)" }}>
        <h2 className="h2-title" style={{ marginBottom: "16px" }}>
          Provenance Edge Language &amp; Evidence Chips
        </h2>
        <p style={{ color: "var(--dust)", maxWidth: "65ch", marginBottom: "24px" }}>
          Sample output from indexing <span className="mono">fixture_py_basic @ d413d62c1cf0</span>:
        </p>
        <ProvenanceLegend />

        <div
          style={{
            marginTop: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <EvidenceChip
            path="src/app.py"
            lineStart={2}
            lineEnd={2}
            evidenceType="ast_import"
            edgeClass="direct_static"
            parserVersion="ts-0.27.0"
          />
          <EvidenceChip
            path="tests/test_auth.py"
            lineStart={2}
            lineEnd={2}
            evidenceType="test_import_pairing"
            edgeClass="heuristic"
            parserVersion="ts-0.27.0"
          />
          <EvidenceChip
            path="src/plugins.py"
            lineStart={7}
            lineEnd={7}
            evidenceType="dynamic_importlib"
            edgeClass="unresolved"
            parserVersion="ts-0.27.0"
          />
        </div>
      </section>

      {/* Section 3: Paper Theme Exception (Ask Field Note) */}
      <section
        data-theme="paper"
        style={{
          background: "var(--paper-0)",
          color: "var(--ink)",
          paddingBlock: "72px",
          borderBottom: "1px solid var(--paper-line)",
        }}
      >
        <div className="ca-container">
          <h2 className="h2-title" style={{ marginBottom: "12px" }}>
            Ask, with proof (Paper theme token lock)
          </h2>
          <p className="mono" style={{ fontSize: "0.8125rem", color: "var(--ink-2)", marginBottom: "24px" }}>
            Sample · Recorded fixture_py_basic @ d413d62c1cf0
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "24px",
              borderTop: "1px solid var(--paper-line)",
              paddingTop: "24px",
            }}
          >
            <div>
              <h3 className="h3-title" style={{ marginBottom: "8px" }}>
                Where is token verification implemented?
              </h3>
              <p style={{ color: "var(--ink-2)", margin: 0 }}>
                Token verification is defined in <span className="mono">AuthService.verify_token</span> and
                called by <span className="mono">handle_request</span>.
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <EvidenceChip
                path="src/auth.py"
                lineStart={7}
                lineEnd={9}
                evidenceType="ast_definition"
                edgeClass="direct_static"
              />
              <EvidenceChip
                path="src/app.py"
                lineStart={11}
                lineEnd={11}
                evidenceType="ast_call"
                edgeClass="direct_static"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Motion Sandbox (M-01, M-02, M-04) */}
      <section className="ca-container" data-cursor-region="true" style={{ paddingBlock: "64px" }}>
        <h2 className="h2-title" style={{ marginBottom: "16px" }}>
          Motion Sandbox
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", marginBottom: "32px" }}>
          <MagneticButton cursorLabel="Open commit">Magnetic CTA</MagneticButton>
          <button
            type="button"
            className="ca-btn ca-btn-secondary"
            data-cursor="Expand neighbours"
          >
            Context cursor target
          </button>
        </div>

        <StaggerReveal stepMs={50}>
          {[
            "c4600744 · feat: add auth service and dynamic plugin loader",
            "30ce149b · feat: wire app request handler and auth tests",
            "d413d62c · docs: add README",
          ].map((row) => (
            <div
              key={row}
              className="mono"
              style={{
                padding: "12px 0",
                borderTop: "1px solid var(--line)",
                color: "var(--dust)",
                fontSize: "0.875rem",
              }}
            >
              {row}
            </div>
          ))}
        </StaggerReveal>
      </section>
    </main>
  );
}
