/** Central path contract for Engram-owned workspace state. */
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const DEFAULT_ENGRAM_STATE_DIR = ".engram";

export function stateDirFromEnv(): string | undefined {
  return process.env.ENGRAM_STATE_DIR?.trim() || undefined;
}

/** Project configuration files, in discovery order. */
export const projectConfigNames = [
  "engram.yaml", "engram.yml",
  join(DEFAULT_ENGRAM_STATE_DIR, "config.yaml"),
  join(DEFAULT_ENGRAM_STATE_DIR, "config.yml"),
] as const;

/** Backup and journal directories left by the 0.37.0 `engram migrate-state` command. */
export function isMigrationDirectory(name: string): boolean {
  return name.startsWith(".engram-migration-");
}

/** The workspace that owns a path addressed through its state directory. */
export function stateWorkspaceForPath(path: string): string | undefined {
  for (let dir = resolve(path); dirname(dir) !== dir; dir = dirname(dir)) {
    if (basename(dir) === DEFAULT_ENGRAM_STATE_DIR) return dirname(dir);
  }
  return undefined;
}

export interface EngramPathOptions {
  /** Workspace root. Defaults to the current process directory. */
  root?: string;
  /** State directory relative to root, or absolute. Defaults to ENGRAM_STATE_DIR or .engram. */
  stateDir?: string;
}

export interface EngramScratchPaths {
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

export interface EngramProfilePaths {
  dir: string;
  projectConfig: string;
  ontologyProfile: string;
  state: string;
  registriesDir: string;
  registryExtraction: string;
  semanticDetection: string;
  dataprepReport: string;
}

export interface EngramImageDataprepPaths {
  dir: string;
  manifest: string;
  captionsDir: string;
  routingDir: string;
  batchDir: string;
  importsDir: string;
  assistantInstructions: string;
}

export interface EngramOntologyOutputPaths {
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

export interface EngramPaths {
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
  profile: EngramProfilePaths;
  imageDataprep: EngramImageDataprepPaths;
  ontologyOutput: EngramOntologyOutputPaths;
  scratch: EngramScratchPaths;
}

function statePath(root: string, stateDir: string): string {
  return resolve(root, stateDir);
}

export function resolveEngramPaths(options: EngramPathOptions = {}): EngramPaths {
  const root = resolve(options.root ?? ".");
  const stateDir = statePath(root, options.stateDir ?? stateDirFromEnv() ?? DEFAULT_ENGRAM_STATE_DIR);
  const profileDir = join(stateDir, "profile");
  const imageDataprepDir = join(stateDir, "image-dataprep");
  const ontologyOutputDir = join(stateDir, "ontology");

  const scratch: EngramScratchPaths = {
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
  };
}

export function defaultGraphPath(root?: string): string {
  return resolveEngramPaths({ root }).graph;
}

/** Resolve an explicit graph path or the current workspace default. */
export function resolveGraphInputPath(graphPath?: string, root = "."): string {
  return graphPath ? resolve(graphPath) : defaultGraphPath(root);
}

export function defaultManifestPath(root?: string): string {
  return resolveEngramPaths({ root }).manifest;
}

export function defaultTranscriptsDir(root?: string): string {
  return resolveEngramPaths({ root }).transcriptsDir;
}

export type WorktreeStateKind = "engram" | null;

export function detectWorktreeStateKind(root: string): WorktreeStateKind {
  return hasEngramState(root) ? "engram" : null;
}

/** Read-only state directory recognition for the live-signal path. Never writes. */
export function hasEngramState(root: string): boolean {
  return existsSync(resolveEngramPaths({ root }).stateDir);
}
