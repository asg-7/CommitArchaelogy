"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { DescentLink } from "@/components/motion/DescentLink";
import { VoidNebulaCanvas } from "@/components/motion/VoidNebulaCanvas";
import { RepoInput } from "@/components/ui/RepoInput";
import { DURATIONS, INSTANT_TRANSITION, MOTION_EASE, panelSlideVariants } from "@/lib/motion";

// These snapshots are included in the locally indexed demo bundle.
const DEMO_REPOS = [
  { owner: "encode", repo: "httpx", tag: "Python · HTTP client" },
  { owner: "fastapi", repo: "full-stack-fastapi-template", tag: "Python + TypeScript · Full stack" },
];

export default function MarketingLanding() {
  const [demoIndex, setDemoIndex] = useState(0);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const id = window.setInterval(() => {
      setDemoIndex((idx) => (idx + 1) % DEMO_REPOS.length);
    }, 7000);
    return () => window.clearInterval(id);
  }, []);

  const activeDemo = DEMO_REPOS[demoIndex];
  const demoHref = `/r/${encodeURIComponent(activeDemo.owner)}/${encodeURIComponent(activeDemo.repo)}`;

  return (
    <div style={{ minHeight: "100svh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <MarketingNav />

      <section
        data-cursor-region="true"
        style={{
          position: "relative",
          minHeight: "min(calc(100svh - 76px), 780px)",
          display: "flex",
          alignItems: "center",
          borderBottom: "1px solid var(--line)",
          overflow: "hidden",
          paddingBlock: "48px 64px",
        }}
      >
        <VoidNebulaCanvas />

        <motion.div
          className="ca-container"
          variants={panelSlideVariants}
          initial={reducedMotion ? false : "initial"}
          animate="animate"
          transition={reducedMotion ? INSTANT_TRANSITION : undefined}
          style={{ position: "relative", zIndex: 1 }}
        >
          <h1 className="display-l" style={{ maxWidth: "16ch" }}>
            See how any codebase <span className="text-highlight">connects.</span>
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
              alignItems: "center",
              gap: "12px",
              fontSize: "0.875rem",
              color: "var(--dust)",
              minHeight: "28px",
            }}
          >
            <span>Try an example:</span>
            <div style={{ position: "relative", overflow: "hidden", minHeight: "24px", display: "inline-flex", alignItems: "center" }}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${activeDemo.owner}/${activeDemo.repo}`}
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
                  transition={
                    reducedMotion
                      ? INSTANT_TRANSITION
                      : { duration: DURATIONS.normal, ease: MOTION_EASE }
                  }
                  style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}
                >
                  <DescentLink
                    href={demoHref}
                    cursorLabel="Open demo"
                    className="mono"
                    style={{ color: "var(--verdigris)", textDecoration: "none" }}
                  >
                    github.com/{activeDemo.owner}/{activeDemo.repo}
                  </DescentLink>
                  <span style={{ fontSize: "0.78rem", color: "var(--silt)" }}>
                    {activeDemo.tag}
                  </span>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </section>

      <MarketingFooter />
    </div>
  );
}
