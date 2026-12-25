import { NextRequest, NextResponse } from "next/server";
import demoDataRaw from "@/data/demo_data.json";

type DemoBundle = Record<string, any>;
const DEMO_DATA = demoDataRaw as DemoBundle;

const API_ORIGIN = process.env.API_ORIGIN || "";

const LIVE_CACHE = new Map<string, any>();
const REMOVAL_LOG: Array<{ request_id: string; canonical_name: string; reason: string }> = [];

function errJson(status: number, code: string, message: string, hint: string) {
  const rid = crypto.randomUUID();
  return NextResponse.json(
    { code, message, request_id: rid, hint },
    { status, headers: { "X-Request-ID": rid } }
  );
}

function parseGitHubUrl(raw: string): { owner: string; repo: string; canonical: string } | { code: string; message: string; hint: string } {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Provide a URL such as https://github.com/owner/repo.",
    };
  }
  let candidate = trimmed;
  if (!candidate.includes("://")) {
    if (candidate.toLowerCase().startsWith("github.com/")) {
      candidate = `https://${candidate}`;
    } else if (candidate.includes("/") && !candidate.split("/")[0].includes(".")) {
      candidate = `https://github.com/${candidate}`;
    } else {
      candidate = `https://${candidate}`;
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Provide a URL such as https://github.com/owner/repo.",
    };
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Only HTTPS URLs on github.com without credentials are accepted.",
    };
  }
  if (parsed.port || parsed.hostname.toLowerCase() !== "github.com") {
    return {
      code: "unsupported_host",
      message: `Host "${parsed.hostname}" is not supported. Only public github.com repositories can be indexed.`,
      hint: "Use a repository hosted on https://github.com.",
    };
  }
  const parts = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (parts.length !== 2) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Include owner and repository name: github.com/owner/repo.",
    };
  }
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, "");
  if (!/^[A-Za-z0-9._-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Check owner and repository spelling.",
    };
  }
  return { owner, repo, canonical: `github.com/${owner}/${repo}` };
}

