import { NextRequest, NextResponse } from "next/server";
import demoDataRaw from "@/data/demo_data.json";
import { buildRepositoryIntroduction, stripUnsafeHtml } from "@/lib/repoIntroduction";

type DemoBundle = Record<string, any>;
const DEMO_DATA = demoDataRaw as DemoBundle;

const API_ORIGIN = process.env.API_ORIGIN || "";

const LIVE_CACHE = new Map<string, any>();
function isUnsafeRepoPath(path: string): boolean {
  if (!path || path.startsWith("/") || /[\\\x00-\x1f\x7f]/.test(path)) return true;
  const parts = path.split("/");
  return parts.some((p) => p === "" || p === "." || p === "..");
}

function isSecretPath(path: string): boolean {
  const lowerPath = path.toLowerCase();
  const parts = lowerPath.split("/");
  const name = parts[parts.length - 1] || "";
  if (parts.some((p) => [".git", ".aws", ".ssh"].includes(p))) return true;
  if (lowerPath === ".docker/config.json" || lowerPath.endsWith("/.docker/config.json")) return true;
  if (
    [".env", ".envrc", ".npmrc", ".pypirc", ".netrc", ".htpasswd", "credentials.json", "secrets.json"].includes(name) ||
    name.startsWith(".env.") ||
    /^id_(rsa|ed25519|ecdsa|dsa)/.test(name) ||
    /\.(pem|key|p12|pfx|jks|keystore)$/.test(name)
  ) {
    return true;
  }
  return false;
}

function safeRepositoryPath(path: string): boolean {
  if (isUnsafeRepoPath(path) || isSecretPath(path)) return false;
  const parts = path.toLowerCase().split("/");
  return !parts.some((p) => p === "node_modules");
}

