/**
 * Central path contract for Engram-owned workspace state.
 *
 * The public default is `.engram/`. Legacy `.graphify/` and `graphify-out/`
 * paths are kept as implicit/default read fallbacks for the compat window;
 * new writes always go to `.engram/`.
 */
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const DEFAULT_ENGRAM_STATE_DIR = ".engram";
/** Legacy default state dir (pre-rename product name); read fallback. */
export const DEFAULT_GRAPHIFY_STATE_DIR = ".graphify";
export const LEGACY_GRAPHIFY_STATE_DIR = "graphify-out";
export const NEXT_GRAPHIFY_STATE_DIR = DEFAULT_GRAPHIFY_STATE_DIR;
/** All known state dir names: new default first, then legacy fallbacks. */
export const ALL_KNOWN_STATE_DIRS = [
  DEFAULT_ENGRAM_STATE_DIR,
  DEFAULT_GRAPHIFY_STATE_DIR,
  LEGACY_GRAPHIFY_STATE_DIR,
] as const;

const warnedLegacyDirs = new Set<string>();

/** Clear recorded legacy-dir warnings (tests only). */
export function clearPathWarningsForTests(): void {
  warnedLegacyDirs.clear();
}

function warnLegacyStateDir(dir: string): void {
  if (warnedLegacyDirs.has(dir)) return;
  warnedLegacyDirs.add(dir);
  console.warn(
    `[engram] using legacy state dir ${dir}; move it to ${DEFAULT_ENGRAM_STATE_DIR}/ or set ENGRAM_STATE_DIR`,
  );
}

export interface GraphifyPathOptions {
  /** Workspace root. Defaults to the current process directory. */
  root?: string;
  /** State directory relative to root, or absolute. Defaults to .engram. */
  stateDir?: string;
}

export interface GraphifyScratchPaths {
  detect: string;
  detectSemantic: string;
  ast: string;
  cached: string;
  uncached: string;
  semanticNew: string;
  semantic: string;
  extract: string;
  analysis: string;
  labels: string;
  transcripts: string;
  pdfOcr: string;
  incremental: string;
  incrementalSemantic: string;
  oldGraph: string;
  runtime: string;
  node: string;
  runtimeScript: string;
}

export interface GraphifyLegacyRootScratchPaths {
  detect: string;
  extract: string;
  analysis: string;
  labels: string;
  incremental: string;
  oldGraph: string;
}

export interface GraphifyProfilePaths {
  dir: string;
  projectConfig: string;
  ontologyProfile: string;
  state: string;
  registriesDir: string;
  registryExtraction: string;
  semanticDetection: string;
  dataprepReport: string;
}

export interface GraphifyImageDataprepPaths {
  dir: string;
  manifest: string;
  captionsDir: string;
  routingDir: string;
  batchDir: string;
  importsDir: string;
  assistantInstructions: string;
}

export interface GraphifyOntologyOutputPaths {
  dir: string;
  manifest: string;
  nodes: string;
  aliases: string;
  relations: string;
  sources: string;
  occurrences: string;
  validation: string;
  index: string;
  wikiDir: string;
}

export interface GraphifyPaths {
  root: string;
  stateDir: string;
  graph: string;
  report: string;
  /** Static Ontology Studio export directory (the self-contained visual output). */
  studioDir: string;
  flows: string;
  manifest: string;
  scope: string;
  cost: string;
  cacheDir: string;
  transcriptsDir: string;
  downloadsDir: string;
  convertedDir: string;
  memoryDir: string;
  wikiDir: string;
  needsUpdate: string;
  /**
   * Marker written by the fast git-hook rebuild (`hook-rebuild`, LLM-free) to
   * signal that the graph still needs descriptions + salient labels filled in.
   * Cleared by a describe/label-producing run (`update`, default-on). Consumed
   * as a nudge by `check-update`.
   */
  describePending: string;
  profile: GraphifyProfilePaths;
  imageDataprep: GraphifyImageDataprepPaths;
  ontologyOutput: GraphifyOntologyOutputPaths;
  scratch: GraphifyScratchPaths;
  legacyRootScratch: GraphifyLegacyRootScratchPaths;
}

