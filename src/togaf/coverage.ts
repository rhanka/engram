import type { GraphNode } from "../authoring/index.js";
import type { ReviewedLink } from "./evidence.js";
import { continuum, type StudioAccess } from "./offers.js";
import type { ReviewHeader } from "./review.js";

export const limit = 256;
type Status = "complete" | "partial" | "unknown";
type Relation = Pick<ReviewedLink, "source" | "target" | "relation" | "active"> & { id: string };

/** One prevalidated, single-header inventory. The host selects the authorized plateau
 * before paging and reports incompleteness even when exactly limit rows were returned. */
export interface Inventory {
  header: ReviewHeader;
  nodes: readonly GraphNode[];
  links: readonly Relation[];
  coverage: Status;
}

function coverage(page: Inventory, count: number) {
  const truncated = page.nodes.length > limit || page.links.length > limit;
  const reasons = page.coverage === "complete" ? [] : ["inventory-" + page.coverage];
  if (truncated) reasons.push("limit");
  const status: Status = truncated && page.coverage === "complete" ? "partial" : page.coverage;
  return { status, reasons, total: status === "complete" ? count : null };
}

export function project(page: Inventory, access: StudioAccess, plateauId: string, handle: (id: string) => string) {
  const visible = new Map<string, string>();
  const blocks = page.nodes.slice(0, limit).flatMap(node => {
    const { id, node_type: type } = node;
    if (node.plateauId !== plateauId || !access.allows("node", id)) return [];
    if (type !== "ABB" && type !== "SBB") return [];
    visible.set(id, node.label);
    return [{ id, type, row: continuum.rows[type], level: node.level as string, handle: handle(id) } as const];
  });
  const relations = page.links.slice(0, limit).flatMap(({ id, relation, source, target, active }) => {
    if (!active || !continuum.relations.includes(relation) || !access.allows("relation", id)) return [];
    if (!visible.has(source) || !visible.has(target)) return [];
    return [{ id, predicate: relation, from: source, to: target }];
  });
  const slice = { plateauId, levels: [...continuum.levels], blocks, relations, coverage: coverage(page, blocks.length) };
  return { slice, visible };
}
