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

export class PairBudget {
  private remaining: number;
  constructor(readonly result: BlockingResult) {
    this.remaining = result.limits.pairBudget;
  }

  admit(size: number, cap?: "term_limit" | "token_limit" | "hub_limit") {
    if (!cap && size <= this.remaining) {
      this.remaining -= size;
      return true;
    }
    this.result.skipped[cap ?? "budget_limit"]++;
    this.result.skipped.pairs += size;
    return false;
  }
}

function* ordered(pairs: Blocks) {
  for (const x of [...pairs.keys()].sort()) {
    const targets = pairs.get(x)!;
    for (const y of [...targets.keys()].sort()) yield [x, y, targets.get(y)!] as const;
  }
}

export function native(a: readonly RecordKey[], b: readonly RecordKey[], pairs: Blocks, budget: PairBudget) {
  const keys = new Set(b.filter(r => !r.ownerKey).map(r => r.id));
  const shared = a.filter(r => !r.ownerKey && keys.has(r.id)).map(r => r.id).sort();
  for (const id of shared) if (budget.admit(1)) add(pairs, id, id, "native");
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

export function entities(a: Inventory, b: Inventory, pairs: Blocks, budget: PairBudget, neighbours: boolean) {
  const { result } = budget;
  const left = lexical(a, result), right = lexical(b, result);
  for (const reason of ["term", "token"] as const) {
    const max = reason === "term" ? result.limits.termMax : result.limits.tokenMax;
    const cap = reason === "term" ? "term_limit" : "token_limit";
    for (const key of [...left[reason].keys()].sort()) {
      const xs = left[reason].get(key)!, ys = right[reason].get(key);
      if (!ys || !budget.admit(xs.size * ys.size, xs.size + ys.size > max ? cap : undefined)) continue;
      for (const x of xs) for (const y of ys) add(pairs, x, y, reason);
    }
  }
  if (!neighbours) return;
  const l = buildStructuralIndex(a.links).neighbours, r = buildStructuralIndex(b.links).neighbours;
  // Freeze the seed set. A proposed neighbour must never become its own support.
  const extra: Blocks = new Map();
  for (const [x, y, reasons] of ordered(pairs)) {
    if (!reasons.has("native") && !reasons.has("term")) continue;
    const xs = l.get(x), ys = r.get(y);
    if (!xs || !ys) continue;
    const hub = Math.max(xs.size, ys.size) > result.limits.hubMax;
    if (!budget.admit(xs.size * ys.size, hub ? "hub_limit" : undefined)) continue;
    for (const u of xs) for (const v of ys) {
      if (left.classes.has(u) && left.classes.get(u) === right.classes.get(v)) add(extra, u, v, "neighbour");
    }
  }
  for (const [u, vs] of extra) for (const v of vs.keys()) add(pairs, u, v, "neighbour");
}

function outgoing(side: Inventory, result: BlockingResult) {
  const index = new Map<string, Set<{ link: Link; predicate: string }>>();
  for (const link of side.links) {
    const predicate = mapped(link, side.predicates);
    if (!predicate) { result.skipped.missing_predicate++; continue; }
    insert(index, link.source_id, { link, predicate });
  }
  return index;
}

export function links(a: Inventory, b: Inventory, matches: Blocks, pairs: Blocks, budget: PairBudget) {
  const left = outgoing(a, budget.result), right = outgoing(b, budget.result);
  if (!left.size || !right.size) return;
  for (const [source, peer] of ordered(matches)) {
    const xs = left.get(source), ys = right.get(peer);
    if (!xs || !ys || !budget.admit(xs.size * ys.size)) continue;
    for (const x of xs) for (const y of ys) {
      if (x.predicate === y.predicate && matches.get(x.link.target_id)?.has(y.link.target_id)) {
        add(pairs, x.link.id, y.link.id, "endpoints");
      }
    }
  }
}
