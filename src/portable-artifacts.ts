import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type Graph from "graphology";

import type { DetectionResult, Extraction } from "./types.js";
import { prepareFreshExtraction } from "./graph.js";
import { safeGitRevParse } from "./git.js";

export type PortablePathIssueKind =
  | "absolute_path"
  | "escaped_root_path";

export interface PortablePathIssue {
  path: string;
  jsonPath?: string;
  value: string;
  kind: PortablePathIssueKind;
}

export interface PortableCheckResult {
  ok: boolean;
  checkedFiles: string[];
  ignoredLocalFiles: string[];
  issues: PortablePathIssue[];
}

const LOCAL_LIFECYCLE_FILES = new Set([
  "branch.json",
  "worktree.json",
  "needs_update",
  "store-state.json",
]);

const LOCAL_LIFECYCLE_PREFIXES = [
  ".engram_",
  ".hook-rebuild-",
  "cache/",
  "converted/",
  "memory/",
  "profile/",
  "scratch/",
  "transcripts/",
  "uat/",
];

const LOCAL_LIFECYCLE_PATTERNS = [
  /^\d{4}-\d{2}-\d{2}\//,
];

const TEXT_ARTIFACT_EXTENSIONS = new Set([
  ".json",
  ".md",
  ".html",
  ".htm",
  ".svg",
  ".graphml",
  ".txt",
]);

const EMBEDDED_PATH_PATTERN =
  /(^|[\s("'`:=])((?:\/(?:[A-Za-z0-9._-]+)[^\s"'`<>)\]]*)|(?:[A-Za-z]:[\\/][^\s"'`<>)\]]*)|(?:\.\.\/[^\s"'`<>)\]]*))/g;

const COMMON_POSIX_LOCAL_PATH_PREFIXES = [
  "/home/",
  "/Users/",
  "/tmp/",
  "/private/",
  "/var/",
  "/opt/",
  "/mnt/",
  "/Volumes/",
  "/workspaces/",
  "/builds/",
  "/repo/",
  "/app/",
];

function isWindowsAbsolutePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

function hasSchemePrefix(value: string, offset: number): boolean {
  const prefix = value.slice(Math.max(0, offset - 12), offset);
  return /[A-Za-z][A-Za-z0-9+.-]:$/.test(prefix);
}

function portablePath(path: string): string {
  return path.replace(/\\/g, "/");
}

function stripLeadingDotSlash(value: string): string {
  return value.replace(/^(?:\.\/)+/, "");
}

export function toProjectRelativePath(root: string, filePath: string): string {
  if (!filePath) return filePath;

  const rootResolved = resolve(root);
  const normalized = portablePath(filePath);
  if (isAbsolute(filePath) || isWindowsAbsolutePath(filePath)) {
    return stripLeadingDotSlash(portablePath(relative(rootResolved, resolve(filePath))));
  }

  return stripLeadingDotSlash(portablePath(normalized));
}

export function projectRootLabel(root: string): string {
  const rel = relative(process.cwd(), resolve(root));
  if (!rel) return ".";
  if (!rel.startsWith("..")) return portablePath(rel);
  return basename(root);
}

function normalizeMaybePath(root: string, value: string | undefined): string | undefined {
  if (!value) return value;
  return toProjectRelativePath(root, value);
}

function normalizeScopePath(root: string, value: string | undefined): string | undefined {
  if (!value) return value;
  const relativePath = toProjectRelativePath(root, value);
  return relativePath.length > 0 ? relativePath : ".";
}

/** Compatibility alias for fresh-only portability; captured edges pass through. */
export function makeExtractionPortablePrepared(extraction: Extraction, root: string): Extraction {
  return makeExtractionPortable(extraction, root);
}

export function makeExtractionPortable(extraction: Extraction, root: string): Extraction {
  return {
    ...extraction,
    nodes: extraction.nodes.map((node) => ({
      ...node,
      source_file: normalizeMaybePath(root, node.source_file) ?? node.source_file,
    })),
    edges: prepareFreshExtraction(extraction, { root }).edges,
    hyperedges: (extraction.hyperedges ?? []).map((hyperedge) => ({
      ...hyperedge,
      source_file: normalizeMaybePath(root, hyperedge.source_file) ?? hyperedge.source_file,
    })),
  };
}

function normalizeFileMap(root: string, files?: Record<string, string[]>): Record<string, string[]> {
  const normalized: Record<string, string[]> = {};
  for (const [kind, values] of Object.entries(files ?? {})) {
    normalized[kind] = values.map((value) => toProjectRelativePath(root, value));
  }
  return normalized;
}

