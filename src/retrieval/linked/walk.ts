import type { AssertionIndex, AssertionVisit } from "./assertions.js";
import type { Incident } from "./closure.js";
import { formatKey, LinkedRefusal, parseKey, validateLimits, WALK_DEFAULTS, type Digest } from "./index.js";

type Block = Pick<Incident, "owner" | "block">;
type Direction = AssertionVisit["traversed"] | "both";
export interface WalkSource {
  readonly snapshot: Digest;
  /** Verified local blocks and cross incidents for this resolved key in one locked snapshot. */
  blocks(key: string): Iterable<Block & Partial<Pick<Incident, "direction">>>;
  /** Only a missing optional block returns undefined. Required and integrity failures reject. */
  read(batch: Block & { keys: readonly string[] }, signal?: AbortSignal): Promise<Pick<AssertionIndex, "neighbors"> | undefined>;
}
export type WalkOptions = Partial<Record<keyof typeof WALK_DEFAULTS, number>> & {
  direction?: Direction; predicates?: readonly string[]; statuses?: readonly string[];
  scope?: readonly string[]; signal?: AbortSignal;
};
export interface WalkVertex {
  key: string; distance: number; seedRank: number; path: AssertionVisit[];
}
type Reason = Exclude<keyof typeof WALK_DEFAULTS, "hops"> | "optional_block";
export interface WalkResult {
  snapshot: Digest; vertices: WalkVertex[]; assertions: AssertionVisit[];
  complete: boolean; partial: boolean; reasons: Reason[];
}

function entry(key: string) {
  return formatKey({ ...parseKey(key), kind: "entry", localId: "" });
}
function compare(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }
type Step = { parent: WalkVertex; visit: AssertionVisit };
function order({ parent: a, visit: x }: Step, { parent: b, visit: y }: Step) {
  return a.seedRank - b.seedRank || compare(a.key, b.key) || compare(x.reached, y.reached) ||
    compare(x.assertion.predicate, y.assertion.predicate) || compare(x.assertion.key, y.assertion.key) ||
    compare(y.traversed, x.traversed);
}

type Batch = Block & { keys: Set<string> };
async function readLayer(source: WalkSource, batches: Batch[], signal?: AbortSignal) {
  let interrupt!: () => void;
  const cancelled = new Promise<[]>(resolve => { interrupt = () => resolve([]); });
  signal?.addEventListener("abort", interrupt, { once: true });
  try {
    const reads = batches.map(async ({ owner, block, keys }) => {
      if (signal?.aborted) throw new LinkedRefusal("cancellation");
      return { owner, keys, index: await source.read({ owner, block, keys: [...keys] }, signal) };
    });
    return await Promise.race([Promise.all(reads), cancelled]);
  } finally { signal?.removeEventListener("abort", interrupt); }
}

function filter(values?: readonly string[]): ReadonlySet<string> | undefined {
  if (values === undefined) return;
  if (!Array.isArray(values) || Array.from(values).some(s => typeof s !== "string"))
    throw new LinkedRefusal("invalid_input");
  return new Set<string>(values);
}

export function neighbors(source: WalkSource, ref: string, options: Omit<WalkOptions, "hops"> = {}) {
  return traverse(source, [ref], options, 1);
}

/** Inputs are resolved, ranked keys. One pin per entry makes canonical keys unique within this walk. */
export function walk(source: WalkSource, refs: readonly string[], options: WalkOptions = {}) {
  return traverse(source, refs, options);
}

