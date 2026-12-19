"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { MagneticButton } from "@/components/motion/MagneticButton";

interface RepoInputProps {
  buttonLabel?: string;
  magnetic?: boolean;
  cursorLabel?: string;
  initialValue?: string;
}

function parseClientRepoUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(\.git)?\/?$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^(github\.com\/)?[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(\.git)?$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * CP-02 Repo input: 16px text, visible label, preserves input on inline error.
 */
export function RepoInput({
  buttonLabel = "Index repository",
  magnetic = true,
  cursorLabel = "Paste a repo",
  initialValue = "",
}: RepoInputProps) {
  const inputId = useId();
  const errId = useId();
  const router = useRouter();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = parseClientRepoUrl(value);
    if (!valid) {
      setError("That isn’t a GitHub repository address. Use the form github.com/owner/repo.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/repositories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: valid }),
      });
      const data = await res.json();
      if (!res.ok && res.status !== 202) {
        setError(data?.message || "Could not submit this repository.");
        setSubmitting(false);
        return;
      }
      const canon: string = data.canonical_name || "";
      const parts = canon.replace(/^github\.com\//, "").split("/");
      if (parts.length === 2) {
        const target = `/r/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
        const doc = document as Document & {
          startViewTransition?: (cb: () => void) => void;
        };
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduced && typeof doc.startViewTransition === "function") {
          doc.startViewTransition(() => router.push(target));
        } else {
          router.push(target);
        }
      }
    } catch {
      setError("Unable to reach the indexing API. Check that the backend server is running.");
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate style={{ maxWidth: "660px", width: "100%" }}>
      <label
        htmlFor={inputId}
        style={{
          display: "block",
          fontSize: "0.875rem",
          color: "var(--dust)",
          marginBottom: "8px",
          fontWeight: 500,
        }}
      >
        Repository URL
      </label>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "10px",
          alignItems: "stretch",
        }}
      >
        <input
          id={inputId}
          name="repository_url"
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          placeholder="github.com/owner/repo"
          aria-invalid={error ? "true" : "false"}
          aria-describedby={error ? errId : undefined}
          data-cursor-ignore="true"
          style={{
            flex: "1 1 280px",
            minHeight: "44px",
            padding: "10px 14px",
            fontSize: "16px",
            fontFamily: "var(--font-mono)",
            background: "var(--soil-1)",
            color: "var(--bone)",
            border: `1px solid ${error ? "var(--madder)" : "var(--line-strong)"}`,
            borderRadius: "var(--radius-control)",
            viewTransitionName: "repo-identity",
          }}
        />
        {magnetic ? (
          <MagneticButton type="submit" disabled={submitting} cursorLabel={cursorLabel}>
            {submitting ? "Submitting..." : buttonLabel}
          </MagneticButton>
        ) : (
          <button
            type="submit"
            disabled={submitting}
            className="ca-btn ca-btn-primary"
            data-cursor={cursorLabel}
          >
            {submitting ? "Submitting..." : buttonLabel}
          </button>
        )}
      </div>
      {error ? (
        <p
          id={errId}
          role="alert"
          style={{
            margin: "8px 0 0",
            fontSize: "0.875rem",
            color: "var(--madder)",
          }}
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}
