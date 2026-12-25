"use client";

import { BookOpen, FileCode2, Info, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/api";
import {
  tokenizeSafeMarkdown,
  type RepositoryIntroduction as RepositoryIntroductionData,
} from "@/lib/repoIntroduction";

function SafeMarkdownInline({ text }: { text: string }) {
  const tokens = tokenizeSafeMarkdown(text);
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.kind === "code") {
          return (
            <code
              key={i}
              className="mono"
              style={{
                fontSize: "0.84em",
                padding: "1px 5px",
                borderRadius: "4px",
                background: "rgba(255, 255, 255, 0.06)",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                color: "var(--bone)",
              }}
            >
              {tok.value}
            </code>
          );
        }
        if (tok.kind === "bold") {
          return (
            <strong key={i} style={{ color: "var(--bone)", fontWeight: 600 }}>
              {tok.value}
            </strong>
          );
        }
        if (tok.kind === "italic") {
          return <em key={i}>{tok.value}</em>;
        }
        if (tok.kind === "link") {
          return (
            <a
              key={i}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: "var(--verdigris)",
                textDecoration: "underline",
                textUnderlineOffset: "3px",
              }}
            >
              {tok.label}
            </a>
          );
        }
        return <span key={i}>{tok.value}</span>;
      })}
    </>
  );
}

export function RepositoryIntroduction({
  owner,
  repo,
  sha,
}: {
  owner: string;
  repo: string;
  sha: string;
}) {
  const [intro, setIntro] = useState<RepositoryIntroductionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    setLoading(true);
    setFailed(false);

    apiFetch<RepositoryIntroductionData>(
      `/api/repositories/by-name/${byNamePath}/introduction?sha=${encodeURIComponent(sha)}`
    )
      .then((res) => {
        if (!active) return;
        setIntro(res);
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [owner, repo, sha]);

  if (failed) return null;

  return (
    <section
      aria-label="Repository introduction"
      style={{
        borderTop: "1px solid var(--line)",
        background: "var(--soil-0)",
        paddingBlock: "36px 56px",
      }}
    >
      <div className="ca-container" style={{ maxWidth: "880px" }}>
        {loading ? (
          <div
            style={{
              padding: "22px 24px",
              borderRadius: "10px",
              border: "1px solid var(--line)",
              background: "var(--soil-1)",
              color: "var(--silt)",
              fontSize: "0.875rem",
            }}
          >
            Loading repository introduction…
          </div>
        ) : intro ? (
          <article
            style={{
              padding: "24px 28px",
              borderRadius: "10px",
              border: "1px solid var(--line)",
              background: "var(--soil-1)",
              display: "grid",
              gap: "18px",
            }}
          >
            {/* Header: Repository name + Source badge */}
            <header
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                paddingBottom: "14px",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                <BookOpen size={16} style={{ color: "var(--silt)", flexShrink: 0 }} />
                <h2
                  className="mono"
                  style={{
                    margin: 0,
                    fontSize: "1rem",
                    fontWeight: 600,
                    color: "var(--bone)",
                    overflowWrap: "anywhere",
                  }}
                >
                  {intro.repository_name}
                </h2>
                {intro.readme_path ? (
                  <span
                    className="mono"
                    style={{
                      fontSize: "0.75rem",
                      color: "var(--silt)",
                    }}
                  >
                    · {intro.readme_path}
                  </span>
                ) : null}
              </div>

              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.75rem",
                  padding: "3px 9px",
                  borderRadius: "999px",
                  border:
                    intro.source_type === "ai_generated_summary"
                      ? "1px solid rgba(217, 155, 67, 0.35)"
                      : intro.source_type === "readme"
                      ? "1px solid rgba(107, 191, 163, 0.3)"
                      : "1px solid var(--line)",
                  background:
                    intro.source_type === "ai_generated_summary"
                      ? "rgba(217, 155, 67, 0.08)"
                      : intro.source_type === "readme"
                      ? "rgba(107, 191, 163, 0.08)"
                      : "rgba(255, 255, 255, 0.03)",
                  color:
                    intro.source_type === "ai_generated_summary"
                      ? "var(--amber)"
                      : intro.source_type === "readme"
                      ? "var(--verdigris)"
                      : "var(--silt)",
                }}
              >
                {intro.source_type === "ai_generated_summary" ? (
                  <Sparkles size={12} />
                ) : (
                  <Info size={12} />
                )}
                {intro.source_label}
              </span>
            </header>

            {/* Notice for AI-generated fallback */}
            {intro.notice ? (
              <p
                style={{
                  margin: 0,
                  fontSize: "0.8125rem",
                  color: "var(--silt)",
                  lineHeight: 1.5,
                }}
              >
                {intro.notice}
              </p>
            ) : null}

            {/* Short description */}
            <p
              style={{
                margin: 0,
                fontSize: "0.975rem",
                lineHeight: 1.6,
                color: "var(--bone)",
              }}
            >
              <SafeMarkdownInline text={intro.short_description} />
            </p>

            {/* Purpose (only show if distinct from short_description) */}
            {intro.purpose && intro.purpose !== intro.short_description ? (
              <div style={{ display: "grid", gap: "4px" }}>
                <div
                  style={{
                    fontSize: "0.75rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--silt)",
                  }}
                >
                  What it is used for
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: "0.9rem",
                    lineHeight: 1.6,
                    color: "var(--dust)",
                  }}
                >
                  <SafeMarkdownInline text={intro.purpose} />
                </p>
              </div>
            ) : null}

            {/* Main functionality */}
            {intro.main_functionality.length > 0 ? (
              <div style={{ display: "grid", gap: "8px" }}>
                <div
                  style={{
                    fontSize: "0.75rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--silt)",
                  }}
                >
                  Main functionality
                </div>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: "18px",
                    display: "grid",
                    gap: "6px",
                    color: "var(--dust)",
                    fontSize: "0.875rem",
                    lineHeight: 1.55,
                  }}
                >
                  {intro.main_functionality.map((item, idx) => (
                    <li key={idx}>
                      <SafeMarkdownInline text={item} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Important entry points */}
            {intro.entry_points.length > 0 ? (
              <div style={{ display: "grid", gap: "8px" }}>
                <div
                  style={{
                    fontSize: "0.75rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                    color: "var(--silt)",
                  }}
                >
                  Key entry points
                </div>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  {intro.entry_points.map((ep) => (
                    <div
                      key={ep.path}
                      title={ep.role}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "5px 10px",
                        borderRadius: "6px",
                        border: "1px solid var(--line)",
                        background: "var(--soil-0)",
                        fontSize: "0.8rem",
                        color: "var(--dust)",
                        maxWidth: "100%",
                      }}
                    >
                      <FileCode2 size={13} style={{ color: "var(--verdigris)", flexShrink: 0 }} />
                      <span
                        className="mono"
                        style={{
                          color: "var(--bone)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {ep.path}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </article>
        ) : null}
      </div>
    </section>
  );
}
