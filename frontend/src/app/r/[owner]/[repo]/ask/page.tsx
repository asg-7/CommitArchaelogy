"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useState } from "react";

import { CitationText, type EvidenceRecord } from "@/components/app/CitationText";
import { RepoShell } from "@/components/app/RepoShell";
import { EvidenceChip } from "@/components/ui/EvidenceChip";
import { apiFetch, type RepositoryDetailResponse } from "@/lib/api";

interface QuestionPayload {
  message_id: string;
  session_id: string;
  commit_sha: string;
  status: "answered" | "insufficient_evidence" | "evidence_only" | "unsupported";
  direct_answer: string;
  evidence: EvidenceRecord[];
  relevant_files_and_symbols: EvidenceRecord[];
  relevant_commits: EvidenceRecord[];
  limitations: string;
  suggested_next_inspection: string[];
  citation_validation: { total_citations: number; valid_citations: number; stripped_invalid: number };
}

interface StoredQuestionItem {
  id: string;
  question: string;
  status: string;
  answer_json: QuestionPayload;
  created_at: string;
}

function AskPageInner({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedQid = searchParams.get("q_id");

  const [repoDetail, setRepoDetail] = useState<RepositoryDetailResponse | null>(null);
  const [question, setQuestion] = useState(() => searchParams.get("q") || "");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentAnswer, setCurrentAnswer] = useState<{ q: string; payload: QuestionPayload } | null>(
    null
  );
  const [history, setHistory] = useState<StoredQuestionItem[]>([]);
  const [drawerEvidence, setDrawerEvidence] = useState<EvidenceRecord | null>(null);

  const slug = `by-name/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const basePath = `/r/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  useEffect(() => {
    apiFetch<RepositoryDetailResponse>(`/api/repositories/by-name/${byNamePath}`)
      .then(setRepoDetail)
      .catch(() => {});

    apiFetch<{ items: StoredQuestionItem[] }>(`/api/repositories/${slug}/questions`)
      .then((res) => {
        setHistory(res.items);
        if (selectedQid) {
          const found = res.items.find((x) => x.id === selectedQid);
          if (found) setCurrentAnswer({ q: found.question, payload: found.answer_json });
        } else if (res.items.length > 0) {
          setCurrentAnswer((prev) =>
            prev ? prev : { q: res.items[0].question, payload: res.items[0].answer_json }
          );
        }
      })
      .catch(() => {});
  }, [slug, byNamePath, selectedQid]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    setError(null);
    try {
      const payload = await apiFetch<QuestionPayload>(`/api/repositories/${slug}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim() }),
      });
      setCurrentAnswer({ q: question.trim(), payload });
      const list = await apiFetch<{ items: StoredQuestionItem[] }>(
        `/api/repositories/${slug}/questions`
      );
      setHistory(list.items);
      router.push(`${basePath}/ask?q_id=${encodeURIComponent(payload.message_id)}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not process question.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <RepoShell
      owner={owner}
      repo={repo}
      commitSha={repoDetail?.snapshot.commit_sha}
      status={repoDetail?.snapshot.status}
    >
      <div className="ca-container" style={{ paddingBlock: "28px 72px", display: "grid", gap: "32px" }}>
        <section>
          <h1 className="h2-title" style={{ marginBottom: "8px" }}>
            Ask the codebase
          </h1>
          <p style={{ color: "var(--dust)", maxWidth: "65ch", margin: "0 0 18px" }}>
            Answers are retrieved deterministically from indexed files, symbols, dependency edges,
            and Git history. Every citation opens the underlying record.
          </p>

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexWrap: "wrap", gap: "10px", maxWidth: "780px" }}
            data-cursor-ignore="true"
          >
            <label htmlFor="ask-input" className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}>
              Question about {owner}/{repo}
            </label>
            <input
              id="ask-input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Where is token verification implemented, and what calls it?"
              style={{
                flex: "1 1 320px",
                minHeight: "44px",
                padding: "10px 14px",
                fontSize: "16px",
                background: "var(--soil-1)",
                border: "1px solid var(--line-strong)",
                borderRadius: "var(--radius-control)",
                color: "var(--bone)",
              }}
            />
            <button type="submit" disabled={asking} className="ca-btn ca-btn-primary">
              {asking ? "Retrieving..." : "Ask"}
            </button>
          </form>

          {error ? (
            <p role="alert" style={{ color: "var(--madder)", marginTop: "10px" }}>
              {error}
            </p>
          ) : null}
        </section>

        {currentAnswer ? (
          <article
            style={{
              border: "1px solid var(--line)",
              background: "var(--soil-1)",
              borderRadius: "var(--radius-data)",
              padding: "24px",
              display: "grid",
              gap: "22px",
            }}
          >
            <header style={{ borderBottom: "1px solid var(--line)", paddingBottom: "14px" }}>
              <div className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
                {currentAnswer.payload.status.replace("_", " ")} · snapshot @
                {currentAnswer.payload.commit_sha.slice(0, 8)} ·{" "}
                {currentAnswer.payload.citation_validation.valid_citations}/
                {currentAnswer.payload.citation_validation.total_citations} valid citations
              </div>
              <h2 className="h3-title" style={{ marginTop: "6px" }}>
                {currentAnswer.q}
              </h2>
            </header>

            <div>
              <h3 style={{ fontSize: "0.875rem", color: "var(--dust)", margin: "0 0 8px" }}>
                Direct answer
              </h3>
              <p style={{ margin: 0, fontSize: "1rem", color: "var(--bone)", maxWidth: "74ch" }}>
                <CitationText
                  text={currentAnswer.payload.direct_answer}
                  evidence={currentAnswer.payload.evidence}
                  owner={owner}
                  repo={repo}
                  onSelectEvidence={setDrawerEvidence}
                />
              </p>
            </div>

            <div>
              <h3 style={{ fontSize: "0.875rem", color: "var(--dust)", margin: "0 0 10px" }}>
                Evidence ({currentAnswer.payload.evidence.length})
              </h3>
              {currentAnswer.payload.evidence.length === 0 ? (
                <p style={{ margin: 0, color: "var(--silt)", fontSize: "0.875rem" }}>
                  No matching records were retrieved for this query.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "10px" }}>
                  {currentAnswer.payload.evidence.map((ev) => (
                    <div
                      key={`${ev.citation_index}-${ev.record_id}`}
                      style={{
                        padding: "10px 12px",
                        border: "1px solid var(--line)",
                        background: "var(--soil-0)",
                        display: "grid",
                        gap: "6px",
                      }}
                    >
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <span className="mono" style={{ fontSize: "0.75rem", color: "var(--ochre)" }}>
                          [{ev.citation_index}]
                        </span>
                        <EvidenceChip
                          path={ev.path || ev.commit_sha?.slice(0, 8) || ev.record_id}
                          lineStart={ev.line_start}
                          lineEnd={ev.line_end}
                          evidenceType={ev.record_type}
                          edgeClass={ev.edge_class || "direct_static"}
                          onClick={() => setDrawerEvidence(ev)}
                        />
                      </div>
                      {ev.snippet ? (
                        <pre
                          className="mono"
                          style={{
                            margin: 0,
                            fontSize: "0.75rem",
                            color: "var(--dust)",
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {ev.snippet.slice(0, 260)}
                        </pre>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              style={{
                borderTop: "1px solid var(--line)",
                paddingTop: "14px",
                display: "grid",
                gap: "8px",
                fontSize: "0.875rem",
              }}
            >
              <div>
                <strong style={{ color: "var(--dust)" }}>Limitations and unresolved: </strong>
                <span style={{ color: "var(--silt)" }}>{currentAnswer.payload.limitations}</span>
              </div>
              {currentAnswer.payload.suggested_next_inspection.length > 0 ? (
                <div>
                  <strong style={{ color: "var(--dust)" }}>Suggested next inspection: </strong>
                  {currentAnswer.payload.suggested_next_inspection.map((p, idx) => (
                    <span key={p}>
                      {idx > 0 ? ", " : ""}
                      <Link
                        href={`${basePath}/explore?file=${encodeURIComponent(p)}`}
                        className="mono"
                        style={{ color: "var(--verdigris)" }}
                      >
                        {p}
                      </Link>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </article>
        ) : null}

        {/* Previous questions (plain rows, URL-addressable) */}
        {history.length > 0 ? (
          <section>
            <h2 className="h3-title" style={{ marginBottom: "10px" }}>
              Previous questions
            </h2>
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {history.map((item) => (
                <li
                  key={item.id}
                  style={{
                    borderTop: "1px solid var(--line)",
                    padding: "10px 0",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "12px",
                    flexWrap: "wrap",
                  }}
                >
                  <Link
                    href={`${basePath}/ask?q_id=${encodeURIComponent(item.id)}`}
                    style={{ color: "var(--bone)", textDecoration: "none" }}
                  >
                    {item.question}
                  </Link>
                  <span className="mono" style={{ fontSize: "0.75rem", color: "var(--silt)" }}>
                    {item.status}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {/* Evidence Detail Drawer */}
      {drawerEvidence ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Evidence [${drawerEvidence.citation_index}]`}
          onClick={() => setDrawerEvidence(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(11, 10, 9, 0.72)",
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(480px, 95vw)",
              height: "100%",
              background: "var(--soil-2)",
              borderLeft: "1px solid var(--line-strong)",
              padding: "24px",
              overflowY: "auto",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="mono" style={{ color: "var(--verdigris)" }}>
                Citation [{drawerEvidence.citation_index}] · {drawerEvidence.record_type}
              </span>
              <button
                type="button"
                onClick={() => setDrawerEvidence(null)}
                className="ca-btn ca-btn-secondary"
              >
                Close
              </button>
            </div>
            <p className="mono" style={{ fontSize: "0.8125rem", color: "var(--dust)", marginTop: "14px" }}>
              {drawerEvidence.path || drawerEvidence.commit_sha}
              {drawerEvidence.line_start ? `:${drawerEvidence.line_start}` : ""}
            </p>
            <pre
              className="mono"
              style={{
                padding: "12px",
                background: "var(--soil-0)",
                border: "1px solid var(--line)",
                fontSize: "0.78rem",
                whiteSpace: "pre-wrap",
                marginTop: "12px",
              }}
            >
              {drawerEvidence.snippet || "No snippet stored."}
            </pre>
            {drawerEvidence.path ? (
              <Link
                href={`${basePath}/explore?file=${encodeURIComponent(drawerEvidence.path)}&line=${drawerEvidence.line_start || 1}`}
                className="ca-btn ca-btn-primary"
                style={{ marginTop: "16px" }}
              >
                Open in Explorer
              </Link>
            ) : null}
          </aside>
        </div>
      ) : null}
    </RepoShell>
  );
}

export default function AskPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = use(params);
  return (
    <Suspense fallback={<div className="ca-container" style={{ paddingBlock: "48px" }}>Loading Q&A...</div>}>
      <AskPageInner owner={owner} repo={repo} />
    </Suspense>
  );
}
