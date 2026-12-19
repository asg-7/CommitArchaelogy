"use client";

import Link from "next/link";
import { useState } from "react";

import { CitationText, type EvidenceRecord } from "@/components/app/CitationText";
import { GraphView } from "@/components/app/GraphView";
import { StrataTimeline } from "@/components/app/StrataTimeline";
import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { DescentLink } from "@/components/motion/DescentLink";
import { ParallaxStrata } from "@/components/motion/ParallaxStrata";
import { StaggerReveal } from "@/components/motion/StaggerReveal";
import { EvidenceChip } from "@/components/ui/EvidenceChip";
import { RepoInput } from "@/components/ui/RepoInput";
import marketingDemo from "@/data/marketing_demo.json";
import type { CommitItem, EdgeItem, GraphNodeItem } from "@/lib/api";

export function MarketingLanding() {
  const [m2Tab, setM2Tab] = useState<"explorer" | "timeline" | "impact">("explorer");
  const [m3SelectedSha, setM3SelectedSha] = useState<string | null>(null);
  const [m4Depth, setM4Depth] = useState<1 | 2>(1);

  const hx = marketingDemo.httpx;
  const summaries = marketingDemo.summaries;

  const activeGraph = m4Depth === 2 ? hx.graph_d2 : hx.graph_d1;
  const selectedM3Commit = (hx.commits_sample as CommitItem[]).find(
    (c) => c.sha === m3SelectedSha
  );

  const scrollToTry = () => {
    const el = document.getElementById("try-repo");
    el?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div style={{ minHeight: "100vh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <MarketingNav onIndexClick={scrollToTry} />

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
          bands={hx.strata_bands}
          caption={`Commit density strata · encode/httpx @ ${hx.commit_sha.slice(0, 8)}`}
        />
        <div className="ca-container" style={{ position: "relative", zIndex: 1 }}>
          <h1 className="display-xl" style={{ maxWidth: "14ch" }}>
            How did this code get here?
          </h1>
          <p
            style={{
              maxWidth: "56ch",
              color: "var(--dust)",
              fontSize: "1.125rem",
              marginBlock: "22px 28px",
            }}
          >
            Paste a public GitHub repository. Get its structure, its history, and answers that point
            to the exact file and commit.
          </p>
          <RepoInput magnetic={true} cursorLabel="Paste a repo" />
        </div>
      </section>

      {/* M2: Three questions — One sticky pane swapping Explorer / Timeline / Impact of encode/httpx */}
      <section
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: "48px",
            alignItems: "start",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h2 className="h2-title" style={{ marginBottom: "28px" }}>
              Three questions before you change a line
            </h2>
            <StaggerReveal stepMs={50}>
              {(
                [
                  [
                    "explorer",
                    "What is this system?",
                    "Inspect the real file tree, parsed symbols, and static module boundaries without executing a line of repository code.",
                  ],
                  [
                    "timeline",
                    "How did it become this way?",
                    "Trace commits by directory over time to see when modules appeared, shifted, or churned.",
                  ],
                  [
                    "impact",
                    "What might be affected if I change it?",
                    "Follow direct and transitive static dependants, test candidates, and the unresolved edges static analysis cannot see.",
                  ],
                ] as const
              ).map(([key, title, desc]) => {
                const active = m2Tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setM2Tab(key)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "20px 0 20px 16px",
                      background: "transparent",
                      border: 0,
                      borderTop: "1px solid var(--line)",
                      borderLeft: active ? "2px solid var(--verdigris)" : "2px solid transparent",
                      cursor: "pointer",
                    }}
                  >
                    <div
                      className="h3-title"
                      style={{ color: active ? "var(--bone)" : "var(--dust)", marginBottom: "6px" }}
                    >
                      {title}
                    </div>
                    <div style={{ color: "var(--silt)", fontSize: "0.9375rem" }}>{desc}</div>
                  </button>
                );
              })}
            </StaggerReveal>
          </div>

          <div
            style={{
              position: "sticky",
              top: "24px",
              border: "1px solid var(--line-strong)",
              background: "var(--soil-1)",
              borderRadius: "var(--radius-data)",
              padding: "24px",
              minWidth: 0,
              overflowX: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                paddingBottom: "12px",
                borderBottom: "1px solid var(--line)",
                marginBottom: "16px",
              }}
            >
              <span style={{ fontFamily: "var(--font-display)", fontWeight: 700 }}>
                encode/httpx
              </span>
              <span className="mono" style={{ fontSize: "0.8125rem", color: "var(--ochre)" }}>
                @{hx.commit_sha.slice(0, 8)} · {m2Tab}
              </span>
            </div>

            {m2Tab === "explorer" ? (
              <div style={{ display: "grid", gap: "8px" }}>
                {hx.sample_symbols.slice(0, 6).map((s) => (
                  <div
                    key={s.id}
                    className="mono"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.8125rem",
                      padding: "6px 0",
                      borderBottom: "1px solid var(--line)",
                    }}
                  >
                    <span style={{ color: "var(--verdigris)" }}>{s.qualified_name}</span>
                    <span style={{ color: "var(--silt)" }}>
                      {s.path}:{s.line_start}
                    </span>
                  </div>
                ))}
              </div>
            ) : m2Tab === "timeline" ? (
              <div style={{ display: "grid", gap: "8px" }}>
                {(hx.commits_sample as CommitItem[]).slice(0, 6).map((c) => (
                  <div
                    key={c.sha}
                    style={{
                      padding: "6px 0",
                      borderBottom: "1px solid var(--line)",
                      fontSize: "0.8125rem",
                    }}
                  >
                    <span className="mono" style={{ color: "var(--ochre)", marginRight: "8px" }}>
                      {c.sha.slice(0, 8)}
                    </span>
                    <span style={{ color: "var(--bone)" }}>{c.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: "grid", gap: "8px" }}>
                <div className="mono" style={{ fontSize: "0.75rem", color: "var(--dust)" }}>
                  Target: {hx.impact_sample.target}
                </div>
                {hx.impact_sample.direct_dependants.slice(0, 5).map((d, idx) => (
                  <EvidenceChip
                    key={`${d.node_id}-${idx}`}
                    path={d.path}
                    lineStart={d.line_start}
                    evidenceType={d.edge_type}
                    edgeClass="direct_static"
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* M3: Strata timeline — Full-bleed live SC-05 component on encode/httpx */}
      <section
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div className="ca-container" style={{ marginBottom: "24px" }}>
          <h2 className="h2-title" style={{ marginBottom: "10px" }}>
            History read in strata
          </h2>
          <p style={{ color: "var(--dust)", maxWidth: "60ch", margin: 0 }}>
            Real commit ticks across <span className="mono">encode/httpx</span> directories. Click
            any tick to inspect the commit record.
          </p>
        </div>

        <div style={{ paddingInline: "clamp(12px, 2vw, 32px)" }}>
          <StrataTimeline
            commits={hx.commits_sample as CommitItem[]}
            selectedSha={m3SelectedSha}
            onSelectCommit={(sha) => setM3SelectedSha(sha)}
          />
          {selectedM3Commit ? (
            <div
              className="ca-container"
              style={{
                marginTop: "14px",
                padding: "14px 18px",
                border: "1px solid var(--line-strong)",
                background: "var(--soil-1)",
                display: "flex",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              <div>
                <span className="mono" style={{ color: "var(--ochre)", marginRight: "10px" }}>
                  {selectedM3Commit.sha.slice(0, 12)}
                </span>
                <span>{selectedM3Commit.message}</span>
              </div>
              <DescentLink
                href={`/r/encode/httpx/history?commit=${encodeURIComponent(selectedM3Commit.sha)}`}
                style={{ color: "var(--verdigris)" }}
              >
                Open in History →
              </DescentLink>
            </div>
          ) : null}
        </div>
      </section>

      {/* M4: Focused graph — Live SC-04 component with depth 1 / 2 toggle */}
      <section
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: "16px",
            marginBottom: "24px",
          }}
        >
          <div>
            <h2 className="h2-title" style={{ marginBottom: "8px" }}>
              Focused neighbourhoods, never hairballs
            </h2>
            <p style={{ color: "var(--dust)", maxWidth: "60ch", margin: 0 }}>
              Every edge separates direct static evidence from heuristics and unresolved dynamic
              code.
            </p>
          </div>

          <div style={{ display: "inline-flex", gap: "8px" }}>
            <button
              type="button"
              onClick={() => setM4Depth(1)}
              className={`ca-btn ${m4Depth === 1 ? "ca-btn-primary" : "ca-btn-secondary"}`}
              style={{ minHeight: "38px" }}
            >
              Depth 1
            </button>
            <button
              type="button"
              onClick={() => setM4Depth(2)}
              className={`ca-btn ${m4Depth === 2 ? "ca-btn-primary" : "ca-btn-secondary"}`}
              style={{ minHeight: "38px" }}
            >
              Depth 2
            </button>
          </div>
        </div>

        <GraphView
          owner="encode"
          repo="httpx"
          centerNodeId={activeGraph.center_node_id}
          depth={activeGraph.depth}
          truncatedCount={activeGraph.truncated_count}
          nodes={activeGraph.nodes as GraphNodeItem[]}
          edges={activeGraph.edges as EdgeItem[]}
          compact={true}
        />
      </section>

      {/* M5: Ask, with proof — Inverted Paper section (ONLY cream surface on dark page) */}
      <section
        data-theme="paper"
        style={{
          background: "var(--paper-0)",
          color: "var(--ink)",
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--paper-line)",
        }}
      >
        <div className="ca-container" style={{ display: "grid", gap: "36px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", alignItems: "baseline" }}>
            <h2 className="h2-title">Ask, with proof</h2>
            <span className="mono" style={{ fontSize: "0.8125rem", color: "var(--ink-2)" }}>
              Recorded run · encode/httpx @ {hx.commit_sha.slice(0, 8)}
            </span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "24px",
              borderTop: "1px solid var(--paper-line)",
              paddingTop: "24px",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "0.8125rem", color: "var(--ink-2)", marginBottom: "6px" }}>
                Question
              </div>
              <p className="h3-title" style={{ margin: 0 }}>
                Where is Client defined and how does _config relate to it?
              </p>
            </div>

            <div>
              <div style={{ fontSize: "0.8125rem", color: "var(--ink-2)", marginBottom: "6px" }}>
                Verified answer
              </div>
              <p style={{ margin: 0, fontSize: "1rem" }}>
                <CitationText
                  text={hx.recorded_qa.answered.direct_answer}
                  evidence={hx.recorded_qa.answered.evidence as EvidenceRecord[]}
                  owner="encode"
                  repo="httpx"
                />
              </p>
            </div>

            <div style={{ display: "grid", gap: "8px", alignContent: "start", minWidth: 0 }}>
              <div style={{ fontSize: "0.8125rem", color: "var(--ink-2)" }}>Evidence</div>
              {(hx.recorded_qa.answered.evidence as EvidenceRecord[]).slice(0, 3).map((ev) => (
                <EvidenceChip
                  key={`${ev.citation_index}-${ev.record_id}`}
                  path={ev.path || ev.record_id}
                  lineStart={ev.line_start}
                  lineEnd={ev.line_end}
                  evidenceType={ev.record_type}
                  edgeClass={ev.edge_class || "direct_static"}
                />
              ))}
            </div>
          </div>

          <div
            style={{
              borderTop: "1px solid var(--paper-line)",
              paddingTop: "24px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "24px",
            }}
          >
            <div>
              <div style={{ fontSize: "0.8125rem", color: "var(--ink-2)", marginBottom: "6px" }}>
                Unanswerable question
              </div>
              <p className="h3-title" style={{ margin: 0 }}>
                Where is GraphQL schema federation implemented?
              </p>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "0.8125rem", color: "var(--madder-ink)", marginBottom: "6px", fontWeight: 600 }}>
                Insufficient evidence (recorded output)
              </div>
              <p style={{ margin: 0, color: "var(--ink-2)", overflowWrap: "anywhere" }}>
                {hx.recorded_qa.insufficient.direct_answer}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* M6: Impact */}
      <section
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
          display: "grid",
          gap: "24px",
        }}
      >
        <div>
          <h2 className="h2-title" style={{ marginBottom: "8px" }}>
            Blast radius without fake percentages
          </h2>
          <p style={{ color: "var(--dust)", maxWidth: "60ch", margin: 0 }}>
            Inspect static dependants, heuristic test candidates, recent commits, and what static
            parsing cannot observe for <span className="mono">{hx.impact_sample.target}</span>.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "24px",
          }}
        >
          <div style={{ borderTop: "1px solid var(--line-strong)", paddingTop: "14px", minWidth: 0 }}>
            <h3 className="h3-title" style={{ marginBottom: "10px" }}>
              Direct dependants ({hx.impact_sample.direct_dependants.length})
            </h3>
            <div style={{ display: "grid", gap: "8px", minWidth: 0 }}>
              {hx.impact_sample.direct_dependants.slice(0, 4).map((d, i) => (
                <EvidenceChip
                  key={`${d.node_id}-${i}`}
                  path={d.path}
                  lineStart={d.line_start}
                  evidenceType={d.edge_type}
                  edgeClass="direct_static"
                />
              ))}
            </div>
          </div>

          <div style={{ borderTop: "1px solid var(--line-strong)", paddingTop: "14px", minWidth: 0 }}>
            <h3 className="h3-title" style={{ marginBottom: "10px" }}>
              Test candidates ({hx.impact_sample.test_candidates.length})
            </h3>
            <div style={{ display: "grid", gap: "8px", minWidth: 0 }}>
              {hx.impact_sample.test_candidates.slice(0, 4).map((t) => (
                <EvidenceChip
                  key={t.test_path}
                  path={t.test_path}
                  lineStart={t.source_line_start}
                  evidenceType={`${t.evidence_type} · conf ${t.confidence.toFixed(2)}`}
                  edgeClass="heuristic"
                />
              ))}
            </div>
          </div>

          <div style={{ borderTop: "1px solid var(--madder)", paddingTop: "14px", minWidth: 0 }}>
            <h3 className="h3-title" style={{ color: "var(--madder)", marginBottom: "10px" }}>
              What this cannot see
            </h3>
            <p style={{ color: "var(--dust)", margin: 0, fontSize: "0.9375rem" }}>
              Dynamic <span className="mono">importlib</span>, <span className="mono">getattr</span>,
              runtime dependency injection, and unimported integration tests are never guessed.
              {hx.impact_sample.unresolved_edges.length > 0
                ? ` ${hx.impact_sample.unresolved_edges.length} unresolved edge(s) were flagged in this target.`
                : " Any dynamic call sites are listed explicitly as unresolved."}
            </p>
          </div>
        </div>
      </section>

      {/* M7: How it knows */}
      <section
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
          display: "grid",
          gap: "28px",
        }}
      >
        <h2 className="h2-title">How it knows</h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "32px",
          }}
        >
          <div style={{ borderTop: "1px solid var(--verdigris)", paddingTop: "14px" }}>
            <h3 className="h3-title" style={{ marginBottom: "8px" }}>
              Always runs
            </h3>
            <p style={{ color: "var(--dust)", margin: 0 }}>
              Hardened Git fetch, Tree-sitter parsing, dependency graph construction, commit history,
              full-text search, and impact traversal work with zero LLM keys configured.
            </p>
          </div>
          <div style={{ borderTop: "1px solid var(--line-strong)", paddingTop: "14px" }}>
            <h3 className="h3-title" style={{ marginBottom: "8px" }}>
              Optional
            </h3>
            <p style={{ color: "var(--dust)", margin: 0 }}>
              Written Q&amp;A synthesis only explains retrieved records and strips any citation not
              backed by an indexed record ID.
            </p>
          </div>
        </div>

        <div
          style={{
            borderTop: "1px solid var(--line)",
            paddingTop: "16px",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <span className="mono" style={{ fontSize: "0.8125rem", color: "var(--dust)" }}>
            Measured timings for encode/httpx: fetch {hx.stage_timings.fetching_ms} ms · parse{" "}
            {hx.stage_timings.parsing_ms} ms · graph {hx.stage_timings.graphing_ms} ms
          </span>
          <strong style={{ color: "var(--bone)", fontSize: "0.9375rem" }}>
            Repository code is never run.
          </strong>
        </div>
      </section>

      {/* M8: Limits */}
      <section
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          borderBottom: "1px solid var(--line)",
          display: "grid",
          gap: "18px",
        }}
      >
        <h2 className="h2-title">What it won’t do</h2>
        <ul style={{ margin: 0, paddingLeft: "20px", color: "var(--dust)", display: "grid", gap: "8px", maxWidth: "66ch" }}>
          <li>Languages supported: Python, TypeScript, TSX, and JavaScript.</li>
          <li>Caps per snapshot: 2,500 parsed files, 50 MB fetched payload, 1 MB per file, 5,000 commits.</li>
          <li>Dynamic code (<span className="mono">importlib</span>, <span className="mono">eval</span>, <span className="mono">getattr</span>) is marked unresolved rather than guessed.</li>
          <li>Public GitHub repositories only; private repositories are excluded until security review.</li>
        </ul>
        <div>
          <Link href="/limits" style={{ color: "var(--verdigris)" }}>
            Read the full limits page →
          </Link>
        </div>
      </section>

      {/* M9: Try a repo — Input #3 + plain table of indexed D-07 demo repos */}
      <section
        id="try-repo"
        data-cursor-region="true"
        className="ca-container"
        style={{
          paddingBlock: "var(--section-pad-y)",
          display: "grid",
          gap: "36px",
        }}
      >
        <div>
          <h2 className="h2-title" style={{ marginBottom: "18px" }}>
            Inspect a repository now
          </h2>
          <RepoInput magnetic={true} cursorLabel="Paste a repo" />
        </div>

        <div>
          <h3 className="h3-title" style={{ marginBottom: "12px" }}>
            Pre-indexed public repositories
          </h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--line-strong)", color: "var(--silt)", textAlign: "left" }}>
                  <th style={{ padding: "10px 12px 10px 0" }}>Repository</th>
                  <th style={{ padding: "10px 12px" }}>Primary language</th>
                  <th style={{ padding: "10px 12px" }}>Commits indexed</th>
                  <th style={{ padding: "10px 12px" }}>Indexed SHA</th>
                  <th style={{ padding: "10px 0 10px 12px" }}>Time indexed</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr key={s.canonical_name} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "14px 12px 14px 0" }}>
                      <DescentLink
                        href={`/r/${encodeURIComponent(s.owner)}/${encodeURIComponent(s.name)}`}
                        cursorLabel="Open analysis"
                        className="mono"
                        style={{ color: "var(--bone)", textDecoration: "none", fontWeight: 500 }}
                      >
                        {s.owner}/{s.name}
                      </DescentLink>
                    </td>
                    <td className="mono" style={{ padding: "14px 12px", color: "var(--verdigris)" }}>
                      {s.language}
                    </td>
                    <td className="mono" style={{ padding: "14px 12px", color: "var(--ochre)" }}>
                      {s.commits_count}
                    </td>
                    <td className="mono" style={{ padding: "14px 12px", color: "var(--dust)" }}>
                      {s.commit_sha.slice(0, 12)}
                    </td>
                    <td className="mono" style={{ padding: "14px 0 14px 12px", color: "var(--silt)" }}>
                      {s.completed_at ? s.completed_at.slice(0, 10) : "2026-12-19"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
