"use client";

import { BookOpen, FileCode2, Info, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import {
  ReadmeReaderDrawer,
  SafeMarkdownInline,
} from "@/components/app/ReadmeReaderDrawer";
import { Badge, Button, StateNotice } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import {
  buildEditorialSummary,
  type RepositoryIntroduction as RepositoryIntroductionData,
} from "@/lib/repoIntroduction";

function getSourceBadge(sourceType: RepositoryIntroductionData["source_type"]) {
  if (sourceType === "readme") {
    return {
      tone: "success" as const,
      label: "From repository README",
      icon: <BookOpen size={12} aria-hidden="true" />,
    };
  }
  if (sourceType === "ai_generated_summary") {
    return {
      tone: "history" as const,
      label: "Generated project summary",
      icon: <Sparkles size={12} aria-hidden="true" />,
    };
  }
  return {
    tone: "neutral" as const,
    label: "Insufficient evidence",
    icon: <Info size={12} aria-hidden="true" />,
  };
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
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  const hasReadme = Boolean(
    intro && (intro.source_type === "readme" || intro.readme_path)
  );
  const badge = intro ? getSourceBadge(intro.source_type) : null;
  const summary = intro ? buildEditorialSummary(intro) : "";

  return (
    <section
      aria-label="Repository introduction"
      style={{
        borderTop: "1px solid var(--border-hairline)",
        background: "var(--bg-canvas)",
        paddingBlock: "var(--space-12) var(--space-18)",
      }}
    >
      <div className="ca-container" style={{ maxWidth: "820px" }}>
        {loading ? (
          <StateNotice
            variant="loading"
            title="Loading repository introduction…"
            description="Summarizing repository purpose and key entry points."
          />
        ) : intro ? (
          <div style={{ display: "grid", gap: "var(--space-6)" }}>
            <header
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: "var(--space-4)",
                paddingBottom: "var(--space-4)",
                borderBottom: "1px solid var(--border-hairline)",
              }}
            >
              <div style={{ display: "grid", gap: "var(--space-2)", minWidth: 0 }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: "var(--space-2)",
                  }}
                >
                  <span
                    className="mono"
                    style={{
                      fontSize: "0.8125rem",
                      color: "var(--text-secondary)",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {intro.repository_name}
                  </span>
                  {badge && (
                    <Badge tone={badge.tone}>
                      {badge.icon}
                      {badge.label}
                    </Badge>
                  )}
                </div>
                <h2
                  className="h2-title"
                  style={{
                    fontSize: "clamp(1.375rem, 2.2vw, 1.75rem)",
                    color: "var(--text-primary)",
                  }}
                >
                  How this repository works
                </h2>
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDrawerOpen(true)}
              >
                {hasReadme ? (
                  <>
                    <BookOpen size={14} aria-hidden="true" />
                    Read README
                  </>
                ) : (
                  <>
                    <Sparkles size={14} aria-hidden="true" />
                    View generated overview
                  </>
                )}
              </Button>
            </header>

            <p
              style={{
                margin: 0,
                fontSize: "var(--text-body)",
                lineHeight: 1.72,
                color: "var(--text-secondary)",
                maxWidth: "68ch",
              }}
            >
              <SafeMarkdownInline text={summary} />
            </p>

            {intro.notice && (
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--text-small)",
                  lineHeight: 1.55,
                  color: "var(--text-muted)",
                  maxWidth: "68ch",
                }}
              >
                {intro.notice}
              </p>
            )}

            {intro.entry_points.length > 0 && (
              <div
                style={{
                  display: "grid",
                  gap: "var(--space-3)",
                  paddingTop: "var(--space-2)",
                }}
              >
                <div
                  style={{
                    fontSize: "var(--text-small)",
                    fontWeight: 500,
                    color: "var(--text-muted)",
                  }}
                >
                  Key entry points
                </div>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "var(--space-2)",
                  }}
                >
                  {intro.entry_points.map((ep) => (
                    <div
                      key={ep.path}
                      title={ep.role}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "var(--space-2)",
                        padding: "6px 12px",
                        borderRadius: "var(--radius-control)",
                        border: "1px solid var(--border-hairline)",
                        background: "var(--bg-panel)",
                        fontSize: "0.8125rem",
                        color: "var(--text-secondary)",
                        maxWidth: "100%",
                      }}
                    >
                      <FileCode2
                        size={14}
                        aria-hidden="true"
                        style={{ color: "var(--verdigris)", flexShrink: 0 }}
                      />
                      <span
                        className="mono"
                        style={{
                          color: "var(--text-primary)",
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
            )}
          </div>
        ) : null}
      </div>

      <ReadmeReaderDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        owner={owner}
        repo={repo}
        sha={sha}
        intro={intro}
      />
    </section>
  );
}