function statePath(root: string, stateDir: string): string {
  return resolve(root, stateDir);
}

export function resolveGraphifyPaths(options: GraphifyPathOptions = {}): GraphifyPaths {
  const root = resolve(options.root ?? ".");
  const stateDir = statePath(root, options.stateDir ?? DEFAULT_ENGRAM_STATE_DIR);
  const profileDir = join(stateDir, "profile");
  const imageDataprepDir = join(stateDir, "image-dataprep");
  const ontologyOutputDir = join(stateDir, "ontology");

  const scratch: GraphifyScratchPaths = {
    detect: join(stateDir, ".engram_detect.json"),
    detectSemantic: join(stateDir, ".engram_detect_semantic.json"),
    ast: join(stateDir, ".engram_ast.json"),
    cached: join(stateDir, ".engram_cached.json"),
    uncached: join(stateDir, ".engram_uncached.txt"),
    semanticNew: join(stateDir, ".engram_semantic_new.json"),
    semantic: join(stateDir, ".engram_semantic.json"),
    extract: join(stateDir, ".engram_extract.json"),
    analysis: join(stateDir, ".engram_analysis.json"),
    labels: join(stateDir, ".engram_labels.json"),
    transcripts: join(stateDir, ".engram_transcripts.json"),
    pdfOcr: join(stateDir, ".engram_pdf_ocr.json"),
    incremental: join(stateDir, ".engram_incremental.json"),
    incrementalSemantic: join(stateDir, ".engram_incremental_semantic.json"),
    oldGraph: join(stateDir, ".engram_old.json"),
    runtime: join(stateDir, ".engram_runtime.json"),
    node: join(stateDir, ".engram_node"),
    runtimeScript: join(stateDir, ".engram_runtime_script"),
  };

  return {
    root,
    stateDir,
    graph: join(stateDir, "graph.json"),
    report: join(stateDir, "GRAPH_REPORT.md"),
    studioDir: join(stateDir, "studio"),
    flows: join(stateDir, "flows.json"),
    manifest: join(stateDir, "manifest.json"),
    scope: join(stateDir, "scope.json"),
    cost: join(stateDir, "cost.json"),
    cacheDir: join(stateDir, "cache"),
    transcriptsDir: join(stateDir, "transcripts"),
    downloadsDir: join(stateDir, "transcripts", "downloads"),
    convertedDir: join(stateDir, "converted"),
    memoryDir: join(stateDir, "memory"),
    wikiDir: join(stateDir, "wiki"),
    needsUpdate: join(stateDir, "needs_update"),
    describePending: join(stateDir, ".engram_describe_pending"),
    profile: {
      dir: profileDir,
      projectConfig: join(profileDir, "project-config.normalized.json"),
      ontologyProfile: join(profileDir, "ontology-profile.normalized.json"),
      state: join(profileDir, "profile-state.json"),
      registriesDir: join(profileDir, "registries"),
      registryExtraction: join(profileDir, "registry-extraction.json"),
      semanticDetection: join(profileDir, "semantic-detection.json"),
      dataprepReport: join(profileDir, "dataprep-report.md"),
    },
    imageDataprep: {
      dir: imageDataprepDir,
      manifest: join(imageDataprepDir, "manifest.json"),
      captionsDir: join(imageDataprepDir, "captions"),
      routingDir: join(imageDataprepDir, "routing"),
      batchDir: join(imageDataprepDir, "batch"),
      importsDir: join(imageDataprepDir, "imports"),
      assistantInstructions: join(imageDataprepDir, "assistant-instructions.md"),
    },
    ontologyOutput: {
      dir: ontologyOutputDir,
      manifest: join(ontologyOutputDir, "manifest.json"),
      nodes: join(ontologyOutputDir, "nodes.json"),
      aliases: join(ontologyOutputDir, "aliases.json"),
      relations: join(ontologyOutputDir, "relations.json"),
      sources: join(ontologyOutputDir, "sources.json"),
      occurrences: join(ontologyOutputDir, "occurrences.json"),
      validation: join(ontologyOutputDir, "validation.json"),
      index: join(ontologyOutputDir, "index.json"),
      wikiDir: join(ontologyOutputDir, "wiki"),
    },
    scratch,
    legacyRootScratch: {
      detect: join(root, ".graphify_detect.json"),
      extract: join(root, ".graphify_extract.json"),
      analysis: join(root, ".graphify_analysis.json"),
      labels: join(root, ".graphify_labels.json"),
      incremental: join(root, ".graphify_incremental.json"),
      oldGraph: join(root, ".graphify_old.json"),
    },
  };
}

