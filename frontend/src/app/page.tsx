"use client";

import { ShieldAlert } from "lucide-react";
import { RepoInput } from "@/components/ui/RepoInput";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { StaggerReveal } from "@/components/motion/StaggerReveal";
import { ParallaxStrata } from "@/components/motion/ParallaxStrata";

const CARD_DATA = [
  {
    title: "Rejected Idea Check",
    desc: "Check whether a proposed change was previously considered and rejected — and why.",
    href: "/rejected-idea",
  },
  {
    title: "Repo Liveness",
    desc: "Check whether a repository is actively maintained — recent commits, issue response, and release cadence.",
    href: "/repo-liveness",
  },
  {
    title: "Dependency Upgrade Fear Check",
    desc: "Check whether upgrading a dependency will break your code — which symbols you use and whether they changed.",
    href: "/dependency-upgrade",
  },
];

export default function MarketingLanding() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <MarketingNav />

      {/* M1: Opening — Headline, sentence, and action visible at 1280x800 */}
      <section
        data-cursor-region="true"
        style={{
          position: "relative",
          minHeight: "min(calc(100vh - 76px), 740px)",
          display: "flex",
          alignItems: "center",
          borderBottom: "1px solid var(--line)",
          overflow: "hidden",
          paddingBlock: "40px 56px",
        }}
      >
        <ParallaxStrata
          bands={[
            { label: "2026-01-10", density: 0.72 },
            { label: "2026-01-15", density: 0.95 },
            { label: "2026-01-20", density: 0.34 },
          ]}
          caption="Commit density strata"
        />
        <div className="ca-container" style={{ position: "relative", zIndex: 1 }}>
          <h1 className="display-xl" style={{ maxWidth: "14ch" }}>
            One input. One verdict. Evidence.
          </h1>
          <p
            style={{
              maxWidth: "56ch",
              color: "var(--dust)",
              fontSize: "1.125rem",
              marginBlock: "22px 28px",
            }}
          >
            Paste a public GitHub repository. Get a single verdict on your question, backed by cited
            evidence from the indexed code.
          </p>
          <RepoInput magnetic={true} cursorLabel="Paste a repo" />
        </div>
      </section>

      {/* Three verdict cards */}
      <section
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <StaggerReveal stepMs={50}>
          {CARD_DATA.map((card, i) => (
            <a
              key={i}
              href={card.href}
              style={{
                display: "block",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-sheet)",
                background: "var(--soil-1)",
                padding: "32px",
                textDecoration: "none",
                color: "var(--bone)",
                transition: "border-color 160ms, transform 160ms",
              }}
            >
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--verdigris)", marginBottom: "12px", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                verdict
                <ShieldAlert size={14} strokeWidth={1.5} />
              </div>
              <h2 className="h2-title" style={{ margin: "0 0 10px 0" }}>
                {card.title}
              </h2>
              <p style={{ color: "var(--dust)", lineHeight: 1.6, margin: 0 }}>
                {card.desc}
              </p>
            </a>
          ))}
        </StaggerReveal>
      </section>

      <MarketingFooter />
    </div>
  );
}
