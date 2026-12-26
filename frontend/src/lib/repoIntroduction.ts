export type IntroductionSourceType =
  | "readme"
  | "ai_generated_summary"
  | "insufficient_evidence";

export interface EntryPointSummary {
  file: string;
  path: string;
  role: string;
}

export interface RepositoryIntroduction {
  repository_name: string;
  short_description: string;
  purpose: string;
  main_functionality: string[];
  entry_points: EntryPointSummary[];
  source_type: IntroductionSourceType;
  source_label: string;
  readme_path: string | null;
  notice: string | null;
}

export interface RepositoryReadmeResponse {
  repository_name: string;
  commit_sha: string;
  readme_path: string | null;
  content: string | null;
  source_url: string | null;
  truncated: boolean;
}

export type MarkdownBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; language: string | null; code: string }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "blockquote"; text: string }
  | { kind: "hr" };

export type SafeInlineToken =
  | { kind: "text"; value: string }
  | { kind: "code"; value: string }
  | { kind: "bold"; value: string }
  | { kind: "italic"; value: string }
  | { kind: "link"; label: string; href: string };

const SKIP_HEADINGS = [
  "installation",
  "install",
  "setup",
  "getting started",
  "quick start",
  "contributing",
  "license",
  "changelog",
  "acknowledgements",
  "acknowledgments",
  "sponsors",
  "table of contents",
];

/**
 * Validate that a URL is strictly http:// or https:// and not javascript:/data:/vbscript:.
 */
export function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strip HTML comments, tags, and unsafe schemes so untrusted repository content
 * can never execute as HTML or script.
 */
export function stripUnsafeHtml(input: string): string {
  return input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, "");
}

function cleanInlineMarkdown(text: string): string {
  const noHtml = stripUnsafeHtml(text);
  // Remove markdown images ![alt](url)
  const noImages = noHtml.replace(/!\[([^\]]*)\]\([^)]*\)/g, "");
  // Keep safe links, strip unsafe ones to plain label
  const safeLinks = noImages.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
    const cleanLabel = String(label || "").trim();
    const safe = sanitizeExternalUrl(String(url || ""));
    return safe ? `[${cleanLabel}](${safe})` : cleanLabel;
  });
  return safeLinks.replace(/\s+/g, " ").trim();
}

/**
 * Tokenize a single line of untrusted Markdown into safe inline React-renderable tokens.
 * Never outputs raw HTML.
 */
export function tokenizeSafeMarkdown(input: string): SafeInlineToken[] {
  const cleaned = stripUnsafeHtml(input).replace(/!\[([^\]]*)\]\([^)]*\)/g, (_m, alt: string) =>
    alt ? alt.trim() : ""
  );
  const tokens: SafeInlineToken[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;

  for (const match of cleaned.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ kind: "text", value: cleaned.slice(lastIndex, idx) });
    }
    const raw = match[0];
    if (raw.startsWith("`") && raw.endsWith("`")) {
      tokens.push({ kind: "code", value: raw.slice(1, -1) });
    } else if (raw.startsWith("**") && raw.endsWith("**")) {
      tokens.push({ kind: "bold", value: raw.slice(2, -2) });
    } else if (raw.startsWith("*") && raw.endsWith("*")) {
      tokens.push({ kind: "italic", value: raw.slice(1, -1) });
    } else if (raw.startsWith("[")) {
      const m = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const safeHref = sanitizeExternalUrl(m[2]);
        if (safeHref) {
          tokens.push({ kind: "link", label: m[1], href: safeHref });
        } else {
          tokens.push({ kind: "text", value: m[1] });
        }
      } else {
        tokens.push({ kind: "text", value: raw });
      }
    }
    lastIndex = idx + raw.length;
  }

  if (lastIndex < cleaned.length) {
    tokens.push({ kind: "text", value: cleaned.slice(lastIndex) });
  }
  return tokens;
}

