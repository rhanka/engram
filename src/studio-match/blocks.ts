import { buildStructuralIndex } from "../ontology-reconciliation.js";
import { normalizeForMatch } from "../source-grounding.js";
import type { BlockingResult, Inventory, Link, Reason, RecordKey } from "./types.js";

export type Blocks = Map<string, Map<string, Set<Reason>>>;

function add(blocks: Blocks, left: string, right: string, reason: Reason) {
  const targets = blocks.get(left) ?? new Map<string, Set<Reason>>();
  const reasons = targets.get(right) ?? new Set<Reason>();
  reasons.add(reason);
  targets.set(right, reasons);
  blocks.set(left, targets);
}

export function native(a: readonly RecordKey[], b: readonly RecordKey[], pairs: Blocks) {
  const keys = new Set(b.filter(r => !r.ownerKey).map(r => r.id));
  for (const x of a) if (!x.ownerKey && keys.has(x.id)) add(pairs, x.id, x.id, "native");
}

function insert<T>(map: Map<string, Set<T>>, key: string, row: T) {
  const bucket = map.get(key) ?? new Set<T>();
  bucket.add(row);
  map.set(key, bucket);
}

function mapped(row: RecordKey, mapping: ReadonlyMap<string, string>) {
  const type = row.type?.trim() && mapping.get(row.type);
  return type?.trim() ? type : undefined;
}

function lexical(side: Inventory, result: BlockingResult) {
  const term = new Map<string, Set<string>>();
  const token = new Map<string, Set<string>>();
  const classes = new Map<string, string>();
  for (const row of side.entities) {
    const type = mapped(row, side.classes);
    if (!type) { result.skipped.missing_type++; continue; }
    classes.set(row.id, type);
    for (const name of [row.label ?? "", ...(row.aliases ?? [])]) {
      const text = normalizeForMatch(name);
      if (!text) continue;
      insert(term, JSON.stringify([type, text]), row.id);
      for (const word of text.match(/[\p{L}\p{N}]+/gu) ?? []) insert(token, JSON.stringify([type, word]), row.id);
    }
  }
  return { term, token, classes };
}

export function entities(a: Inventory, b: Inventory, pairs: Blocks, result: BlockingResult, neighbours: boolean) {
  const left = lexical(a, result), right = lexical(b, result);
  for (const reason of ["term", "token"] as const) {
    for (const [key, xs] of left[reason]) {
      const ys = right[reason].get(key);
      if (!ys) continue;
      if (reason === "token" && xs.size + ys.size > result.limits.tokenMax) {
        result.skipped.token_limit++;
        continue;
      }
      for (const x of xs) for (const y of ys) add(pairs, x, y, reason);
    }
  }
  if (!neighbours) return;
  const l = buildStructuralIndex(a.links).neighbours, r = buildStructuralIndex(b.links).neighbours;
  // Freeze the seed set. A proposed neighbour must never become its own support.
  const extra: Blocks = new Map();
  for (const [x, targets] of pairs) for (const [y, reasons] of targets) {
    if (!reasons.has("native") && !reasons.has("term")) continue;
    const xs = l.get(x), ys = r.get(y);
    if (!xs || !ys) continue;
    if (Math.max(xs.size, ys.size) > result.limits.hubMax) {
      result.skipped.hub_limit++;
      continue;
    }
    for (const u of xs) for (const v of ys) {
      if (left.classes.has(u) && left.classes.get(u) === right.classes.get(v)) add(extra, u, v, "neighbour");
    }
  }
  for (const [u, vs] of extra) for (const v of vs.keys()) add(pairs, u, v, "neighbour");
}

export function links(a: Inventory, b: Inventory, matches: Blocks, pairs: Blocks, result: BlockingResult) {
  const index = new Map<string, Set<Link>>();
  for (const y of b.links) {
    const predicate = mapped(y, b.predicates);
    if (!predicate) { result.skipped.missing_predicate++; continue; }
    insert(index, JSON.stringify([predicate, y.source_id]), y);
  }
  for (const x of a.links) {
    const predicate = mapped(x, a.predicates);
    if (!predicate) { result.skipped.missing_predicate++; continue; }
    const targets = matches.get(x.target_id);
    for (const source of matches.get(x.source_id)?.keys() ?? []) {
      for (const y of index.get(JSON.stringify([predicate, source])) ?? []) {
        if (targets?.has(y.target_id)) add(pairs, x.id, y.id, "endpoints");
      }
    }
  }
}
