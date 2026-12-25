import { apiFetch } from "@/lib/api";

export interface VerdictEvidence {
  type: "pull_request" | "commit" | "issue" | "release" | "comment" | string;
  url: string;
  title: string;
  date: string;
  state: string;
  snippet: string;
  snippet_source: string;
  match_reason: string;
}

export interface VerdictResponse {
  verdict: string;
  confidence: "high" | "medium" | "low";
  summary: string;
  evidence: VerdictEvidence[];
  caveats: string[];
  snapshot_sha: string;
  computed_at: string;
  extra?: Record<string, unknown>;
}

export function verdictBadgeColor(verdict: string): "verdigris" | "ochre" | "madder" {
  switch (verdict) {
    case "ACTIVE":
    case "SAFE_TO_TRY":
    case "NO_EVIDENCE":
      return "verdigris";
    case "SLOWING":
    case "PARTIAL_OVERLAP":
    case "RISKY":
    case "INSUFFICIENT_DATA":
    case "INSUFFICIENT_HISTORY":
      return "ochre";
    case "REJECTED_BEFORE":
    case "TRIED_AND_REVERTED":
    case "STALE":
    case "DEAD":
    case "KNOWN_LANDMINE":
      return "madder";
    default:
      return "ochre";
  }
}

export function confidenceBadgeColor(confidence: string): "verdigris" | "ochre" | "madder" {
  if (confidence === "high") return "verdigris";
  if (confidence === "medium") return "ochre";
  return "madder";
}

async function indexRepoAndWait(repoUrl: string, onStatus?: (msg: string) => void): Promise<void> {
  onStatus?.("Repository not indexed yet — starting ingestion...");
  const submit = await apiFetch<{ job_id?: string; status?: string }>("/api/repositories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: repoUrl }),
  });

  if (!submit.job_id || submit.status === "ready" || submit.status === "partial") {
    return;
  }

  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const job = await apiFetch<{ status: string; current_stage?: string; error_message?: string }>(
      `/api/jobs/${submit.job_id}`
    );
    onStatus?.(`Indexing repository (${job.current_stage || job.status})...`);
    if (job.status === "ready" || job.status === "partial") {
      return;
    }
    if (job.status === "failed") {
      throw new Error(job.error_message || "Repository indexing failed.");
    }
  }
  throw new Error("Repository indexing timed out. Please try again.");
}

export async function runVerdictWithAutoIngest(
  endpoint: string,
  payload: Record<string, unknown>,
  repoUrl: string,
  onStatus?: (msg: string) => void
): Promise<VerdictResponse> {
  try {
    return await apiFetch<VerdictResponse>(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const apiErr = err as Error & { code?: string; status?: number };
    if (apiErr.status === 409 || apiErr.code === "VERDICT_REPO_NOT_INGESTED") {
      await indexRepoAndWait(repoUrl, onStatus);
      onStatus?.("Computing verdict...");
      return await apiFetch<VerdictResponse>(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    }
    throw err;
  }
}