async function githubFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !["api.github.com", "raw.githubusercontent.com"].includes(parsed.hostname) ||
      parsed.username || parsed.password || parsed.port) throw new Error("Invalid GitHub destination");
  return fetch(url, { ...options, redirect: "error", cache: "no-store", signal: options.signal || AbortSignal.timeout(8000) });
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("GitHub response exceeds the size limit");
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function rawRepositoryUrl(owner: string, repo: string, branchOrSha: string, path: string): string {
  if (
    !owner ||
    !repo ||
    owner === "." ||
    owner === ".." ||
    repo === "." ||
    repo === ".." ||
    !/^[A-Za-z0-9._-]+$/.test(owner) ||
    !/^[A-Za-z0-9._-]+$/.test(repo) ||
    !branchOrSha ||
    branchOrSha === "." ||
    branchOrSha === ".." ||
    /[\\/?#%\x00-\x1f\x7f]/.test(branchOrSha) ||
    !safeRepositoryPath(path)
  ) {
    throw new Error("Invalid repository path");
  }
  return "https://raw.githubusercontent.com/" + [owner, repo, branchOrSha, ...path.split("/")].map(encodeURIComponent).join("/");
}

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
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed) || trimmed.includes("\\") || trimmed.includes("%")) {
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
  if (candidate.includes("\\") || candidate.includes("%") || candidate.includes("?") || candidate.includes("#") || candidate.includes("@")) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Only HTTPS URLs on github.com without credentials, queries, or fragments are accepted.",
    };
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
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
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
  const trimmedPath = parsed.pathname.replace(/^\/+|\/+$/g, "");
  const parts = trimmedPath ? trimmedPath.split("/") : [];
  if (parts.length !== 2 || parts.some((p) => !p)) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Include owner and repository name: github.com/owner/repo.",
    };
  }
  const owner = parts[0];
  const rawRepo = parts[1];
  const repo = rawRepo.replace(/\.git$/, "");
  if (
    owner === "." ||
    owner === ".." ||
    rawRepo === "." ||
    rawRepo === ".." ||
    repo === "." ||
    repo === ".." ||
    !/^[A-Za-z0-9._-]+$/.test(owner) ||
    !/^[A-Za-z0-9._-]+$/.test(repo)
  ) {
    return {
      code: "invalid_url",
      message: "That isn’t a GitHub repository address. Use the form github.com/owner/repo.",
      hint: "Check owner and repository spelling.",
    };
  }
  return { owner, repo, canonical: `github.com/${owner}/${repo}` };
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function findDemoKey(identifier: string): string | null {
  const decodedRaw = safeDecodeURIComponent(identifier);
  if (decodedRaw === null) return null;
  const decoded = decodedRaw.replace(/^github\.com\//i, "");
  for (const k of Object.keys(DEMO_DATA)) {
    if (k.toLowerCase() === decoded.toLowerCase()) return k;
    if (DEMO_DATA[k]?.detail?.repository?.id === decoded) return k;
  }
  return null;
}

async function fetchLiveGitHubFallback(owner: string, repo: string) {
  if (![owner, repo].every(s => /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(s))) return { error: 400 as const };
  const key = `${owner}/${repo}`.toLowerCase();
  if (LIVE_CACHE.has(key)) return LIVE_CACHE.get(key);

  const ghHeaders = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CommitArchaeology-Web",
  };
  const rResp = await githubFetch(`https://api.github.com/repos/${owner}/${repo}`, { headers: ghHeaders });
  if (rResp.status === 404 || rResp.status === 401) {
    return { error: 404 as const };
  }
  if (!rResp.ok) {
    return { error: 503 as const };
  }
  const rData = JSON.parse(await readLimitedText(rResp, 1_000_000));
  if (rData.private) return { error: 404 as const };
  const branch = rData.default_branch || "main";

  const [cResp, tResp] = await Promise.all([
    githubFetch(`https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=30`, {
      headers: ghHeaders,
    }),
    githubFetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
      headers: ghHeaders,
    }),
  ]);
  const commitsRaw = cResp.ok ? JSON.parse(await readLimitedText(cResp, 2_000_000)) : [];
  const treeRaw = tResp.ok ? JSON.parse(await readLimitedText(tResp, 8_000_000)) : { tree: [] };
  const headSha = commitsRaw?.[0]?.sha;
  if (typeof headSha !== "string" || !/^[a-f0-9]{40}$/i.test(headSha)) return { error: 503 as const };

  const treeItems = (treeRaw.tree || [])
    .filter((t: any) => t.type === "blob" && safeRepositoryPath(String(t.path || "")))
    .slice(0, 500)
    .map((t: any, idx: number) => {
      const p = String(t.path || "");
      const lang = p.endsWith(".py")
        ? "python"
        : p.endsWith(".tsx")
        ? "tsx"
        : p.endsWith(".ts")
        ? "typescript"
        : p.endsWith(".jsx")
        ? "jsx"
        : p.endsWith(".js")
        ? "javascript"
        : null;
      return {
        id: `${owner}-${repo}-file-${idx}`,
        path: p,
        language: lang,
        size_bytes: t.size || 0,
        line_count: 0,
        is_test: /test|spec/i.test(p),
        is_binary: false,
        excluded_reason: null,
        parse_status: lang ? "parsed" : "unsupported",
        parse_error: null,
        parse_error_line: null,
        parser_version: "live-ast-lite",
      };
    });

  // Fetch up to 45 prioritized source files in parallel to extract real imports, JSX renders, and line counts
  const codeFiles = treeItems
    .filter(
      (f: any) =>
        f.language &&
        !/^(node_modules|dist|build|\.next|vendor|__pycache__|\.git)\//i.test(f.path) &&
        f.size_bytes < 180_000
    )
    .sort((a: any, b: any) => {
      const score = (p: string) =>
        (/(^|\/)(src|app|pages|views|components|lib|api)\//i.test(p) ? 0 : 10) +
        (p.endsWith(".tsx") || p.endsWith(".ts") || p.endsWith(".py") ? 0 : 2) +
        p.split("/").length;
      return score(a.path) - score(b.path);
    })
    .slice(0, 45);

  const fileContents: Record<string, string> = {};
  await Promise.all(
    codeFiles.map(async (f: any) => {
      try {
        const rawUrl = rawRepositoryUrl(owner, repo, headSha, f.path);
        const resp = await githubFetch(rawUrl, { signal: AbortSignal.timeout(5000) });
        if (!resp.ok) return;
        const txt = await readLimitedText(resp, 180_000);
        fileContents[f.path] = txt.slice(0, 45_000);
        f.line_count = txt.split(/\r?\n/).length;
      } catch {
        // Ignore individual file timeout/fetch errors
      }
    })
  );

  // Build path lookup for static import resolution
  const fileByPath = new Map<string, any>();
  const fileByStem = new Map<string, any>();
  for (const f of treeItems) {
    fileByPath.set(f.path, f);
    const stem = f.path.replace(/\.[^.]+$/, "");
    if (!fileByStem.has(stem)) fileByStem.set(stem, f);
  }

  const resolveImportTarget = (sourcePath: string, spec: string): any | null => {
    const clean = spec.replace(/['"`]/g, "").trim();
    if (!clean) return null;
    const tryResolve = (base: string): any | null => {
      const norm = base.replace(/^\.\//, "");
      const candidates = [
        norm,
        `${norm}.ts`,
        `${norm}.tsx`,
        `${norm}.js`,
        `${norm}.jsx`,
        `${norm}.py`,
        `${norm}/index.ts`,
        `${norm}/index.tsx`,
        `${norm}/index.js`,
        `${norm}/__init__.py`,
      ];
      for (const c of candidates) {
        if (fileByPath.has(c)) return fileByPath.get(c);
      }
      return null;
    };

    if (clean.startsWith(".")) {
      const dirParts = sourcePath.split("/").slice(0, -1);
      for (const seg of clean.split("/")) {
        if (seg === "." || seg === "") continue;
        if (seg === "..") dirParts.pop();
        else dirParts.push(seg);
      }
      return tryResolve(dirParts.join("/"));
    }
    if (clean.startsWith("@/") || clean.startsWith("~/")) {
      const sub = clean.slice(2);
      return tryResolve(sub) || tryResolve(`src/${sub}`);
    }
    // Python dotted module
    const pySlash = clean.replace(/\./g, "/");
    return tryResolve(pySlash) || tryResolve(`src/${pySlash}`);
  };

  const liveEdges: any[] = [];
  const seenEdgeKeys = new Set<string>();

  for (const f of codeFiles) {
    const content = fileContents[f.path];
    if (!content) continue;
    const lines = content.split(/\r?\n/);
    const importedTargets: Array<{ target: any; names: string[] }> = [];

    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      // TS/JS import ... from '...'
      const esm = line.match(/^\s*import\s+(.+?)\s+from\s+['"]([^'"]+)['"]/);
      const sideEffect = line.match(/^\s*import\s+['"]([^'"]+)['"]/);
      const reqMatch = line.match(/require\(\s*['"]([^'"]+)['"]\s*\)/);
      const pyFrom = line.match(/^\s*from\s+([.\w]+)\s+import\s+(.+)/);
      const pyImp = line.match(/^\s*import\s+([\w.]+)/);

      const spec = esm?.[2] || sideEffect?.[1] || reqMatch?.[1] || pyFrom?.[1] || pyImp?.[1];
      if (!spec) return;
      const target = resolveImportTarget(f.path, spec);
      if (!target || target.id === f.id) return;

      const namesRaw = esm?.[1] || pyFrom?.[2] || "";
      const names = namesRaw
        .replace(/[{}*]/g, " ")
        .split(/[\s,]+/)
        .filter((n) => n && n !== "type" && n !== "as" && n !== "default");
      importedTargets.push({ target, names });

      const edgeKey = `${f.id}->${target.id}:imports`;
      if (!seenEdgeKeys.has(edgeKey)) {
        seenEdgeKeys.add(edgeKey);
        liveEdges.push({
          id: `live-edge-${liveEdges.length}`,
          source_node_type: "file",
          source_node_id: f.id,
          source_label: f.path,
          target_node_type: "file",
          target_node_id: target.id,
          target_label: target.path,
          edge_type: "imports",
          evidence_type: "live_import_parse",
          source_path: f.path,
          source_line_start: lineNo,
          source_line_end: lineNo,
          resolution_status: f.is_test ? "heuristic" : "direct_static",
          confidence: f.is_test ? 0.85 : 1.0,
          unresolved_reason: null,
          parser_version: "live-ast-lite",
        });
      }
    });

    // Detect JSX <Component /> renders to imported components
    if (f.language === "tsx" || f.language === "jsx") {
      for (const imp of importedTargets) {
        const stemName = imp.target.path.split("/").pop()?.replace(/\.[^.]+$/, "") || "";
        const candidates = [...imp.names, stemName].filter((n) => /^[A-Z][A-Za-z0-9_]*$/.test(n));
        for (const compName of candidates) {
          const rx = new RegExp(`<${compName}[\\s/>]`);
          const lineIdx = lines.findIndex((ln) => rx.test(ln));
          if (lineIdx !== -1) {
            const rKey = `${f.id}->${imp.target.id}:renders`;
            if (!seenEdgeKeys.has(rKey)) {
              seenEdgeKeys.add(rKey);
              liveEdges.push({
                id: `live-edge-${liveEdges.length}`,
                source_node_type: "file",
                source_node_id: f.id,
                source_label: f.path,
                target_node_type: "file",
                target_node_id: imp.target.id,
                target_label: imp.target.path,
                edge_type: "renders",
                evidence_type: "live_jsx_parse",
                source_path: f.path,
                source_line_start: lineIdx + 1,
                source_line_end: lineIdx + 1,
                resolution_status: "direct_static",
                confidence: 0.95,
                unresolved_reason: null,
                parser_version: "live-ast-lite",
              });
            }
            break;
          }
        }
      }
    }
  }

  // Degree ranking for central modules & default center node
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  for (const e of liveEdges) {
    outDeg.set(e.source_node_id, (outDeg.get(e.source_node_id) || 0) + 1);
    inDeg.set(e.target_node_id, (inDeg.get(e.target_node_id) || 0) + 1);
  }
  const centralModules = [...codeFiles]
    .sort(
      (a: any, b: any) =>
        (inDeg.get(b.id) || 0) + (outDeg.get(b.id) || 0) - ((inDeg.get(a.id) || 0) + (outDeg.get(a.id) || 0))
    )
    .slice(0, 6)
    .map((f: any) => ({
      node_id: f.id,
      path: f.path,
      in_degree: inDeg.get(f.id) || 0,
      out_degree: outDeg.get(f.id) || 0,
      definition: `${inDeg.get(f.id) || 0} incoming, ${outDeg.get(f.id) || 0} outgoing`,
    }));

  const graphNodes = codeFiles.map((f: any, idx: number) => ({
    id: f.id,
    node_type: f.is_test ? "test_candidate" : "file",
    label: f.path,
    path: f.path,
    is_center: idx === 0,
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

  const parsedFiles = codeFiles.filter((f: any) => Boolean(fileContents[f.path]));
  const langLines: Record<string, { files: number; lines: number }> = {};
  for (const f of parsedFiles) {
    const l = f.language || "other";
    if (!langLines[l]) langLines[l] = { files: 0, lines: 0 };
    langLines[l].files += 1;
    langLines[l].lines += f.line_count || 1;
  }
  const totalLines = Object.values(langLines).reduce((acc, v) => acc + v.lines, 0) || 1;
  const languages = Object.entries(langLines).map(([language, info]) => ({
    language,
    files: info.files,
    lines: info.lines,
    share: Number((info.lines / totalLines).toFixed(4)),
  }));

  const centerId = centralModules[0]?.node_id || graphNodes[0]?.id || "";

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
        status: parsedFiles.length > 0 ? "ready" : "partial",
        partial_reason:
          parsedFiles.length > 0
            ? null
            : "No supported TypeScript, JavaScript, or Python source files were found in this repository.",
        error_code: null,
        error_stage: null,
        error_message: null,
        files_total: treeItems.length,
        files_parsed: parsedFiles.length,
        files_partial: 0,
        files_excluded: Math.max(0, treeItems.length - parsedFiles.length),
        symbols_count: 0,
        edges_count: liveEdges.length,
        commits_count: commits.length,
        stage_timings: {},
        exclusion_reasons: {},
        parser_version: "live-ast-lite",
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
        job_counters: {},
      },
      overview: {
        languages,
        central_modules: centralModules,
        recently_changed: [],
      },
    },
    repo_description: typeof rData.description === "string" ? rData.description : "",
    tree: treeItems,
    file_contents: fileContents,
    symbols: [],
    edges: liveEdges,
    graph_d1: {
      snapshot_id: `${owner}-${repo}-${headSha.slice(0, 8)}`,
      commit_sha: headSha,
      center_node_id: centerId,
      depth: 1,
      truncated_count: 0,
      nodes: graphNodes,
      edges: liveEdges,
    },
    graph_d2: {
      snapshot_id: `${owner}-${repo}-${headSha.slice(0, 8)}`,
      commit_sha: headSha,
      center_node_id: centerId,
      depth: 2,
      truncated_count: 0,
      nodes: graphNodes,
      edges: liveEdges,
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
  if (LIVE_CACHE.size >= 20) LIVE_CACHE.delete(LIVE_CACHE.keys().next().value!);
  LIVE_CACHE.set(key, bundle);
  return bundle;
}

async function resolveBundle(identifier: string) {
  const demoKey = findDemoKey(identifier);
  if (demoKey) return DEMO_DATA[demoKey];
  const decodedRaw = safeDecodeURIComponent(identifier);
  if (decodedRaw === null) return null;
  const decoded = decodedRaw.replace(/^github\.com\//i, "");
  const parts = decoded.split("/").filter(Boolean);
  if (parts.length === 2) {
    const live = await fetchLiveGitHubFallback(parts[0], parts[1]);
    if (live && !live.error) return live;
  }
  return null;
}

async function tryProxy(
  req: NextRequest,
  subPath: string,
  rawBody: string | undefined
): Promise<NextResponse | null> {
  if (!API_ORIGIN) return null;
  if (subPath.includes("..") || subPath.includes("\\")) {
    return errJson(400, "invalid_path", "Invalid API path.", "Provide a valid API endpoint.");
  }
  const url = `${API_ORIGIN.replace(/\/$/, "")}/api/${subPath}${req.nextUrl.search}`;
  try {
    const res = await fetch(url, {
      method: req.method,
      headers: {
        "Content-Type": req.headers.get("content-type") || "application/json",
        "X-Request-ID": req.headers.get("x-request-id") || crypto.randomUUID(),
      },
      body: rawBody,
      redirect: "manual",
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("content-type") || "application/json",
        "X-Request-ID": res.headers.get("x-request-id") || req.headers.get("x-request-id") || crypto.randomUUID(),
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
      const live = await fetchLiveGitHubFallback(parsed.owner, parsed.repo);
      if (live?.error === 404) {
        return errJson(
          404,
          "repository_not_found_or_private",
          `We couldn’t read ${parsed.canonical}. It may be private, renamed or deleted.`,
          "Verify the repository exists on GitHub and is publicly accessible."
        );
      }
      if (live?.error) {
        return errJson(
          503,
          "github_rate_limited",
          "GitHub API rate limit reached for live parsing.",
          "Try one of the example repositories or retry shortly."
        );
      }
      const d = live.detail;
      return NextResponse.json(
        {
          repository_id: d.repository.id,
          snapshot_id: d.snapshot.id,
          job_id: d.snapshot.id,
          canonical_name: d.repository.canonical_name,
          commit_sha: d.snapshot.commit_sha,
          branch: d.snapshot.branch,
          status: d.snapshot.status,
          reused: false,
        },
        { status: 201 }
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
      if (!safeRepositoryPath(fpath)) {
        return errJson(400, "invalid_path", "File path is not permitted.", "Choose a safe repository source file path.");
      }
      const fileObj = bundle.tree.find((f: any) => f.path === fpath);
      if (!fileObj || fileObj.excluded_reason === "secret_file" || fileObj.excluded_reason === "unsafe_path") {
        return errJson(404, "snapshot_not_found", `File "${fpath}" not found.`, "Choose a file from tree.");
      }
      let content: string | null = bundle.file_contents?.[fpath] ?? null;
      if (content === null && bundle.is_live_github_fallback) {
        try {
          const rawUrl = rawRepositoryUrl(bundle.detail.repository.owner, bundle.detail.repository.name, bundle.detail.snapshot.commit_sha, fpath);
          const r = await githubFetch(rawUrl);
          if (r.ok) content = (await readLimitedText(r, 1_000_000)).slice(0, 40_000);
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
      const rawLangs = (bundle.detail.overview?.languages || [])
        .map((l: any) => String(l.language || "").trim())
        .filter((l: string) => l && l.toLowerCase() !== "other");
      const langs = rawLangs.slice(0, 3).join(", ");
      const hubs = entryPoints.slice(0, 3).map((e: any) => e.file).join(", ");
      const summary = `${bundle.detail.repository.name} uses ${langs || "source"} across ${fileMap.size} files. Core logic centers around ${hubs || "its main modules"} with ${archEdges.length} static links.`;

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
        is_live_github_fallback: Boolean(bundle.is_live_github_fallback),
      });
    }

    if (action === "introduction") {
      const repoOwner = bundle.detail.repository.owner;
      const repoName = bundle.detail.repository.name;
      const sha = bundle.detail.snapshot.commit_sha;
      const tree = (bundle.tree || []) as any[];
      const readmeCandidates = ["readme.md", "readme.markdown", "readme.rst", "readme.txt", "readme"];
      const readmeEntry = tree.find(
        (t) => !String(t.path).includes("/") && readmeCandidates.includes(String(t.path).toLowerCase())
      );
      const readmePath: string | null = readmeEntry ? String(readmeEntry.path) : null;

      let readmeText: string | null =
        bundle.readme_text ?? (readmePath ? bundle.file_contents?.[readmePath] ?? null : null);

      const fetchRawFile = async (filePath: string): Promise<string | null> => {
        try {
          if (!safeRepositoryPath(filePath)) return null;
          const url = rawRepositoryUrl(repoOwner, repoName, sha, filePath);
          const resp = await githubFetch(url, { signal: AbortSignal.timeout(4000) });
          if (!resp.ok) return null;
          return await readLimitedText(resp, 60_000);
        } catch {
          return null;
        }
      };

      if (readmeText === null && readmePath) {
        readmeText = await fetchRawFile(readmePath);
        bundle.readme_text = readmeText || "";
      }

      let pkgJsonText: string | null = bundle.file_contents?.["package.json"] ?? null;
      let pyprojectText: string | null = bundle.file_contents?.["pyproject.toml"] ?? null;

      if (!readmeText) {
        if (pkgJsonText === null && tree.some((t) => String(t.path).toLowerCase() === "package.json")) {
          pkgJsonText = await fetchRawFile("package.json");
        }
        if (pyprojectText === null && tree.some((t) => String(t.path).toLowerCase() === "pyproject.toml")) {
          pyprojectText = await fetchRawFile("pyproject.toml");
        }
      }

      const central = bundle.detail.overview?.central_modules || [];
      const entryPoints = central.slice(0, 5).map((m: any) => ({
        file: String(m.path).split("/").pop() || String(m.path),
        path: String(m.path),
        role: String(m.definition || `${m.in_degree} incoming, ${m.out_degree} outgoing connections`),
      }));
      const langs = (bundle.detail.overview?.languages || []).map((l: any) => String(l.language || ""));

      return NextResponse.json(
        buildRepositoryIntroduction({
          owner: repoOwner,
          repoName,
          readmeText,
          readmePath,
          repoDescription: bundle.repo_description || null,
          packageJsonText: pkgJsonText,
          pyprojectText,
          languages: langs,
          parsedFilesCount: bundle.detail.snapshot?.files_parsed || 0,
          entryPoints,
        })
      );
    }

    if (action === "readme") {
      const repoOwner = bundle.detail.repository.owner;
      const repoName = bundle.detail.repository.name;
      const sha = bundle.detail.snapshot.commit_sha;
      const repoUrl = String(
        bundle.detail.repository.url || `https://github.com/${repoOwner}/${repoName}`
      ).replace(/\/+$/, "");
      const tree = (bundle.tree || []) as any[];
      const readmeCandidates = ["readme.md", "readme.markdown", "readme.rst", "readme.txt", "readme"];
      const readmeMaxChars = 100_000;

      let readmeEntry: any = null;
      let bestRank = readmeCandidates.length + 1;
      for (const t of tree) {
        const p = String(t.path || "");
        const lower = p.toLowerCase();
        if (p.includes("/") || p.includes("\\") || !safeRepositoryPath(p)) continue;
        if (t.is_binary || t.excluded_reason) continue;
        const rank = readmeCandidates.indexOf(lower);
        if (rank !== -1 && rank < bestRank) {
          bestRank = rank;
          readmeEntry = t;
        }
      }

      const readmePath: string | null = readmeEntry ? String(readmeEntry.path) : null;
      let rawContent: string | null =
        readmePath !== null
          ? bundle.readme_text ?? bundle.file_contents?.[readmePath] ?? null
          : null;
      let truncated = false;

      if (rawContent === null && readmePath) {
        try {
          const url = rawRepositoryUrl(repoOwner, repoName, sha, readmePath);
          const resp = await githubFetch(url, { signal: AbortSignal.timeout(5000) });
          if (resp.ok) {
            rawContent = await readLimitedText(resp, 1_000_000);
          }
        } catch {
          rawContent = null;
        }
      }

      if (!readmePath || !rawContent || !rawContent.trim()) {
        return NextResponse.json({
          repository_name: `${repoOwner}/${repoName}`,
          commit_sha: sha,
          readme_path: null,
          content: null,
          source_url: null,
          truncated: false,
        });
      }

      if (rawContent.length > readmeMaxChars) {
        truncated = true;
        rawContent = rawContent.slice(0, readmeMaxChars);
      }

      const cleanedContent = stripUnsafeHtml(rawContent);
      return NextResponse.json({
        repository_name: `${repoOwner}/${repoName}`,
        commit_sha: sha,
        readme_path: readmePath,
        content: cleanedContent,
        source_url: `${repoUrl}/blob/${sha}/${readmePath}`,
        truncated,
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
        // The fallback has no commit-to-file mapping, so it cannot attribute commits to this target.
        recent_commits: [],
        unresolved_edges: unresolved,
        suggested_manual_checks: [
          `Inspect ${direct.length} direct static dependant(s) found for ${target}.`,
          unresolved.length > 0
            ? `Manually review ${unresolved.length} unresolved dynamic edge(s).`
            : "Verify any runtime reflection or dynamic entrypoints manually.",
        ],
        limited_data: Boolean(bundle.is_live_github_fallback),
        caveat: bundle.is_live_github_fallback
          ? "Fallback mode only resolves file-level static imports; symbol and test tracing requires the Python backend."
          : null,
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
