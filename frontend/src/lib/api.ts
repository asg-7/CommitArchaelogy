import type { EdgeClass } from "@/components/ui/EvidenceChip";

export interface RepositoryDetailResponse {
  repository: {
    id: string;
    canonical_name: string;
    owner: string;
    name: string;
    url: string;
    default_branch: string;
    latest_sha: string | null;
  };
  snapshot: {
    id: string;
    commit_sha: string;
    branch: string;
    status: string;
    partial_reason: string | null;
    error_code: string | null;
    error_stage: string | null;
    error_message: string | null;
    files_total: number;
    files_parsed: number;
    files_partial: number;
    files_excluded: number;
    symbols_count: number;
    edges_count: number;
    commits_count: number;
    stage_timings: Record<string, number>;
    exclusion_reasons: Record<string, number>;
    parser_version: string;
    created_at: string | null;
    completed_at: string | null;
    job_counters: Record<string, number>;
  };
  overview: {
    languages: Array<{ language: string; files: number; lines: number; share: number }>;
    central_modules: Array<{
      node_id: string;
      path: string;
      in_degree: number;
      out_degree: number;
      definition: string;
    }>;
    recently_changed: Array<{
      path: string;
      last_authored_at: string | null;
      commits_in_window: number;
    }>;
  };
}

export interface TreeFileItem {
  id: string;
  path: string;
  language: string | null;
  size_bytes: number;
  line_count: number;
  is_test: boolean;
  is_binary: boolean;
  excluded_reason: string | null;
  parse_status: string;
  parse_error: string | null;
  parse_error_line: number | null;
}

export interface SymbolItem {
  id: string;
  file_id?: string;
  path?: string;
  qualified_name: string;
  name: string;
  kind: string;
  line_start: number;
  line_end: number;
  signature: string | null;
  docstring: string | null;
  is_exported: boolean;
  is_test: boolean;
  parser_version: string;
  commit_sha?: string;
}

export interface EdgeItem {
  id: string;
  source_node_type: string;
  source_node_id: string;
  source_label: string;
  target_node_type: string;
  target_node_id: string;
  target_label: string;
  edge_type: string;
  evidence_type: string;
  source_path: string;
  source_line_start: number;
  source_line_end: number;
  resolution_status: EdgeClass;
  confidence: number;
  unresolved_reason: string | null;
  parser_version: string;
}

export interface GraphNodeItem {
  id: string;
  node_type: string;
  label: string;
  path: string;
  is_center?: boolean;
}

export interface ArchitectureComponent {
  id: string;
  name: string;
  file_name: string;
  path: string;
  group: string;
  node_type: string;
  language: string;
  line_count: number;
  github_url: string;
}

export interface ArchitectureConnection {
  id: string;
  source_id: string;
  target_id: string;
  source_label: string;
  target_label: string;
  edge_type: string;
  evidence_type: string;
  source_path: string;
  source_line_start: number;
  resolution_status: EdgeClass;
  confidence: number;
}

export interface ArchitectureGroup {
  name: string;
  component_ids: string[];
  edge_count: number;
}

export interface ArchitectureResponse {
  snapshot_id: string;
  commit_sha: string;
  repository_url: string;
  components: ArchitectureComponent[];
  connections: ArchitectureConnection[];
  groups: ArchitectureGroup[];
  summary: {
    text: string;
    entry_points: Array<{ file: string; path: string; role: string }>;
    components_count: number;
    connections_count: number;
  };
}

export interface CommitFileEntry {
  path: string;
  old_path: string | null;
  change_type: string;
  insertions: number;
  deletions: number;
}

export interface CommitItem {
  id?: string;
  sha: string;
  parent_shas: string[];
  author_name: string;
  author_email: string;
  authored_at: string;
  committer_name?: string;
  committer_at?: string;
  message: string;
  files_changed_count: number;
  insertions: number;
  deletions: number;
  files?: CommitFileEntry[];
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`) as Error & {
      code?: string;
      hint?: string;
      status?: number;
    };
    err.code = data?.code;
    err.hint = data?.hint;
    err.status = res.status;
    throw err;
  }
  return data as T;
}
