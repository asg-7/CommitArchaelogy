import Link from "next/link";

import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { Panel } from "@/components/ui/primitives";
import { ProvenanceLegend } from "@/components/ui/ProvenanceLegend";

export default function HowItWorksPage() {
  return (
    <div style={{ minHeight: "100svh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <MarketingNav />

      <main className="ca-container" style={{ paddingBlock: "64px 96px", display: "grid", gap: "56px" }}>
        <header style={{ maxWidth: "64ch" }}>
          <h1 className="display-l" style={{ marginBottom: "18px" }}>
            How it works
          </h1>
          <p style={{ fontSize: "1.125rem", color: "var(--dust)", margin: 0 }}>
            Drop in a public GitHub URL. We map the code, trace the history, and answer your
            question with the exact file and commit behind it. No code execution. No guessing.
          </p>
        </header>

        <section style={{ borderTop: "1px solid var(--line)", paddingTop: "32px" }}>
          <h2 className="h2-title" style={{ marginBottom: "18px" }}>
            Pipeline stages
          </h2>
          <Panel style={{ padding: "0 var(--space-6)" }}>
            {[
              [
                "Validate and normalize",
                "Accepts public GitHub URLs. Rejects private network ranges, custom ports, and off-host redirects.",
              ],
              [
                "Read-only shallow clone",
                "Clones with hooks and symlinks disabled. Reads blobs directly by Git object ID.",
              ],
              [
                "Static AST parsing",
                "Parses Python, TypeScript, TSX, and JavaScript. Syntax errors mark only that file partial.",
              ],
              [
                "Provenance graph",
                "Records every edge with file, line span, and class: direct static, heuristic, or unresolved.",
              ],
              [
                "Commit history",
                "Captures commit SHAs, timestamps, authors, diff stats, and file renames from Git log.",
              ],
              [
                "Grounded answers",
                "Every claim points back to a real file and a real commit. Unverified citations are stripped.",
              ],
            ].map(([title, body], idx) => (
              <div
                key={title}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(200px, 280px) 1fr",
                  gap: "16px",
                  paddingBlock: "18px",
                  borderTop: idx === 0 ? "none" : "1px solid var(--line)",
                }}
              >
                <strong style={{ color: "var(--bone)" }}>{title}</strong>
                <span style={{ color: "var(--dust)" }}>{body}</span>
              </div>
            ))}
          </Panel>
        </section>

        <section style={{ borderTop: "1px solid var(--line)", paddingTop: "32px", display: "grid", gap: "16px" }}>
          <h2 className="h2-title">Three edge classes</h2>
          <p style={{ color: "var(--dust)", maxWidth: "65ch", margin: 0 }}>
            Every relationship on screen separates direct static structure from heuristics and
            runtime patterns that static analysis cannot see.
          </p>
          <Panel style={{ padding: "var(--space-4)" }}>
            <ProvenanceLegend />
          </Panel>
        </section>

        <div>
          <Link href="/limits" className="ca-btn ca-btn-secondary">
            Read full limitations
          </Link>
        </div>
      </main>

      <MarketingFooter />
    </div>
  );
}