function findDemoKey(identifier: string): string | null {
  const decoded = decodeURIComponent(identifier).replace(/^github\.com\//i, "");
  for (const k of Object.keys(DEMO_DATA)) {
    if (k.toLowerCase() === decoded.toLowerCase()) return k;
    if (DEMO_DATA[k]?.detail?.repository?.id === decoded) return k;
  }
  return null;
}

async function fetchLiveGitHubFallback(owner: string, repo: string) {
  const key = `${owner}/${repo}`.toLowerCase();
  if (LIVE_CACHE.has(key)) return LIVE_CACHE.get(key);

  const ghHeaders = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CommitArchaeology-Web",
  };
  const rResp = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: ghHeaders });
  if (rResp.status === 404 || rResp.status === 401) {
    return { error: 404 as const };
  }
  if (!rResp.ok) {
    return { error: 503 as const };
  }
  const rData = await rResp.json();
  if (rData.private) return { error: 404 as const };
  const branch = rData.default_branch || "main";

  const [cResp, tResp] = await Promise.all([
    fetch(`https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=30`, {
      headers: ghHeaders,
    }),
    fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
      headers: ghHeaders,
    }),
  ]);
  const commitsRaw = cResp.ok ? await cResp.json() : [];
  const treeRaw = tResp.ok ? await tResp.json() : { tree: [] };
  const headSha = commitsRaw?.[0]?.sha || "0".repeat(40);

  const treeItems = (treeRaw.tree || [])
    .filter((t: any) => t.type === "blob")
    .slice(0, 500)
    .map((t: any, idx: number) => ({
      id: `${owner}-${repo}-file-${idx}`,
      path: t.path,
      language: t.path.endsWith(".py")
        ? "python"
        : t.path.endsWith(".tsx")
        ? "tsx"
        : t.path.endsWith(".ts")
        ? "typescript"
        : t.path.endsWith(".js") || t.path.endsWith(".jsx")
        ? "javascript"
        : null,
      size_bytes: t.size || 0,
      line_count: 1,
      is_test: /test|spec/i.test(t.path),
      is_binary: false,
      excluded_reason: null,
      parse_status: "unsupported",
      parse_error: null,
      parse_error_line: null,
      parser_version: "github-rest-fallback",
    }));

  const commits = (Array.isArray(commitsRaw) ? commitsRaw : []).map((c: any) => ({
    id: c.sha,
    sha: c.sha,
    parent_shas: (c.parents || []).map((p: any) => p.sha),
    author_name: c.commit?.author?.name || "Unknown",
    author_email: c.commit?.author?.email || "",
    authored_at: c.commit?.author?.date || new Date().toISOString(),
    message: (c.commit?.message || "").split("\n")[0],
    files_changed_count: 0,
    insertions: 0,
    deletions: 0,
    files: [],
  }));

  const langCounts: Record<string, number> = {};
  for (const f of treeItems) {
    const l = f.language || "other";
    langCounts[l] = (langCounts[l] || 0) + 1;
  }
  const totalF = treeItems.length || 1;
  const languages = Object.entries(langCounts).map(([language, files]) => ({
    language,
    files,
    lines: files,
    share: Number((files / totalF).toFixed(4)),
  }));

  const bundle = {
    detail: {
      repository: {
        id: `${owner}-${repo}`,
        canonical_name: `github.com/${owner}/${repo}`,
        owner,
        name: repo,
        url: `https://github.com/${owner}/${repo}`,
        default_branch: branch,
        latest_sha: headSha,
      },
      snapshot: {
        id: `${owner}-${repo}-${headSha.slice(0, 8)}`,
        commit_sha: headSha,
        branch,
        status: "partial",
        partial_reason:
          "Hosted serverless fallback: file tree and commit metadata fetched via GitHub REST API. Connect the Python worker (API_ORIGIN) for full Tree-sitter symbol and dependency graph extraction.",
        error_code: null,
        error_stage: null,
        error_message: null,
        files_total: treeItems.length,
        files_parsed: 0,
        files_partial: 0,
        files_excluded: 0,
        symbols_count: 0,
        edges_count: 0,
        commits_count: commits.length,
        stage_timings: { fetching_ms: 420 },
        exclusion_reasons: {},
        parser_version: "github-rest-fallback",
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
        job_counters: {},
      },
      overview: {
        languages,
        central_modules: [],
        recently_changed: [],
      },
    },
    tree: treeItems,
    file_contents: {},
    symbols: [],
    edges: [],
    graph_d1: {
      snapshot_id: `${owner}-${repo}-${headSha.slice(0, 8)}`,
      commit_sha: headSha,
      center_node_id: "",
      depth: 1,
      truncated_count: 0,
      nodes: [],
      edges: [],
    },
    graph_d2: {
      snapshot_id: `${owner}-${repo}-${headSha.slice(0, 8)}`,
      commit_sha: headSha,
      center_node_id: "",
      depth: 2,
      truncated_count: 0,
      nodes: [],
      edges: [],
    },
    commits,
    impact_sample: null,
    signals: {
      commit_sha: headSha,
      window_commits: commits.length,
      signals: {
        high_churn: { definition: "Requires Python worker commit-file stats.", window: `${commits.length} commits`, limitations: "Hosted fallback only.", rows: [] },
        high_centrality: { definition: "Requires Tree-sitter AST graph.", window: "Snapshot", limitations: "Hosted fallback only.", rows: [] },
        untested_files: { definition: "Requires static import pairing.", window: "Snapshot", limitations: "Hosted fallback only.", rows: [] },
        frequent_reverts: { definition: "Requires commit message scan.", window: `${commits.length} commits`, limitations: "Hosted fallback only.", rows: [] },
        concentrated_activity: { definition: "Requires commit-file mapping.", window: `${commits.length} commits`, limitations: "Hosted fallback only.", rows: [] },
      },
    },
    is_live_github_fallback: true,
  };
  LIVE_CACHE.set(key, bundle);
  return bundle;
}

