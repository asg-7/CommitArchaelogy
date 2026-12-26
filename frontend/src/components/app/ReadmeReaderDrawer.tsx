"use client";

import { ExternalLink, FileText, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Badge, Button, Drawer, StateNotice } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import {
  parseSafeMarkdownBlocks,
  sanitizeExternalUrl,
  tokenizeSafeMarkdown,
  type MarkdownBlock,
  type RepositoryIntroduction,
  type RepositoryReadmeResponse,
} from "@/lib/repoIntroduction";

export function SafeMarkdownInline({ text }: { text: string }) {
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
                padding: "1px 6px",
                borderRadius: "var(--radius-data)",
                background: "var(--soil-2)",
                border: "1px solid var(--border-hairline)",
                color: "var(--bone)",
              }}
            >
              {tok.value}
            </code>
          );
        }
        if (tok.kind === "bold") {
          return (
            <strong key={i} style={{ color: "var(--text-primary)", fontWeight: 600 }}>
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

function SafeMarkdownBlock({ block }: { block: MarkdownBlock }) {
  switch (block.kind) {
    case "heading": {
      if (block.level === 1) {
        return (
          <h1
            className="h2-title"
            style={{
              fontSize: "1.45rem",
              color: "var(--text-primary)",
              marginTop: "var(--space-4)",
              marginBottom: "var(--space-2)",
              paddingBottom: "var(--space-2)",
              borderBottom: "1px solid var(--border-hairline)",
            }}
          >
            <SafeMarkdownInline text={block.text} />
          </h1>
        );
      }
      if (block.level === 2) {
        return (
          <h2
            className="h3-title"
            style={{
              fontSize: "1.125rem",
              color: "var(--text-primary)",
              marginTop: "var(--space-4)",
              marginBottom: "var(--space-1)",
            }}
          >
            <SafeMarkdownInline text={block.text} />
          </h2>
        );
      }
      return (
        <h3
          style={{
            margin: "var(--space-3) 0 var(--space-1)",
            fontFamily: "var(--font-sans)",
            fontSize: "0.975rem",
            fontWeight: 600,
            color: "var(--text-primary)",
          }}
        >
          <SafeMarkdownInline text={block.text} />
        </h3>
      );
    }

    case "paragraph":
      return (
        <p
          style={{
            margin: 0,
            fontSize: "var(--text-app-body)",
            lineHeight: 1.7,
            color: "var(--text-secondary)",
          }}
        >
          <SafeMarkdownInline text={block.text} />
        </p>
      );

    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          style={{
            margin: 0,
            paddingLeft: "var(--space-6)",
            display: "grid",
            gap: "6px",
            fontSize: "var(--text-app-body)",
            lineHeight: 1.65,
            color: "var(--text-secondary)",
          }}
        >
          {block.items.map((item, idx) => (
            <li key={idx}>
              <SafeMarkdownInline text={item} />
            </li>
          ))}
        </ListTag>
      );
    }

    case "code":
      return (
        <div
          style={{
            borderRadius: "var(--radius-control)",
            border: "1px solid var(--border-hairline)",
            background: "var(--soil-0)",
            overflow: "hidden",
          }}
        >
          {block.language && (
            <div
              className="mono"
              style={{
                padding: "4px var(--space-3)",
                fontSize: "0.72rem",
                color: "var(--text-muted)",
                borderBottom: "1px solid var(--border-hairline)",
                background: "var(--soil-1)",
              }}
            >
              {block.language}
            </div>
          )}
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: "var(--space-3) var(--space-4)",
              fontSize: "var(--text-code)",
              lineHeight: 1.55,
              color: "var(--text-primary)",
              overflowX: "auto",
            }}
          >
            <code>{block.code}</code>
          </pre>
        </div>
      );

    case "table":
      return (
        <div
          style={{
            overflowX: "auto",
            borderRadius: "var(--radius-control)",
            border: "1px solid var(--border-hairline)",
          }}
        >
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "var(--text-small)",
              textAlign: "left",
            }}
          >
            <thead>
              <tr style={{ background: "var(--soil-1)" }}>
                {block.headers.map((header, idx) => (
                  <th
                    key={idx}
                    style={{
                      padding: "var(--space-2) var(--space-3)",
                      borderBottom: "1px solid var(--border-strong)",
                      color: "var(--text-primary)",
                      fontWeight: 600,
                    }}
                  >
                    <SafeMarkdownInline text={header} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  style={{
                    borderBottom:
                      rIdx < block.rows.length - 1
                        ? "1px solid var(--border-hairline)"
                        : "none",
                  }}
                >
                  {block.headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      style={{
                        padding: "var(--space-2) var(--space-3)",
                        color: "var(--text-secondary)",
                        verticalAlign: "top",
                      }}
                    >
                      <SafeMarkdownInline text={row[cIdx] ?? ""} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "blockquote":
      return (
        <blockquote
          style={{
            margin: 0,
            padding: "var(--space-2) var(--space-4)",
            borderLeft: "2px solid var(--verdigris-border)",
            background: "var(--soil-1)",
            color: "var(--text-secondary)",
            fontSize: "var(--text-app-body)",
            lineHeight: 1.6,
          }}
        >
          <SafeMarkdownInline text={block.text} />
        </blockquote>
      );

    case "hr":
      return (
        <hr
          style={{
            border: "none",
            borderTop: "1px solid var(--border-hairline)",
            margin: "var(--space-2) 0",
          }}
        />
      );
  }
}

export interface ReadmeReaderDrawerProps {
  open: boolean;
  onClose: () => void;
  owner: string;
  repo: string;
  sha: string;
  intro: RepositoryIntroduction | null;
}

export function ReadmeReaderDrawer({
  open,
  onClose,
  owner,
  repo,
  sha,
  intro,
}: ReadmeReaderDrawerProps) {
  const cacheKey = `${owner}/${repo}@${sha}`;
  const [cache, setCache] = useState<Record<string, RepositoryReadmeResponse>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const cachedData = cache[cacheKey] ?? null;

  const handleRetry = useCallback(() => {
    setError(null);
    setRetryToken((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!open || cachedData) return;

    let active = true;
    const byNamePath = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    setLoading(true);
    setError(null);

    apiFetch<RepositoryReadmeResponse>(
      `/api/repositories/by-name/${byNamePath}/readme?sha=${encodeURIComponent(sha)}`
    )
      .then((res) => {
        if (!active) return;
        setCache((prev) => ({ ...prev, [cacheKey]: res }));
      })
      .catch((err: unknown) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : "Failed to load repository README.";
        setError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, cachedData, cacheKey, owner, repo, sha, retryToken]);

  const hasReadme = Boolean(cachedData?.content && cachedData.readme_path);
  const safeSourceUrl = cachedData?.source_url
    ? sanitizeExternalUrl(cachedData.source_url)
    : null;
  const blocks = hasReadme && cachedData?.content
    ? parseSafeMarkdownBlocks(cachedData.content)
    : [];

  const title = cachedData?.readme_path
    ? `${owner}/${repo} · ${cachedData.readme_path}`
    : intro?.readme_path
    ? `${owner}/${repo} · ${intro.readme_path}`
    : `${owner}/${repo} · Repository overview`;

  const subtitle = `Snapshot ${sha.slice(0, 7)}`;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      width="min(680px, 100vw)"
      ariaLabel={`Repository documentation for ${owner}/${repo}`}
    >
      {loading && !cachedData ? (
        <StateNotice
          variant="loading"
          title="Loading repository README…"
          description="Fetching snapshot-pinned documentation."
        />
      ) : error && !cachedData ? (
        <StateNotice
          variant="error"
          title="Could not load repository README"
          description={error}
          action={
            <Button size="sm" variant="secondary" onClick={handleRetry}>
              Try again
            </Button>
          }
        />
      ) : hasReadme && cachedData ? (
        <div style={{ display: "grid", gap: "var(--space-4)" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "var(--space-3)",
              paddingBottom: "var(--space-3)",
              borderBottom: "1px solid var(--border-hairline)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
              <Badge tone="success">
                <FileText size={12} aria-hidden="true" />
                From repository README
              </Badge>
              {cachedData.truncated && (
                <Badge tone="history">Truncated preview</Badge>
              )}
            </div>

            {safeSourceUrl && (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ca-btn ca-btn-ghost"
                style={{
                  minHeight: "32px",
                  padding: "4px 10px",
                  fontSize: "0.8125rem",
                  color: "var(--verdigris)",
                }}
              >
                View on GitHub
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
          </div>

          <div style={{ display: "grid", gap: "var(--space-3)" }}>
            {blocks.map((block, idx) => (
              <SafeMarkdownBlock key={idx} block={block} />
            ))}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "var(--space-6)" }}>
          <StateNotice
            variant="empty"
            title="No README found in this snapshot"
            description={
              intro?.notice ??
              "This repository does not include a README file at this commit."
            }
          />

          {intro && (
            <div
              style={{
                display: "grid",
                gap: "var(--space-4)",
                paddingTop: "var(--space-2)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
                <Badge
                  tone={
                    intro.source_type === "ai_generated_summary"
                      ? "history"
                      : "neutral"
                  }
                >
                  <Sparkles size={12} aria-hidden="true" />
                  {intro.source_type === "ai_generated_summary"
                    ? "Generated project summary"
                    : intro.source_label}
                </Badge>
              </div>

              {intro.short_description && (
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--text-app-body)",
                    lineHeight: 1.7,
                    color: "var(--text-primary)",
                  }}
                >
                  <SafeMarkdownInline text={intro.short_description} />
                </p>
              )}

              {intro.purpose && intro.purpose !== intro.short_description && (
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--text-app-body)",
                    lineHeight: 1.7,
                    color: "var(--text-secondary)",
                  }}
                >
                  <SafeMarkdownInline text={intro.purpose} />
                </p>
              )}

              {intro.main_functionality.length > 0 && (
                <div style={{ display: "grid", gap: "var(--space-2)" }}>
                  <h3
                    style={{
                      margin: 0,
                      fontSize: "0.9375rem",
                      fontWeight: 600,
                      color: "var(--text-primary)",
                    }}
                  >
                    Detected structure & capabilities
                  </h3>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: "var(--space-6)",
                      display: "grid",
                      gap: "6px",
                      color: "var(--text-secondary)",
                      fontSize: "var(--text-app-body)",
                      lineHeight: 1.6,
                    }}
                  >
                    {intro.main_functionality.map((item, idx) => (
                      <li key={idx}>
                        <SafeMarkdownInline text={item} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
