"use client";

import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { DescentLink } from "@/components/motion/DescentLink";
import { VoidNebulaCanvas } from "@/components/motion/VoidNebulaCanvas";
import { RepoInput } from "@/components/ui/RepoInput";

export default function MarketingLanding() {
  return (
    <div style={{ minHeight: "100vh", background: "#050505", color: "var(--bone)" }}>
      <MarketingNav />

      <section
        data-cursor-region="true"
        style={{
          position: "relative",
          minHeight: "min(calc(100vh - 76px), 780px)",
          display: "flex",
          alignItems: "center",
          borderBottom: "1px solid var(--line)",
          overflow: "hidden",
          paddingBlock: "48px 64px",
        }}
      >
        <VoidNebulaCanvas />

        <div className="ca-container" style={{ position: "relative", zIndex: 1 }}>
          <h1 className="display-l" style={{ maxWidth: "16ch" }}>
            See how any codebase connects.
          </h1>
          <p
            style={{
              maxWidth: "48ch",
              color: "var(--dust)",
              fontSize: "1.0625rem",
              marginBlock: "18px 28px",
            }}
          >
            Paste a public GitHub repository to map its components, trace live relationships, and
            inspect the source behind every link.
          </p>
          <RepoInput buttonLabel="Explore repository" magnetic={true} cursorLabel="Paste a repo" />
          <div
            style={{
              marginTop: "16px",
              display: "flex",
              flexWrap: "wrap",
              gap: "12px",
              fontSize: "0.875rem",
              color: "var(--silt)",
            }}
          >
            <span>Try an example:</span>
            <DescentLink
              href="/r/encode/httpx"
              cursorLabel="Open demo"
              className="mono"
              style={{ color: "var(--verdigris)", textDecoration: "none" }}
            >
              github.com/encode/httpx
            </DescentLink>
          </div>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
