import { canonicalBytes, digestOfPreimage, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { Candidate, Inventory, Policy, RecordKey } from "./types.js";

export type MatchRefusalReason = "invalid_key" | "invalid_limit" | "partition_denied" | "source_collision"
  | "duplicate_entity" | "duplicate_link" | "dangling_endpoint";

export class MatchRefusal extends LinkedRefusal {
  constructor(readonly reason: MatchRefusalReason) {
    super(reason === "partition_denied" ? "permission_loss" : "invalid_input");
  }
}

function checkKey(text: string) {
  if (typeof text !== "string" || !text.trim() || tryCanonicalBytes(text) === null) {
    throw new MatchRefusal("invalid_key");
  }
}

function unique(rows: readonly RecordKey[], duplicate: MatchRefusalReason) {
  const ids = new Set<string>();
  for (const row of rows) {
    checkKey(row.id);
    if (ids.has(row.id)) throw new MatchRefusal(duplicate);
    ids.add(row.id);
  }
  return ids;
}

function qualifier(side: Inventory) {
  return [side.source, side.domain, side.namespace, side.partition];
}

export function validate(a: Inventory, b: Inventory, policy: Policy, limits: readonly number[]) {
  checkKey(policy.scope);
  for (const n of limits) {
    if (!Number.isSafeInteger(n) || n < 1) throw new MatchRefusal("invalid_limit");
  }
  if (a.partition !== policy.partition || b.partition !== policy.partition) throw new MatchRefusal("partition_denied");
  for (const side of [a, b]) {
    qualifier(side).forEach(checkKey);
    const entities = unique(side.entities, "duplicate_entity");
    unique(side.links, "duplicate_link");
    for (const link of side.links) {
      if (!entities.has(link.source_id) || !entities.has(link.target_id)) throw new MatchRefusal("dangling_endpoint");
    }
  }
  // Otherwise A:x ↔ B:y and A:y ↔ B:x could have the same unordered pair ID.
  if (canonicalBytes(qualifier(a)) === canonicalBytes(qualifier(b))) throw new MatchRefusal("source_collision");
}

function qualified(side: Inventory, row: RecordKey) {
  return [...qualifier(side), row.ownerKey ? "owner" : "native", row.id];
}

export function pairId(scope: string, kind: Candidate["kind"], a: Inventory, b: Inventory, x: RecordKey, y: RecordKey) {
  const keys = [qualified(a, x), qualified(b, y)];
  keys.sort((l, r) => Buffer.compare(Buffer.from(canonicalBytes(l)), Buffer.from(canonicalBytes(r))));
  return digestOfPreimage([scope, kind, keys]);
}