export function defaultGraphPath(root?: string): string {
  return resolveGraphifyPaths({ root }).graph;
}

export function legacyGraphPath(root?: string): string {
  return resolveGraphifyPaths({ root, stateDir: LEGACY_GRAPHIFY_STATE_DIR }).graph;
}

/** graph.json under the legacy `.graphify/` default (pre-rename). */
export function graphifyCompatGraphPath(root?: string): string {
  return resolveGraphifyPaths({ root, stateDir: DEFAULT_GRAPHIFY_STATE_DIR }).graph;
}

/** The pre-rename spelling of an Engram working file, in the same directory. */
export function legacyWorkingFilePath(path: string): string {
  return join(dirname(path), basename(path).replace(/^\.engram_/, ".graphify_"));
}

/** Read the current working file first, falling back to its historical basename. */
export function resolveWorkingFileInput(path: string): string {
  if (existsSync(path) || !basename(path).startsWith(".engram_")) return path;
  const legacy = legacyWorkingFilePath(path);
  return existsSync(legacy) ? legacy : path;
}

/**
 * Resolve a graph input path for read operations.
 *
 * Explicit user paths are respected verbatim. Implicit/default reads probe
 * `.engram/` first, then the legacy `.graphify/` and `graphify-out/`
 * locations (warning once per legacy dir hit). New writes go to `.engram/`
 * only — this fallback never writes back.
 */
export function resolveGraphInputPath(graphPath?: string, root?: string): string {
  if (graphPath) return resolve(graphPath);
  const current = defaultGraphPath(root);
  if (existsSync(current)) return current;
  const compat = graphifyCompatGraphPath(root);
  if (existsSync(compat)) {
    warnLegacyStateDir(DEFAULT_GRAPHIFY_STATE_DIR);
    return compat;
  }
  const legacy = legacyGraphPath(root);
  if (existsSync(legacy)) {
    warnLegacyStateDir(LEGACY_GRAPHIFY_STATE_DIR);
    return legacy;
  }
  return current;
}

export function defaultManifestPath(root?: string): string {
  return resolveGraphifyPaths({ root }).manifest;
}

export function defaultTranscriptsDir(root?: string): string {
  return resolveGraphifyPaths({ root }).transcriptsDir;
}

/** Worktree state dir kind, `.engram/` first. Pure existence probe. */
export type WorktreeStateKind = "engram" | "graphify" | "graphify-out" | null;

/**
 * H0 (LIVE §7): recognize engram/legacy state without granting any write
 * permission. Read-only: never creates, warns through, or writes back to any
 * state directory.
 */
export function detectWorktreeStateKind(root: string): WorktreeStateKind {
  const resolved = resolve(root);
  if (existsSync(join(resolved, DEFAULT_ENGRAM_STATE_DIR))) return "engram";
  if (existsSync(join(resolved, DEFAULT_GRAPHIFY_STATE_DIR))) return "graphify";
  if (existsSync(join(resolved, LEGACY_GRAPHIFY_STATE_DIR))) return "graphify-out";
  return null;
}

/** Read-only `.engram/` recognition for the live-signal path. Never writes. */
export function hasEngramState(root: string): boolean {
  return existsSync(join(resolve(root), DEFAULT_ENGRAM_STATE_DIR));
}