/** Validate before an adapter reads the directory used to narrow the walk. */
export function validateWalkInputs(refs: readonly string[], options: WalkOptions, defaultScope?: readonly string[]) {
  validateLimits(options);
  const { direction = "out", signal, scope: requested = defaultScope } = options;
  if (!["out", "in", "both"].includes(direction) || !Array.isArray(refs)) throw new LinkedRefusal("invalid_input");
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw new LinkedRefusal("invalid_input");
  if (signal?.aborted) throw new LinkedRefusal("cancellation");
  const predicates = filter(options.predicates), scope = filter(requested);
  const statuses: ReadonlySet<string | undefined> | undefined = filter(options.statuses);
  for (const key of scope ?? []) {
    if (parseKey(key).kind !== "entry") throw new LinkedRefusal("invalid_input");
  }
  return { direction, signal, predicates, scope, statuses };
}

async function traverse(source: WalkSource, refs: readonly string[], options: WalkOptions, steps?: number): Promise<WalkResult> {
  const { direction, signal, predicates, scope, statuses } = validateWalkInputs(refs, options);
  const { hops = WALK_DEFAULTS.hops, seeds = WALK_DEFAULTS.seeds, nodes = WALK_DEFAULTS.nodes,
    edges = WALK_DEFAULTS.edges, entries = WALK_DEFAULTS.entries } = options;
  const allowed = (owner: string) => !scope || scope.has(owner);
  const visited = new Map<string, WalkVertex>(), emitted = new Map<string, AssertionVisit>();
  const used = new Set<string>(), reasons = new Set<Reason>();
  let frontier: WalkVertex[] = [];

  function cut(reason: Reason) { reasons.add(reason); }
  function admit(key: string, seedRank: number, step?: Step) {
    const endpoint = entry(key);
    if (!allowed(endpoint)) return;
    const seen = visited.has(key);
    if (step ? emitted.has(step.visit.assertion.key) : seen) return;
    if (!step && visited.size >= seeds) return cut("seeds");
    if (step && emitted.size >= edges) return cut("edges");
    if (!seen && visited.size >= nodes) return cut("nodes");
    const owner = step ? step.visit.assertion.owner : endpoint;
    const cost = Number(!used.has(endpoint)) + Number(owner !== endpoint && !used.has(owner));
    if (used.size + cost > entries) return cut("entries");
    used.add(endpoint).add(owner);
    if (step) emitted.set(step.visit.assertion.key, step.visit);
    if (!seen) {
      const path = step ? [...step.parent.path, step.visit] : [];
      const vertex = { key, distance: path.length, seedRank, path };
      visited.set(key, vertex);
      frontier.push(vertex);
    }
  }

  for (const [rank, key] of refs.entries()) admit(key, rank);
  for (let depth = 0; depth < (steps ?? hops) && frontier.length; depth++) {
    const batches = new Map<string, Batch>();
    for (const { key } of frontier) {
      for (const { owner, block, direction: side } of source.blocks(key)) {
        if (!allowed(owner) || (side && direction !== "both" && side !== direction)) continue;
        const id = JSON.stringify([owner, block]);
        const batch = batches.get(id) ?? { owner, block, keys: new Set<string>() };
        batch.keys.add(key);
        batches.set(id, batch);
      }
    }
    const layer: Step[] = [];
    const results = await readLayer(source, [...batches.values()], signal);
    if (signal?.aborted) throw new LinkedRefusal("cancellation");
    for (const { owner, keys, index } of results) {
      if (index === undefined) { cut("optional_block"); continue; }
      for (const key of keys) {
        for (const visit of index.neighbors(key)) {
          const { assertion, traversed } = visit;
          if (assertion.owner !== owner || (direction !== "both" && direction !== traversed)) continue;
          if (predicates && !predicates.has(assertion.predicate)) continue;
          if (statuses && !statuses.has(assertion.status)) continue;
          layer.push({ parent: visited.get(key)!, visit });
        }
      }
    }
    frontier = [];
    for (const step of layer.sort(order)) admit(step.visit.reached, step.parent.seedRank, step);
  }
  return { snapshot: source.snapshot, vertices: [...visited.values()], assertions: [...emitted.values()],
    complete: !reasons.size, partial: !!reasons.size, reasons: [...reasons] };
}
