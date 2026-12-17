import type { Bm25Doc } from "../bm25.js";
import { DEFAULT_ALPHA, DEFAULT_LAZY, DEFAULT_MAX_ITERATIONS, DEFAULT_TOLERANCE, personalizedPageRank } from "../ppr.js";
import { fusedSeedVector } from "../query.js";
import type { Closure } from "./closure.js";
import { formatKey, LinkedRefusal, parseKey, WALK_DEFAULTS } from "./index.js";
import type { SearchBinding, SearchBlock } from "./ranking.js";
import { CANDIDATES, createLinkedSeeds, type LinkedSeed, type LinkedSeedOptions } from "./seeds.js";
import { walk, type WalkOptions, type WalkResult, type WalkSource } from "./walk.js";

const NEIGHBORS = 20, PATHS = 8;
const FACTUAL = ["confirmed", "partial", "interpreted", "historical"];
const defaults = { alpha: DEFAULT_ALPHA, lazy: DEFAULT_LAZY, maxIterations: DEFAULT_MAX_ITERATIONS,
  tolerance: DEFAULT_TOLERANCE };

/** Project only admitted assertions. The original predecessor paths stay directed. */
export function rankLinkedWalk(result: WalkResult, seeds: LinkedSeed[]) {
  const vertices = [...result.vertices].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const ids = new Map(vertices.map(({ key }, i) => [key, i]));
  const adjacent = vertices.map(() => new Set<number>());
  for (const { assertion: { source, target } } of result.assertions) {
    const a = ids.get(source)!, b = ids.get(target)!;
    adjacent[a]!.add(b);
    adjacent[b]!.add(a);
  }
  const node_ptr = [0], neighbors: number[] = [];
  for (const row of adjacent) {
    neighbors.push(...[...row].sort((a, b) => a - b));
    node_ptr.push(neighbors.length);
  }
  const csr = { node_ptr, neighbors, edge_weights: neighbors.map(() => 1) };
  const vector = fusedSeedVector(seeds);
  const teleport = new Map(vertices.map(({ key }, i) => [i, vector.get(key) ?? 0]));
  const { scores, ...stats } = personalizedPageRank(csr, vertices.length, teleport, defaults);
  // Stable sort retains the key order on equal scores.
  const ranked = vertices.map((v, i) => ({ ...v, score: scores[i]!, seedRank: seeds[v.seedRank]!.fusedRank }))
    .sort((a, b) => b.score - a.score);
  return { ranked, ppr: { ...defaults, ...stats } };
}

type Selection = Pick<Closure, "roots" | "overlays" | "pins" | "stubs">;
export type EvidenceOptions = LinkedSeedOptions & WalkOptions;
export type LinkedEvidence = Awaited<ReturnType<ReturnType<typeof createLinkedEvidence>>>;

// Capture caller arrays before the lexical read. Walk validates malformed filters.
function copy(values?: readonly string[]) {
  return Array.isArray(values) ? [...values] : values;
}

function entry(key: string) {
  return formatKey({ ...parseKey(key), kind: "entry", localId: "" });
}

/** Bind the verified projection once. A request may only narrow its authorized selection. */
export function createLinkedEvidence(source: WalkSource, selection: Selection,
  blocks: readonly SearchBlock[], binding: (resultKey: string) => SearchBinding,
  document: (subject: string) => Partial<Bm25Doc>) {
  const { snapshot } = source;
  const lock = new Map(selection.pins.map(pin => [
    formatKey({ namespace: pin.namespace, entryId: pin.pin.id, kind: "entry", localId: "" }), pin,
  ]));
  // Stubs can be endpoints but cannot supply assertions, even with a wider incident directory.
  const graph: WalkSource = {
    get snapshot() { return source.snapshot; },
    blocks: key => [...source.blocks(key)].filter(block => lock.has(block.owner)),
    read: (batch, signal) => source.read(batch, signal),
  };
  function project(requested?: readonly string[]) {
    if (requested !== undefined && !Array.isArray(requested)) throw new LinkedRefusal("invalid_input");
    for (const key of requested ?? []) {
      if (parseKey(key).kind !== "entry") throw new LinkedRefusal("invalid_input");
    }
    const allowed = new Set(requested ?? [...lock.keys(), ...selection.stubs]);
    const pins = [...lock].filter(([key]) => allowed.has(key));
    const members = new Set(pins.map(([key]) => key));
    const stubs = selection.stubs.filter(key => allowed.has(key));
    const scope = [...members, ...stubs];
    const roots = selection.roots.filter(key => members.has(key));
    const overlays = selection.overlays.filter(key => members.has(key));
    const active = blocks.filter(block => members.has(block.entryKey));
    const searchableRecords = active.reduce((n, block) => n + (block.shard?.rows.length ?? 0), 0);
    const select = createLinkedSeeds(snapshot, active, key => {
      const { subjectRefs, destinationKey } = binding(key);
      return { destinationKey, subjectRefs: subjectRefs.filter(ref => members.has(entry(ref))) };
    }, document);
    return { select, scope, stubs, searchableRecords, roots, overlays, pins: pins.map(([, pin]) => pin) };
  }
  const full = project();
  return async function rag(question: string, options: EvidenceOptions = {}) {
    if (source.snapshot !== snapshot) throw new LinkedRefusal("stale_snapshot");
    const projection = options?.scope === undefined ? full : project(options.scope);
    const { select, scope, searchableRecords, stubs, roots, overlays, pins } = projection;
    const { direction = "both", signal, hops = WALK_DEFAULTS.hops,
      seeds = WALK_DEFAULTS.seeds, nodes = WALK_DEFAULTS.nodes, edges = WALK_DEFAULTS.edges,
      entries = WALK_DEFAULTS.entries } = options ?? {};
    const predicates = copy(options?.predicates);
    const statuses = copy(options?.statuses);
    const hits = await select(question, options);
    const limits = { hops, seeds, nodes, edges, entries };
    const result = await walk(graph, hits.seeds.map(s => s.nodeId),
      { ...limits, scope, direction, statuses: statuses === undefined ? FACTUAL : statuses, predicates, signal });
    if (result.snapshot !== snapshot) throw new LinkedRefusal("stale_snapshot");
    const { ranked, ppr } = rankLinkedWalk(result, hits.seeds);
    const top = ranked.filter(v => v.distance > 0).slice(0, NEIGHBORS);
    const neighborhood = top.map(({ key, distance, seedRank, score }) => ({ key, distance, seedRank, score }));
    const paths = top.slice(0, PATHS).map(({ key, seedRank, score, path }) => ({
      key, seedRank, score, steps: path.map(step => ({ ...step, ownerPin: lock.get(step.assertion.owner)! })),
    }));
    return {
      schema: "engram_linked_evidence_v1" as const, snapshot, answer: null,
      seeds: hits.seeds, direct: hits.direct, reason: hits.reason, neighborhood, paths,
      provenance: { snapshot, roots: [...roots], overlays: [...overlays], pins: [...pins] },
      ranking: { ...limits, direction, statuses: statuses ?? [...FACTUAL], predicates,
        view: statuses === undefined ? "factual" : "exploratory",
        candidates: CANDIDATES, k: hits.k, neighbors: NEIGHBORS, paths: PATHS, ppr },
      coverage: { searchableRecords, walkableSubjects: result.vertices.filter(v => lock.has(entry(v.key))).length,
        stubs: [...stubs] },
      complete: hits.complete && result.complete, reasons: [...hits.reasons, ...result.reasons],
      warnings: ppr.converged ? [] : ["ppr_not_converged"],
    };
  };
}