export function condenseReadme(params: {
  owner: string;
  repoName: string;
  readmeText: string;
  readmePath: string;
  entryPoints: EntryPointSummary[];
}): RepositoryIntroduction | null {
  const raw = params.readmeText.replace(/<!--[\s\S]*?-->/g, "");
  const lines = raw.split(/\r?\n/);

  const paragraphs: string[] = [];
  const bullets: string[] = [];
  let currentPara: string[] = [];
  let inCodeFence = false;
  let skipSection = false;

  const flushPara = () => {
    if (currentPara.length > 0) {
      const joined = cleanInlineMarkdown(currentPara.join(" "));
      currentPara = [];
      if (joined.length >= 15) {
        paragraphs.push(joined);
      }
    }
  };

  for (const rawLine of lines.slice(0, 300)) {
    const stripped = rawLine.trim();
    if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
      inCodeFence = !inCodeFence;
      flushPara();
      continue;
    }
    if (inCodeFence) continue;
    if (!stripped) {
      flushPara();
      continue;
    }
    if (
      /^\s*(?:!\[[^\]]*\]\([^)]*\)|\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\))\s*$/.test(stripped) ||
      stripped.startsWith("<")
    ) {
      continue;
    }
    if (/^[-=*_]{3,}$/.test(stripped)) {
      flushPara();
      continue;
    }

    const headingMatch = stripped.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      flushPara();
      const headingText = cleanInlineMarkdown(headingMatch[1]).toLowerCase();
      skipSection = SKIP_HEADINGS.some((h) => headingText.includes(h));
      continue;
    }

    if (skipSection) continue;

    const bulletMatch = stripped.match(/^\s*(?:[-*+]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      flushPara();
      const item = cleanInlineMarkdown(bulletMatch[1]);
      if (item.length >= 8 && bullets.length < 5) {
        bullets.push(item.slice(0, 220));
      }
      continue;
    }

    const cleanedLine = cleanInlineMarkdown(stripped);
    if (cleanedLine) {
      currentPara.push(cleanedLine);
    }
  }

  flushPara();

  if (paragraphs.length === 0 && bullets.length === 0) {
    return null;
  }

  const shortDescription = (paragraphs[0] || bullets[0]).slice(0, 280);
  const purpose = (paragraphs[1] || paragraphs[0] || "").slice(0, 380);

  return {
    repository_name: `${params.owner}/${params.repoName}`,
    short_description: shortDescription,
    purpose,
    main_functionality: bullets.slice(0, 4),
    entry_points: params.entryPoints.slice(0, 5),
    source_type: "readme",
    source_label: "From repository README",
    readme_path: params.readmePath,
    notice: null,
  };
}