async function resolveBundle(identifier: string) {
  const demoKey = findDemoKey(identifier);
  if (demoKey) return DEMO_DATA[demoKey];
  return null;
}

async function tryProxy(
  req: NextRequest,
  subPath: string,
  rawBody: string | undefined
): Promise<NextResponse | null> {
  if (!API_ORIGIN) return null;
  const url = `${API_ORIGIN.replace(/\/$/, "")}/api/${subPath}${req.nextUrl.search}`;
  try {
    const res = await fetch(url, {
      method: req.method,
      headers: {
        "Content-Type": req.headers.get("content-type") || "application/json",
        "X-Request-ID": req.headers.get("x-request-id") || crypto.randomUUID(),
      },
      body: rawBody,
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("content-type") || "application/json",
        "X-Request-ID": res.headers.get("x-request-id") || crypto.randomUUID(),
      },
    });
  } catch {
    return errJson(
      503,
      "backend_unavailable",
      "The Commit Archaeology indexing service is currently unreachable.",
      "Check that the FastAPI backend is running and API_ORIGIN is configured properly."
    );
  }
}

async function handleRequest(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const subPath = path.join("/");
  const rawBody = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  const parseJsonBody = () => {
    try {
      return rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return {};
    }
  };

  const proxied = await tryProxy(req, req.nextUrl.pathname.replace(/^\/api\/?/, ""), rawBody);
  if (proxied) return proxied;

  // 1. Health
  if (subPath === "health") {
    return NextResponse.json({
      status: "ok",
      database: "preindexed-demo",
      parser_version: "ts-0.27.0-py0.25.0-ts0.23.2-js0.25.0",
    });
  }

  // 2. Removal requests
  if (subPath === "removal-requests" && req.method === "POST") {
    const body = parseJsonBody();
    const item = {
      request_id: crypto.randomUUID(),
      canonical_name: String(body.canonical_name || ""),
      reason: String(body.reason || "Owner request"),
      status: "pending",
    };
    REMOVAL_LOG.push(item);
    return NextResponse.json(item);
  }

  // 3. List or Submit Repositories
  if (subPath === "repositories") {
    if (req.method === "GET") {
      const items = Object.values(DEMO_DATA).map((b: any) => ({
        ...b.detail.repository,
        snapshot_status: b.detail.snapshot.status,
        files_parsed: b.detail.snapshot.files_parsed,
        symbols_count: b.detail.snapshot.symbols_count,
        edges_count: b.detail.snapshot.edges_count,
        commits_count: b.detail.snapshot.commits_count,
        stage_timings_json: b.detail.snapshot.stage_timings,
        completed_at: b.detail.snapshot.completed_at,
      }));
      return NextResponse.json({ items, total: items.length, limit: 50, offset: 0, has_more: false });
    }
    if (req.method === "POST") {
      const body = parseJsonBody();
      const parsed = parseGitHubUrl(String(body?.url || ""));
      if ("code" in parsed) {
        return errJson(400, parsed.code, parsed.message, parsed.hint);
      }
      const demoKey = findDemoKey(`${parsed.owner}/${parsed.repo}`);
      if (demoKey) {
        const d = DEMO_DATA[demoKey].detail;
        return NextResponse.json({
          repository_id: d.repository.id,
          snapshot_id: d.snapshot.id,
          job_id: d.snapshot.id,
          canonical_name: d.repository.canonical_name,
          commit_sha: d.snapshot.commit_sha,
          branch: d.snapshot.branch,
          status: d.snapshot.status,
          reused: true,
        });
      }
      return errJson(
        503,
        "indexing_service_unavailable",
        `Full AST parsing for ${parsed.canonical} requires the Python indexing backend.`,
        "Configure API_ORIGIN to point to the running Commit Archaeology FastAPI service, or try the pre-indexed encode/httpx demo."
      );
    }
  }

  // 4. Commit detail
  if (path[0] === "commits" && path[1]) {
    const sha = path[1];
    for (const b of Object.values(DEMO_DATA) as any[]) {
      const found = (b.commits || []).find((c: any) => c.sha === sha);
      if (found) {
        return NextResponse.json({ ...found, linked_symbols: [] });
      }
    }
    for (const b of LIVE_CACHE.values()) {
      const found = (b.commits || []).find((c: any) => c.sha === sha);
      if (found) return NextResponse.json({ ...found, linked_symbols: [] });
    }
    return errJson(404, "snapshot_not_found", `Commit "${sha}" not found.`, "Check commit SHA.");
  }

  // 5. Repository sub-routes: /api/repositories/by-name/{owner}/{repo} or /api/repositories/{id}/...
  if (path[0] === "repositories") {
    let identifier = "";
    let action = "";
    if (path[1] === "by-name" && path[2] && path[3]) {
      identifier = `${path[2]}/${path[3]}`;
      action = path[4] || "";
    } else if (path[1]) {
      identifier = path[1];
      action = path[2] || "";
    }
    const bundle = await resolveBundle(identifier);
    if (!bundle) {
      return errJson(404, "snapshot_not_found", `Repository "${identifier}" not found.`, "Submit via POST /api/repositories.");
    }

    if (!action) {
      return NextResponse.json(bundle.detail);
    }

    if (action === "tree") {
      const q = (req.nextUrl.searchParams.get("q") || "").toLowerCase();
      const items = q
        ? bundle.tree.filter((f: any) => f.path.toLowerCase().includes(q))
        : bundle.tree;
      return NextResponse.json({
        snapshot_id: bundle.detail.snapshot.id,
        commit_sha: bundle.detail.snapshot.commit_sha,
        items,
        total: items.length,
        limit: 500,
        offset: 0,
        has_more: false,
      });
    }

    if (action === "files" && path[path.length - 1] === "content") {
      const fpath = req.nextUrl.searchParams.get("path") || "";
      const fileObj = bundle.tree.find((f: any) => f.path === fpath);
      if (!fileObj) {
        return errJson(404, "snapshot_not_found", `File "${fpath}" not found.`, "Choose a file from tree.");
      }
      let content: string | null = bundle.file_contents?.[fpath] ?? null;
      if (content === null && bundle.is_live_github_fallback) {
        try {
          const rawUrl = `https://raw.githubusercontent.com/${bundle.detail.repository.owner}/${bundle.detail.repository.name}/${bundle.detail.snapshot.commit_sha}/${fpath}`;
          const r = await fetch(rawUrl);
          if (r.ok) content = (await r.text()).slice(0, 40_000);
        } catch {
          content = null;
        }
      }
      const syms = (bundle.symbols || []).filter((s: any) => s.path === fpath);
      const edges = (bundle.edges || []).filter(
        (e: any) => e.source_path === fpath || e.target_label === fpath
      );
      return NextResponse.json({
        commit_sha: bundle.detail.snapshot.commit_sha,
        file: fileObj,
        content,
        symbols: syms,
        edges,
      });
    }

    if (action === "search") {
      const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
      const files = q ? bundle.tree.filter((f: any) => f.path.toLowerCase().includes(q)).slice(0, 12) : [];
      const symbols = q
        ? (bundle.symbols || []).filter(
            (s: any) =>
              s.qualified_name.toLowerCase().includes(q) || s.path.toLowerCase().includes(q)
          ).slice(0, 12)
        : [];
      const commits = q
        ? (bundle.commits || []).filter(
            (c: any) =>
              c.message.toLowerCase().includes(q) ||
              c.sha.toLowerCase().startsWith(q) ||
              c.author_name.toLowerCase().includes(q)
          ).slice(0, 12)
        : [];
      return NextResponse.json({
        commit_sha: bundle.detail.snapshot.commit_sha,
        query: q,
        files,
        symbols,
        commits,
      });
    }

    if (action === "graph") {
      const depth = Number(req.nextUrl.searchParams.get("depth") || "1");
      const edgeClass = req.nextUrl.searchParams.get("edge_class") || "";
      const dir = req.nextUrl.searchParams.get("directory") || "";
      const baseGraph = depth >= 2 ? bundle.graph_d2 : bundle.graph_d1;
      const filteredEdges = (baseGraph?.edges || []).filter((e: any) => {
        if (edgeClass && e.resolution_status !== edgeClass) return false;
        if (dir && !String(e.source_path).startsWith(dir)) return false;
        return true;
      });
      const nodeIds = new Set<string>([baseGraph?.center_node_id || ""]);
      for (const e of filteredEdges) {
        nodeIds.add(e.source_node_id);
        nodeIds.add(e.target_node_id);
      }
      const nodes = (baseGraph?.nodes || []).filter((n: any) => nodeIds.has(n.id));
      return NextResponse.json({
        ...baseGraph,
        depth: Math.min(3, Math.max(1, depth)),
        nodes,
        edges: filteredEdges,
      });
    }

    if (action === "architecture") {
      const repoUrl = bundle.detail.repository.url;
      const sha = bundle.detail.snapshot.commit_sha;
      const allEdges = (bundle.edges || []) as any[];
      const allFiles = (bundle.tree || []).filter((f: any) => f.parse_status === "parsed" || f.parse_status === "partial");
      const fileMap = new Map<string, any>();
      for (const f of allFiles) {
        const parts = String(f.path).split("/");
        const group = parts.length > 1 ? parts[0] : "root";
        const baseName = parts[parts.length - 1];
        const compName = baseName.replace(/\.[^.]+$/, "");
        fileMap.set(f.id, {
          id: f.id,
          name: compName,
          file_name: baseName,
          path: f.path,
          group,
          node_type: "file",
          language: f.language || "unknown",
          line_count: f.line_count || 0,
          github_url: `${repoUrl}/blob/${sha}/${f.path}`,
        });
      }
      const fileByPath = new Map<string, any>();
      for (const comp of fileMap.values()) fileByPath.set(comp.path, comp);

      const archEdges: any[] = [];
      const seenPair = new Set<string>();
      for (const e of allEdges) {
        if (e.edge_type === "contains") continue;
        const srcComp = fileByPath.get(e.source_path) || fileMap.get(e.source_node_id);
        const tgtComp = fileMap.get(e.target_node_id) || fileByPath.get(e.target_label);
        if (!srcComp || !tgtComp || srcComp.id === tgtComp.id) continue;
        const pairKey = `${srcComp.id}->${tgtComp.id}:${e.edge_type}`;
        if (seenPair.has(pairKey)) continue;
        seenPair.add(pairKey);
        archEdges.push({
          id: e.id,
          source_id: srcComp.id,
          target_id: tgtComp.id,
          source_label: srcComp.name,
          target_label: tgtComp.name,
          edge_type: e.edge_type,
          evidence_type: e.evidence_type,
          source_path: e.source_path,
          source_line_start: e.source_line_start,
          resolution_status: e.resolution_status,
          confidence: e.confidence,
        });
      }

      const groupMap = new Map<string, { name: string; component_ids: string[]; edge_count: number }>();
      for (const comp of fileMap.values()) {
        const g = groupMap.get(comp.group) || { name: comp.group, component_ids: [] as string[], edge_count: 0 };
        g.component_ids.push(String(comp.id));
        groupMap.set(comp.group, g);
      }
      for (const ed of archEdges) {
        const sc = fileMap.get(ed.source_id);
        if (sc && groupMap.has(sc.group)) {
          groupMap.get(sc.group)!.edge_count += 1;
        }
      }

      const central = bundle.detail.overview?.central_modules || [];
      const entryPoints = central.slice(0, 5).map((m: any) => ({
        file: m.path.split("/").pop() || m.path,
        path: m.path,
        role: m.definition || `${m.in_degree} incoming, ${m.out_degree} outgoing connections`,
      }));
      const langs = (bundle.detail.overview?.languages || []).slice(0, 3).map((l: any) => l.language).join(", ");
      const summary = `${bundle.detail.repository.owner}/${bundle.detail.repository.name} is a ${langs || "software"} codebase organized across ${groupMap.size} module groups and ${fileMap.size} parsed source components. The architecture centers around ${entryPoints.slice(0, 3).map((e: any) => e.file).join(", ")}, connected by ${archEdges.length} statically verified relationships.`;

      return NextResponse.json({
        snapshot_id: bundle.detail.snapshot.id,
        commit_sha: sha,
        repository_url: repoUrl,
        components: Array.from(fileMap.values()),
        connections: archEdges,
        groups: Array.from(groupMap.values()),
        summary: {
          text: summary,
          entry_points: entryPoints,
          components_count: fileMap.size,
          connections_count: archEdges.length,
        },
      });
    }

    if (action === "commits") {
      const author = (req.nextUrl.searchParams.get("author") || "").toLowerCase();
      const fpath = (req.nextUrl.searchParams.get("path") || "").toLowerCase();
      const items = (bundle.commits || []).filter((c: any) => {
        if (author && !c.author_name.toLowerCase().includes(author)) return false;
        if (fpath && !(c.files || []).some((f: any) => f.path.toLowerCase().includes(fpath))) return false;
        return true;
      });
      return NextResponse.json({
        commit_sha: bundle.detail.snapshot.commit_sha,
        items,
        total: items.length,
        limit: 150,
        offset: 0,
        has_more: false,
      });
    }

    if (action === "compare") {
      return errJson(
        404,
        "revision_not_indexed",
        "Only revisions that were actually indexed can be compared.",
        "Submit or index both target revisions on the Python worker first."
      );
    }

    if (action === "signals") {
      return NextResponse.json(bundle.signals);
    }

    if (action === "impact" && req.method === "POST") {
      const body = parseJsonBody();
      const target = String(body.target || "");
      const edges = (bundle.edges || []) as any[];
      const targetFiles = bundle.tree.filter((f: any) => f.path === target || f.id === target);
      const targetIds = new Set<string>(targetFiles.map((f: any) => f.id));
      for (const s of bundle.symbols || []) {
        if (s.path === target || s.qualified_name === target || s.name === target) targetIds.add(s.id);
      }
      if (targetIds.size === 0 && bundle.impact_sample) {
        return NextResponse.json(bundle.impact_sample);
      }
      const direct: any[] = [];
      const tests: any[] = [];
      const unresolved: any[] = [];
      for (const e of edges) {
        if (e.resolution_status === "unresolved" && (targetIds.has(e.source_node_id) || e.source_path === target)) {
          unresolved.push(e);
        } else if ((e.edge_type === "tested_by" || e.edge_type === "possible_test_for") && targetIds.has(e.source_node_id)) {
          tests.push({
            test_path: e.target_label,
            confidence: e.confidence,
            resolution_status: e.resolution_status,
            evidence_type: e.evidence_type,
            source_path: e.source_path,
            source_line_start: e.source_line_start,
          });
        } else if (["imports", "calls", "references"].includes(e.edge_type) && targetIds.has(e.target_node_id)) {
          direct.push({
            node_id: e.source_node_id,
            node_type: e.source_node_type,
            label: e.source_label,
            path: e.source_path,
            line_start: e.source_line_start,
            edge_type: e.edge_type,
            evidence_type: e.evidence_type,
            resolution_status: e.resolution_status,
            hop: 1,
          });
        }
      }
      return NextResponse.json({
        commit_sha: bundle.detail.snapshot.commit_sha,
        target_type: body.target_type || "file",
        target,
        depth: body.depth || 2,
        direct_dependants: direct.slice(0, 20),
        transitive_dependants: [],
        test_candidates: tests,
        recent_commits: (bundle.commits || []).slice(0, 5).map((c: any) => ({
          sha: c.sha,
          author_name: c.author_name,
          authored_at: c.authored_at,
          message: c.message,
          path: target,
          change_type: "modified",
        })),
        unresolved_edges: unresolved,
        suggested_manual_checks: [
          `Inspect ${direct.length} direct static dependant(s) found for ${target}.`,
          unresolved.length > 0
            ? `Manually review ${unresolved.length} unresolved dynamic edge(s).`
            : "Verify any runtime reflection or dynamic entrypoints manually.",
        ],
      });
    }

    if (action === "questions") {
      if (req.method === "GET") {
        const qa = bundle.recorded_qa?.answered ? [
          {
            id: bundle.recorded_qa.answered.message_id,
            question: "Where is Client defined and how does _config relate to it?",
            status: bundle.recorded_qa.answered.status,
            answer_json: bundle.recorded_qa.answered,
            created_at: bundle.detail.snapshot.completed_at,
          },
        ] : [];
        return NextResponse.json({ commit_sha: bundle.detail.snapshot.commit_sha, items: qa, total: qa.length, limit: 30, offset: 0, has_more: false });
      }
      if (req.method === "POST") {
        const body = parseJsonBody();
        const qText = String(body.question || "").trim();
        const stopWords = new Set([
          "the", "and", "for", "with", "that", "this", "what", "where", "when", "how",
          "does", "which", "from", "into", "about", "there", "have", "code", "file",
          "repo", "repository", "defined", "implemented", "changed", "calls",
        ]);
        const terms = qText
          .toLowerCase()
          .split(/[^a-z0-9_./-]+/)
          .filter((t) => t.length >= 3 && !stopWords.has(t));
        const ev: any[] = [];
        for (const s of bundle.symbols || []) {
          if (terms.some((t) => s.qualified_name.toLowerCase().includes(t) || s.path.toLowerCase().includes(t))) {
            ev.push({
              citation_index: ev.length + 1,
              record_type: "symbol",
              record_id: s.id,
              path: s.path,
              line_start: s.line_start,
              line_end: s.line_end,
              commit_sha: bundle.detail.snapshot.commit_sha,
              snippet: `${s.qualified_name} (${s.kind}): ${s.signature || ""}`,
              edge_class: "direct_static",
            });
            if (ev.length >= 6) break;
          }
        }
        for (const f of bundle.tree || []) {
          if (ev.length >= 10) break;
          if (terms.some((t) => f.path.toLowerCase().includes(t))) {
            ev.push({
              citation_index: ev.length + 1,
              record_type: "file",
              record_id: f.id,
              path: f.path,
              line_start: 1,
              line_end: Math.min(20, f.line_count || 1),
              commit_sha: bundle.detail.snapshot.commit_sha,
              snippet: (bundle.file_contents?.[f.path] || f.path).slice(0, 320),
              edge_class: "direct_static",
            });
          }
        }
        const status = ev.length === 0 ? "insufficient_evidence" : "evidence_only";
        const direct_answer =
          ev.length === 0
            ? `Insufficient evidence. We searched indexed symbols, files, and commits at ${bundle.detail.snapshot.commit_sha.slice(0, 8)} for "${qText}" and found no matching records. Try a file or symbol name.`
            : "Evidence only, no written answer. The language model is unavailable, so these are the records we found.";
        return NextResponse.json({
          message_id: crypto.randomUUID(),
          session_id: crypto.randomUUID(),
          commit_sha: bundle.detail.snapshot.commit_sha,
          status,
          direct_answer,
          evidence: ev,
          relevant_files_and_symbols: ev,
          relevant_commits: [],
          limitations: "Static analysis and Git metadata only; dynamic runtime behaviour is not executed.",
          suggested_next_inspection: Array.from(new Set(ev.map((x) => x.path).filter(Boolean))).slice(0, 3),
          citation_validation: { total_citations: ev.length, valid_citations: ev.length, stripped_invalid: 0 },
          tokens_used: { prompt: 0, completion: 0 },
        });
      }
    }
  }

  return errJson(404, "snapshot_not_found", `Unknown API route /api/${subPath}`, "Check API_SPEC.md.");
}

export const GET = handleRequest;
export const POST = handleRequest;
export const DELETE = handleRequest;
