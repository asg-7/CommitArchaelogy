"use client";

import { useState, type CSSProperties } from "react";

import { MarketingFooter, MarketingNav } from "@/components/marketing/MarketingChrome";
import { Button, Panel, StateNotice } from "@/components/ui/primitives";

const INPUT_STYLE: CSSProperties = {
  minHeight: "44px",
  padding: "8px 12px",
  fontSize: "16px",
  color: "var(--text-primary)",
  background: "var(--soil-0)",
  border: "1px solid var(--line-strong)",
  borderRadius: "var(--radius-control)",
};

export default function LimitsPage() {
  const [repoName, setRepoName] = useState("");
  const [contact, setContact] = useState("");
  const [reason, setReason] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRemoval = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/removal-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canonical_name: repoName.trim(),
          requester_contact: contact.trim() || null,
          reason: reason.trim() || "Maintainer removal request",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.message || "Could not submit removal request.");
        return;
      }
      setStatusMsg(`Removal request recorded (${data.request_id}) for ${data.canonical_name}.`);
      setRepoName("");
      setReason("");
    } catch {
      setErrorMsg("Unable to reach API right now.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: "100svh", background: "var(--soil-0)", color: "var(--bone)" }}>
      <MarketingNav />

      <main className="ca-container" style={{ paddingBlock: "64px 96px", display: "grid", gap: "52px" }}>
        <header style={{ maxWidth: "68ch" }}>
          <h1 className="display-l" style={{ marginBottom: "18px" }}>
            What it can’t see.
          </h1>
          <p style={{ fontSize: "1.125rem", color: "var(--dust)", margin: 0 }}>
            Commit Archaeology reads source files and Git history statically. It never runs build
            scripts, test suites, or repository code. Here are the boundaries of every report.
          </p>
        </header>

        <section style={{ borderTop: "1px solid var(--line)", paddingTop: "28px", display: "grid", gap: "18px" }}>
          <h2 className="h2-title">Static analysis boundaries</h2>
          <Panel style={{ padding: "var(--space-6)" }}>
            <ul style={{ margin: 0, paddingLeft: "20px", color: "var(--dust)", display: "grid", gap: "10px", maxWidth: "70ch" }}>
              <li>
                <strong style={{ color: "var(--bone)" }}>Dynamic imports &amp; reflection:</strong>{" "}
                <span className="mono">importlib.import_module</span>,{" "}
                <span className="mono">__import__</span>, <span className="mono">getattr</span>,{" "}
                <span className="mono">eval</span>, and <span className="mono">require(variable)</span>{" "}
                are flagged as unresolved edges rather than guessed.
              </li>
              <li>
                <strong style={{ color: "var(--bone)" }}>Runtime wiring:</strong> Decorator registries,
                string-based dependency injection, and monkey patching are not resolved statically.
              </li>
              <li>
                <strong style={{ color: "var(--bone)" }}>Heuristic test links:</strong>{" "}
                <span className="mono">tested_by</span> edges come from test file naming and static
                imports, not runtime coverage traces.
              </li>
              <li>
                <strong style={{ color: "var(--bone)" }}>Languages in this release:</strong> Python,
                TypeScript, TSX, and JavaScript. Other files remain inspectable in the tree without AST
                symbol extraction.
              </li>
            </ul>
          </Panel>
        </section>

        <section style={{ borderTop: "1px solid var(--line)", paddingTop: "28px", display: "grid", gap: "14px" }}>
          <h2 className="h2-title">Operational caps per snapshot</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
            {[
              ["2,500", "Parsed source files maximum"],
              ["50 MB", "Fetched blob payload cap"],
              ["1 MB", "Maximum individual file size"],
              ["5,000", "Commits of history read"],
              ["120 s", "Wall-clock budget per stage"],
            ].map(([val, label]) => (
              <Panel
                key={label}
                style={{
                  padding: "var(--space-4)",
                  display: "grid",
                  gap: "4px",
                }}
              >
                <div className="mono" style={{ fontSize: "1.5rem", color: "var(--ochre)" }}>
                  {val}
                </div>
                <div style={{ fontSize: "0.875rem", color: "var(--dust)" }}>{label}</div>
              </Panel>
            ))}
          </div>
          <p style={{ color: "var(--silt)", fontSize: "0.875rem", margin: 0 }}>
            Exceeding any cap marks the snapshot partial and states the exact reason.
          </p>
        </section>

        <section id="privacy" style={{ borderTop: "1px solid var(--line)", paddingTop: "28px", display: "grid", gap: "12px" }}>
          <h2 className="h2-title">Privacy &amp; retention</h2>
          <Panel style={{ padding: "var(--space-6)" }}>
            <p style={{ color: "var(--dust)", maxWidth: "68ch", margin: 0 }}>
              Only public GitHub repositories are accepted. Secret files (<span className="mono">.env*</span>,{" "}
              <span className="mono">*.pem</span>, <span className="mono">*.key</span>) are excluded
              from indexing and search. Operational analytics never record source code or question
              text. Cached public snapshots unused for 30 days are purged automatically.
            </p>
          </Panel>
        </section>

        <section id="removal" style={{ borderTop: "1px solid var(--line)", paddingTop: "28px", display: "grid", gap: "14px", maxWidth: "560px" }}>
          <h2 className="h2-title">Request snapshot removal</h2>
          <p style={{ color: "var(--dust)", margin: 0, fontSize: "0.9375rem" }}>
            If you maintain a public repository and want its cached snapshot removed before the
            30-day inactivity purge, submit a removal request below.
          </p>
          <Panel variant="elevated" style={{ padding: "var(--space-6)" }}>
            <form onSubmit={handleRemoval} style={{ display: "grid", gap: "12px" }}>
              <label style={{ display: "grid", gap: "6px", fontSize: "0.875rem", color: "var(--dust)" }}>
                Repository (github.com/owner/repo)
                <input
                  type="text"
                  required
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  placeholder="github.com/owner/repo"
                  style={{
                    ...INPUT_STYLE,
                    fontFamily: "var(--font-mono)",
                  }}
                />
              </label>
              <label style={{ display: "grid", gap: "6px", fontSize: "0.875rem", color: "var(--dust)" }}>
                Maintainer email or handle (optional)
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="maintainer@example.com"
                  style={INPUT_STYLE}
                />
              </label>
              <label style={{ display: "grid", gap: "6px", fontSize: "0.875rem", color: "var(--dust)" }}>
                Reason
                <textarea
                  rows={3}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Owner removal request"
                  style={{
                    ...INPUT_STYLE,
                    minHeight: "84px",
                  }}
                />
              </label>
              <div>
                <Button type="submit" variant="secondary" loading={submitting}>
                  Submit removal request
                </Button>
              </div>
              {statusMsg ? (
                <Panel
                  role="status"
                  style={{
                    padding: "var(--space-3) var(--space-4)",
                    borderColor: "var(--verdigris-border)",
                    background: "var(--verdigris-soft)",
                    color: "var(--verdigris)",
                    fontSize: "0.875rem",
                  }}
                >
                  {statusMsg}
                </Panel>
              ) : null}
              {errorMsg ? (
                <StateNotice variant="error" title="Could not submit request" description={errorMsg} />
              ) : null}
            </form>
          </Panel>
        </section>
      </main>

      <MarketingFooter />
    </div>
  );
}