export function buildRepositoryIntroduction(params: {
  owner: string;
  repoName: string;
  readmeText?: string | null;
  readmePath?: string | null;
  repoDescription?: string | null;
  packageJsonText?: string | null;
  pyprojectText?: string | null;
  languages?: string[];
  parsedFilesCount?: number;
  entryPoints?: EntryPointSummary[];
}): RepositoryIntroduction {
  const entryPoints = (params.entryPoints || []).slice(0, 5);

  if (params.readmeText && params.readmeText.trim()) {
    const condensed = condenseReadme({
      owner: params.owner,
      repoName: params.repoName,
      readmeText: params.readmeText,
      readmePath: params.readmePath || "README.md",
      entryPoints,
    });
    if (condensed) return condensed;
  }

  let manifestDesc = cleanInlineMarkdown(params.repoDescription || "");
  const manifestFacts: string[] = [];

  if (params.packageJsonText) {
    try {
      const pkg = JSON.parse(params.packageJsonText) as Record<string, unknown>;
      if (!manifestDesc && typeof pkg.description === "string" && pkg.description.trim()) {
        manifestDesc = cleanInlineMarkdown(pkg.description.trim());
      }
      if (typeof pkg.main === "string" && pkg.main.trim()) {
        manifestFacts.push(`Package entry point declared in \`package.json\`: \`${pkg.main.trim()}\`.`);
      }
      if (pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts)) {
        const scriptNames = Object.keys(pkg.scripts).slice(0, 5);
        if (scriptNames.length > 0) {
          manifestFacts.push(
            `Defines package scripts: ${scriptNames.map((s) => `\`${s}\``).join(", ")}.`
          );
        }
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  if (!manifestDesc && params.pyprojectText) {
    const m = params.pyprojectText.match(/^description\s*=\s*["']([^"']+)["']/m);
    if (m) {
      manifestDesc = cleanInlineMarkdown(m[1].trim());
    }
  }

  const langs = (params.languages || []).filter((l) => l && l.toLowerCase() !== "other").slice(0, 3);
  const parsedCount = params.parsedFilesCount || 0;

  if (manifestDesc || (parsedCount >= 2 && entryPoints.length > 0)) {
    const shortDescription =
      manifestDesc ||
      `${params.repoName} is a ${langs.join(", ") || "source"} repository with ${parsedCount} indexed files.`;
    const purpose =
      `Based on verified repository metadata and ${parsedCount} indexed source files` +
      (langs.length > 0 ? ` (${langs.join(", ")})` : "") +
      (entryPoints.length > 0 ? `, core modules center around \`${entryPoints[0].path}\`.` : ".");

    return {
      repository_name: `${params.owner}/${params.repoName}`,
      short_description: shortDescription.slice(0, 280),
      purpose: purpose.slice(0, 380),
      main_functionality: manifestFacts.slice(0, 4),
      entry_points: entryPoints,
      source_type: "ai_generated_summary",
      source_label: "AI-generated summary",
      readme_path: null,
      notice:
        "No README was found; this summary was generated strictly from verified repository metadata and indexed source structure.",
    };
  }

  return {
    repository_name: `${params.owner}/${params.repoName}`,
    short_description: "The repository purpose could not be determined reliably.",
    purpose:
      "No README was found, and the available repository metadata and source files do not contain enough verified evidence to summarize what this project does.",
    main_functionality: [],
    entry_points: entryPoints,
    source_type: "insufficient_evidence",
    source_label: "Insufficient evidence",
    readme_path: null,
    notice: null,
  };
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => stripUnsafeHtml(cell).trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

/**
 * Parse untrusted Markdown into safe block-level AST nodes for React rendering.
 * Strips raw HTML comments/tags/scripts and never produces raw HTML strings.
 */
export function parseSafeMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const sanitized = markdown
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");

  const lines = sanitized.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fenceMatch = trimmed.match(/^(```|~~~)\s*([a-zA-Z0-9_+-]*)/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const language = fenceMatch[2] ? fenceMatch[2].toLowerCase() : null;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ kind: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Pure HTML line (e.g. <p align="center">, <img ...>, </div>)
    if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
      const stripped = stripUnsafeHtml(trimmed).trim();
      if (stripped) {
        blocks.push({ kind: "paragraph", text: stripped });
      }
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    // Headings (#, ##, ### ... ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length, 3) as 1 | 2 | 3;
      const text = stripUnsafeHtml(headingMatch[2]).trim();
      if (text) {
        blocks.push({ kind: "heading", level, text });
      }
      i += 1;
      continue;
    }

    // GFM Table: header row + separator row
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes("|")) break;
        rows.push(splitTableRow(rowLine));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        const content = stripUnsafeHtml(lines[i].trim().replace(/^>\s?/, "")).trim();
        if (content) quoteLines.push(content);
        i += 1;
      }
      if (quoteLines.length > 0) {
        blocks.push({ kind: "blockquote", text: quoteLines.join(" ") });
      }
      continue;
    }

    // Unordered or ordered list
    const ulMatch = rawLine.match(/^\s*[-*+]\s+(.+)$/);
    const olMatch = rawLine.match(/^\s*\d+\.\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      while (i < lines.length) {
        const line = lines[i];
        const match = ordered
          ? line.match(/^\s*\d+\.\s+(.+)$/)
          : line.match(/^\s*[-*+]\s+(.+)$/);
        if (!match) break;
        const cleanedItem = stripUnsafeHtml(match[1]).trim();
        if (cleanedItem) items.push(cleanedItem);
        i += 1;
      }
      if (items.length > 0) {
        blocks.push({ kind: "list", ordered, items });
      }
      continue;
    }

    // Paragraph (consume contiguous non-block lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const l = lines[i];
      const t = l.trim();
      if (
        !t ||
        /^(```|~~~)/.test(t) ||
        /^#{1,6}\s+/.test(t) ||
        /^([-*_])\1{2,}$/.test(t) ||
        t.startsWith(">") ||
        /^\s*(?:[-*+]|\d+\.)\s+/.test(l) ||
        (t.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      const cleaned = stripUnsafeHtml(t).trim();
      if (cleaned) paraLines.push(cleaned);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: "paragraph", text: paraLines.join(" ") });
    }
  }

  return blocks;
}

/**
 * Build a concise 60-100 word editorial summary grounded strictly in the
 * repository introduction payload.
 */
export function buildEditorialSummary(intro: RepositoryIntroduction): string {
  const parts: string[] = [];
  if (intro.short_description) {
    parts.push(intro.short_description.trim());
  }
  if (
    intro.purpose &&
    intro.purpose.trim() &&
    intro.purpose.trim() !== intro.short_description.trim()
  ) {
    parts.push(intro.purpose.trim());
  }

  let combined = parts.join(" ").replace(/\s+/g, " ").trim();
  let words = combined ? combined.split(" ") : [];

  if (words.length < 60 && intro.main_functionality.length > 0) {
    for (const item of intro.main_functionality) {
      const cleanItem = item.trim().replace(/[.;]+$/, "");
      if (!cleanItem) continue;
      const next = `${combined} ${cleanItem}.`.trim();
      const nextWords = next.split(/\s+/);
      combined = next;
      words = nextWords;
      if (words.length >= 75) break;
    }
  }

  if (words.length > 100) {
    const sliced = words.slice(0, 96).join(" ").replace(/[,;:\s]+$/, "");
    return /[.!?]$/.test(sliced) ? sliced : `${sliced}…`;
  }

  return combined;
}
