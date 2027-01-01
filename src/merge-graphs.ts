import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type Graph from "graphology";
import { replayRelationGraph } from "./relation-replay.js";

/** Shared keyed graph-copy body used by the production file merger. */
export function mergeGraphEdgesPrepared(target: Graph, source: Graph): void {
  replayRelationGraph(target, source);
}
import { createGraph, isDirectedGraph, loadGraphFromData, serializeGraph } from "./graph.js";
import { compareCodeUnits, deepSortKeys } from "./graph-json-serialization.js";
import { assertGraphJsonFileSize, assertGraphJsonSize } from "./graph-size-guard.js";
import { loadHyperedges, mergeHyperedges, setHyperedges } from "./hyperedges.js";
import type { Hyperedge } from "./hyperedges.js";
import type { RepoKeyRunner } from "./repo-key.js";
import { repoKey } from "./repo-key.js";

export interface MergeGraphsOptions {
  inputs: string[];
  out: string;
  /** Optional runner for git commands, injectable for testing. */
  runner?: RepoKeyRunner;
}

export interface MergeGraphsResult {
  graph: Graph;
  out: string;
  graphCount: number;
  nodeCount: number;
  edgeCount: number;
}

/**
 * Derive a stable repo tag from a graph file path.
 *
 * The tag is computed via `repoKey()` which uses the remote origin URL (preferred)
 * or falls back to a deterministic local key — never just the basename, so two
 * repos with the same directory name cannot collide.
 *
 * If an explicit `tag` override is provided (rétrocompat for callers that build
 * the tag themselves) it is returned as-is.
 */
function repoTagFromGraphPath(
  graphPath: string,
  tag?: string,
  runner?: RepoKeyRunner,
): string {
  if (tag !== undefined) return tag;

  // Walk up from the graph file to the repo root:
  // .engram/graph.json        → repoRoot = dirname(dirname(graphPath))
  // any-other-dir/graph.json  → repoRoot = dirname(graphPath)  (best-effort)
  const parent = dirname(graphPath);
  const repoRoot = basename(parent) === ".engram" ? dirname(parent) : parent;

  try {
    return repoKey(repoRoot, runner);
  } catch {
    return "unknown";
  }
}

function mergedGraphType(graphs: Graph[]): boolean {
  return graphs.some((graph) => isDirectedGraph(graph));
}

function mergeHyperedgesFromGraphs(graphs: Graph[]): Hyperedge[] {
  return graphs.reduce<Hyperedge[]>(
    (acc, graph) => mergeHyperedges(acc, loadHyperedges(graph)),
    [],
  );
}

function compareRegistryDescriptions(left: Record<string, unknown>, right: Record<string, unknown>): number {
  if (left.registry_owned !== right.registry_owned) return left.registry_owned ? 1 : -1;
  return compareCodeUnits(String(left.profile_id ?? ""), String(right.profile_id ?? ""))
    || compareCodeUnits(String(left.profile_hash ?? ""), String(right.profile_hash ?? ""))
    || compareCodeUnits(JSON.stringify(deepSortKeys(left)), JSON.stringify(deepSortKeys(right)));
}

export function mergeGraphsFromFiles(options: MergeGraphsOptions): MergeGraphsResult {
  if (options.inputs.length < 2) {
    throw new Error("merge-graphs requires at least two graph.json inputs");
  }

  const graphs = options.inputs.map((path) => {
    const resolved = resolve(path);
    if (!existsSync(resolved)) {
      throw new Error(`graph file not found: ${resolved}`);
    }
    assertGraphJsonFileSize(resolved, "read");
    const raw = JSON.parse(readFileSync(resolved, "utf-8")) as Record<string, unknown>;
    const graph = loadGraphFromData(raw);
    const repo = repoTagFromGraphPath(resolved, undefined, options.runner);
    graph.forEachNode((nodeId, attrs) => {
      if (attrs.repo === undefined) {
        graph.setNodeAttribute(nodeId, "repo", repo);
      }
    });
    return graph;
  });

  const merged = createGraph(mergedGraphType(graphs));
  const nodes = new Map<string, Record<string, unknown>[]>();
  for (const graph of graphs) {
    graph.forEachNode((id, attrs) => {
      const descriptions = nodes.get(id);
      if (descriptions) descriptions.push(attrs);
      else nodes.set(id, [attrs]);
    });
  }
  for (const [id, descriptions] of nodes) {
    // Legacy inputs use caller precedence. Shared registry rows with explicit
    // ownership replay references first so the owning description wins.
    if (descriptions.length > 1 && descriptions.every((attrs) => typeof attrs.registry_owned === "boolean")) {
      descriptions.sort(compareRegistryDescriptions);
    }
    for (const attrs of descriptions) merged.mergeNode(id, attrs);
  }
  for (const graph of graphs) {
    for (const [key, value] of Object.entries(graph.getAttributes())) {
      if (!merged.hasAttribute(key)) {
        merged.setAttribute(key, value);
      }
    }
    mergeGraphEdgesPrepared(merged, graph);
  }

  const hyperedges = mergeHyperedgesFromGraphs(graphs);
  if (hyperedges.length > 0) {
    setHyperedges(merged, hyperedges);
  }

  const outPath = resolve(options.out);
  mkdirSync(dirname(outPath), { recursive: true });
  const serialized = JSON.stringify(serializeGraph(merged), null, 2);
  assertGraphJsonSize(Buffer.byteLength(serialized, "utf-8"), "write", outPath);
  writeFileSync(outPath, serialized, "utf-8");

  return {
    graph: merged,
    out: outPath,
    graphCount: graphs.length,
    nodeCount: merged.order,
    edgeCount: merged.size,
  };
}
