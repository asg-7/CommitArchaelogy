import Link from "next/link";

import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { ProvenanceLegend } from "@/components/ui/ProvenanceLegend";

export default function HowItWorksPage() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <MarketingNav />

      <main className="ca-container" style={{ paddingBlock: "64px 96px", display: "grid", gap: "56px" }}>
        <header style={{ maxWidth: "68ch" }}>
          <h1 className="display-l" style={{ marginBottom: "18px" }}>
            How Commit Archaeology reads a repository
          </h1>
          <p style={{ fontSize: "1.125rem", color: "var(--dust)", margin: 0 }}>
            Every finding starts with deterministic Git inspection and Tree-sitter AST parsing.
            Repository code is never executed. The optional language model only explains records
            already retrieved from PostgreSQL.
          </p>
        </header>

        <section style={{ borderTop: "1px solid var(--line)", paddingTop: "32px" }}>
          <h2 className="h2-title" style={{ marginBottom: "18px" }}>
            Pipeline stages
          </h2>
          <div style={{ display: "grid", gap: "0" }}>
            {[
              [
                "Validate and canonicalise",
                "Accepts public https://github.com/owner/repo URLs. Rejects IP literals, private network ranges, custom ports, and off-host redirects.",
              ],
              [
                "Hardened partial clone",
                "Clones with --filter=blob:none --no-checkout --single-branch --no-recurse-submodules, hooks disabled, symlinks disabled, and reads blobs strictly by Git object ID.",
              ],
              [
                "Tree-sitter AST extraction",
                "Parses Python, TypeScript, TSX, and JavaScript files. Syntax errors mark only that file partial instead of crashing the snapshot.",
              ],
              [
                "Provenance graph construction",
                "Records every edge with evidence_type, file:line span, parser_version, and class: direct static, heuristic, or unresolved.",
              ],
              [
                "Git history & rename lineage",
                "Captures commit SHAs, parent links, timestamps, authors, diff stats, and file renames directly from git log.",
              ],
              [
                "Bounded Q&A & citation validator",
                "Retrieves exact symbols, graph neighbours, full-text matches, and commits within a 10,000-token cap; strips any unresolvable citation before display.",
              ],
            ].map(([title, body]) => (
              <div
                key={title}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(200px, 280px) 1fr",
                  gap: "16px",
                  paddingBlock: "18px",
                  borderTop: "1px solid var(--line)",
                }}
              >
                <strong style={{ color: "var(--bone)" }}>{title}</strong>
                <span style={{ color: "var(--dust)" }}>{body}</span>
              </div>
            ))}
          </div>
        </section>

        <section style={{ borderTop: "1px solid var(--line)", paddingTop: "32px", display: "grid", gap: "16px" }}>
          <h2 className="h2-title">Three edge classes</h2>
          <p style={{ color: "var(--dust)", maxWidth: "65ch", margin: 0 }}>
            Every relationship on screen separates direct static structure from heuristics and
            runtime patterns that static analysis cannot see.
          </p>
          <ProvenanceLegend />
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
