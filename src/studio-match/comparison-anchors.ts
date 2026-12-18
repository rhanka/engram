import { list, record, requireInput } from "./e2-validation.js";
import type { Inventory, Link } from "./index.js";
import { jaccard } from "./comparison-similarity.js";

export interface ReviewedAnchor { left: string; right: string }

export function anchorIndexes(a: Inventory, b: Inventory, anchors: readonly ReviewedAnchor[]) {
  requireInput(list(anchors), "invalid_anchor");
  const leftIds = new Set(a.entities.map(row => row.id)), rightIds = new Set(b.entities.map(row => row.id));
  const left = new Map<string, number>(), right = new Map<string, number>();
  for (const anchor of anchors) {
    requireInput(record(anchor), "invalid_anchor");
    requireInput(leftIds.has(anchor.left) && rightIds.has(anchor.right), "invalid_anchor");
    requireInput(!left.has(anchor.left) && !right.has(anchor.right), "invalid_anchor");
    const index = left.size;
    left.set(anchor.left, index);
    right.set(anchor.right, index);
  }
  return { left, right };
}

export function neighbourhoods(inventory: Inventory, anchors: ReadonlyMap<string, number>) {
  const sets = new Map<string, Set<string>>();
  function add(id: string, adjacent: string, direction: string, predicate: string) {
    const anchor = anchors.get(adjacent);
    if (anchor === undefined || id === adjacent) return;
    const values = sets.get(id) ?? new Set<string>();
    values.add(JSON.stringify([direction, predicate, anchor]));
    sets.set(id, values);
  }
  for (const link of inventory.links) {
    const predicate = link.type === undefined ? undefined : inventory.predicates.get(link.type);
    if (predicate === undefined) continue;
    add(link.source_id, link.target_id, "out", predicate);
    add(link.target_id, link.source_id, "in", predicate);
  }
  return sets;
}

/** Returns null for missing evidence when either side lacks anchored neighbours. */
export function neighbourAgreement(a?: ReadonlySet<string>, b?: ReadonlySet<string>): number | null {
  return a && b ? jaccard(a, b) : null;
}

export function endpointAgreement(a: Link, b: Link, anchors: ReturnType<typeof anchorIndexes>): number | null {
  const roles = ["source_id", "target_id"] as const;
  let known = 0, agree = 0;
  for (const role of roles) {
    const left = anchors.left.get(a[role]), right = anchors.right.get(b[role]);
    if (left === undefined && right === undefined) continue;
    known++;
    if (left === right) agree++;
  }
  return known ? agree / known : null;
}