export function makeDetectionPortable(
  detection: DetectionResult,
  root: string,
): DetectionResult {
  return {
    ...detection,
    engramignore_patterns: detection.engramignore_patterns ?? 0,
    files: normalizeFileMap(root, detection.files),
    skipped_sensitive: detection.skipped_sensitive.map((value) => toProjectRelativePath(root, value)),
    ...(detection.new_files ? { new_files: normalizeFileMap(root, detection.new_files) } : {}),
    ...(detection.unchanged_files ? { unchanged_files: normalizeFileMap(root, detection.unchanged_files) } : {}),
    ...(detection.deleted_files ? { deleted_files: detection.deleted_files.map((value) => toProjectRelativePath(root, value)) } : {}),
    ...(detection.scope
      ? {
        scope: {
          ...detection.scope,
          root: normalizeScopePath(root, detection.scope.root) ?? detection.scope.root,
          ...(detection.scope.git_root
            ? { git_root: normalizeScopePath(root, detection.scope.git_root) }
            : {}),
        },
      }
      : {}),
  };
}

export function makeGraphPortable<T extends Graph>(graph: T, root: string): T {
  graph.forEachNode((nodeId, attrs) => {
    if (typeof attrs.source_file === "string") {
      graph.setNodeAttribute(nodeId, "source_file", toProjectRelativePath(root, attrs.source_file));
    }
  });
  // Edge locators derive from verbatim observations; only fresh emissions are
  // prepared. Stored edges remain unchanged across every persisting caller.
  const hyperedges = graph.getAttribute("hyperedges");
  if (Array.isArray(hyperedges)) {
    graph.setAttribute(
      "hyperedges",
      hyperedges.map((hyperedge) => {
        if (!hyperedge || typeof hyperedge !== "object") return hyperedge;
        const sourceFile = (hyperedge as { source_file?: unknown }).source_file;
        if (typeof sourceFile !== "string") return hyperedge;
        return {
          ...hyperedge,
          source_file: toProjectRelativePath(root, sourceFile),
        };
      }),
    );
  }
  return graph;
}

/** Inspection-only copy. Never persist this projection as the lossless record. */
export function projectGraphForPortableInspection(raw: Record<string, unknown>, root: string): Record<string, unknown> {
  const project = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(project);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
      key === "source_file" && typeof item === "string" ? toProjectRelativePath(root, item) : project(item),
    ]));
  };
  const rows = raw.links ?? raw.edges;
  if (!Array.isArray(rows)) return raw;
  return { ...raw, [Array.isArray(raw.links) ? "links" : "edges"]: rows.map(row =>
    row && Array.isArray(row.evidence_observations) && row.evidence_observations.length ? project(row) : row,
  ) };
}

function isIgnoredLocalArtifact(relativePath: string): boolean {
  return (
    LOCAL_LIFECYCLE_FILES.has(relativePath) ||
    LOCAL_LIFECYCLE_PREFIXES.some((prefix) => relativePath.startsWith(prefix)) ||
    LOCAL_LIFECYCLE_PATTERNS.some((pattern) => pattern.test(relativePath))
  );
}

function shouldScanFile(relativePath: string): boolean {
  if (isIgnoredLocalArtifact(relativePath)) return false;
  if (relativePath === "GRAPH_REPORT.md" || relativePath === "graph.json") return true;
  const ext = relativePath.includes(".") ? relativePath.slice(relativePath.lastIndexOf(".")) : "";
  return TEXT_ARTIFACT_EXTENSIONS.has(ext);
}

function isLikelyLocalAbsolutePath(value: string): boolean {
  const normalized = portablePath(value);
  if (!normalized.startsWith("/") || normalized.startsWith("//")) return false;
  if (COMMON_POSIX_LOCAL_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }
  return existsSync(value);
}

function pathIssueKind(
  value: string,
  escapesRoot: (path: string) => boolean,
  options: { embeddedText?: boolean } = {},
): PortablePathIssueKind | null {
  if (isAbsolute(value) || isWindowsAbsolutePath(value)) {
    if (options.embeddedText && !isWindowsAbsolutePath(value) && !isLikelyLocalAbsolutePath(value)) {
      return null;
    }
    return "absolute_path";
  }
  const file = portablePath(value).split("#", 1)[0]!;
  if (!/^[\w+.-]+:/.test(file) && file.split("/").includes("..") && escapesRoot(file)) {
    return "escaped_root_path";
  }
  return null;
}

function insideRoot(root: string, path: string): boolean {
  const tail = relative(root, path);
  return tail !== ".." && !tail.startsWith(`..${sep}`) && !isAbsolute(tail);
}

function escapedRepositoryPath(projectRoot: string, gitRoot: string | null, path: string): boolean {
  const limit = gitRoot ?? projectRoot;
  const target = resolve(projectRoot, path);
  if (!insideRoot(limit, target)) return true;
  // Check existing prefixes too, so a symlink cannot make a shared path point outside.
  for (let prefix = target; insideRoot(limit, prefix); prefix = dirname(prefix)) {
    try {
      return !insideRoot(limit, realpathSync(prefix));
    } catch {
      if (prefix === limit) break;
    }
  }
  return true;
}

function collectStringIssues(
  value: string,
  path: string,
  jsonPath: string | undefined,
  issues: PortablePathIssue[],
  escapesRoot: (path: string) => boolean,
  options: { direct?: boolean; embeddedText?: boolean } = {},
): void {
  if (options.direct !== false) {
    const directKind = pathIssueKind(value, escapesRoot);
    if (directKind) {
      issues.push({ path, jsonPath, value, kind: directKind });
      return;
    }
  }

  for (const match of value.matchAll(EMBEDDED_PATH_PATTERN)) {
    const candidate = match[2] ?? "";
    if (!candidate || hasSchemePrefix(value, match.index + (match[1]?.length ?? 0))) continue;
    const kind = pathIssueKind(candidate, escapesRoot, { embeddedText: options.embeddedText });
    if (kind) {
      issues.push({ path, jsonPath, value: candidate, kind });
    }
  }
}

function collectJsonIssues(
  value: unknown,
  path: string,
  jsonPath: string,
  issues: PortablePathIssue[],
  escapesRoot: (path: string) => boolean,
): void {
  if (typeof value === "string") {
    collectStringIssues(value, path, jsonPath, issues, escapesRoot);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectJsonIssues(item, path, `${jsonPath}[${index}]`, issues, escapesRoot));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      collectStringIssues(key, path, jsonPath === "$" ? "$.<key>" : `${jsonPath}.<key>`, issues, escapesRoot);
      collectJsonIssues(item, path, jsonPath === "$" ? `$.${key}` : `${jsonPath}.${key}`, issues, escapesRoot);
    }
  }
}

function collectTextIssues(content: string, path: string, issues: PortablePathIssue[], escapesRoot: (path: string) => boolean): void {
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    collectStringIssues(lines[index] ?? "", path, `line:${index + 1}`, issues, escapesRoot, {
      direct: false,
      embeddedText: true,
    });
  }
}

function walkFiles(root: string, dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolutePath = resolve(dir, entry.name);
    const relativePath = portablePath(relative(root, absolutePath));
    if (entry.isDirectory()) {
      walkFiles(root, absolutePath, out);
      continue;
    }
    if (entry.isFile()) out.push(relativePath);
  }
}

export function scanPortableEngramArtifacts(stateDir: string = ".engram"): PortableCheckResult {
  const root = resolve(stateDir);
  const checkedFiles: string[] = [];
  const ignoredLocalFiles: string[] = [];
  const issues: PortablePathIssue[] = [];

  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return {
      ok: false,
      checkedFiles,
      ignoredLocalFiles,
      issues: [{ path: portablePath(stateDir), value: portablePath(stateDir), kind: "absolute_path" }],
    };
  }

  const files: string[] = [];
  const projectRoot = realpathSync(dirname(root));
  const reportedGitRoot = safeGitRevParse(projectRoot, ["--show-toplevel"]);
  const gitRoot = reportedGitRoot ? realpathSync(reportedGitRoot) : null;
  const escapesRoot = (path: string) => escapedRepositoryPath(projectRoot, gitRoot, path);
  walkFiles(root, root, files);
  for (const relativePath of files.sort()) {
    if (isIgnoredLocalArtifact(relativePath)) {
      ignoredLocalFiles.push(relativePath);
      continue;
    }
    if (!shouldScanFile(relativePath)) continue;
    const absolutePath = resolve(root, relativePath);
    const content = readFileSync(absolutePath, "utf-8");
    checkedFiles.push(relativePath);
    if (relativePath.endsWith(".json")) {
      try {
        const parsed = JSON.parse(content);
        // V2 retains verbatim edge provenance; inspect a copy of its locators.
        const inspected = relativePath === "graph.json" && parsed?.graph_format === "engram-graph/2"
          ? projectGraphForPortableInspection(parsed, projectRoot) : parsed;
        collectJsonIssues(inspected, relativePath, "$", issues, escapesRoot);
      } catch {
        collectTextIssues(content, relativePath, issues, escapesRoot);
      }
    } else {
      collectTextIssues(content, relativePath, issues, escapesRoot);
    }
  }

  return {
    ok: issues.length === 0,
    checkedFiles,
    ignoredLocalFiles,
    issues,
  };
}
