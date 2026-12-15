// Lot SC3: parent-edge validation of the status/confidence resolver (§SC3 parents.ts). The whole list is validated
// before any index exists: an exact duplicate, a second parent and a self-edge or cycle are each refused.
import { isRecord } from "../profile-validate.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";

export interface ParentEdge {
  readonly child: string;
  readonly parent: string;
}
export type ParentIndex = ReadonlyMap<string, string>;

const malformed = (path: string, detail: string): Result<never> => refusal("SC_RES_MALFORMED", path, detail);
const pairKey = (child: string, parent: string): string => JSON.stringify([child, parent]);

function readEdges(edges: unknown): Result<readonly ParentEdge[]> {
  if (!Array.isArray(edges)) return malformed("edges", "a parent edge list is an array of edges");
  const read: ParentEdge[] = [];
  for (const [index, edge] of edges.entries()) {
    if (!isRecord(edge)) return malformed(`edges[${index}]`, "an edge is a plain object");
    const { child, parent } = edge;
    if (typeof child !== "string" || child === "" || typeof parent !== "string" || parent === "") {
      return malformed(`edges[${index}]`, "an edge carries a non-empty child key and parent key");
    }
    read.push({ child, parent });
  }
  return ok(read);
}

/** §SC3: validates the list, then builds the child→parent map; only a validated list ever becomes an index. */
export function buildParentIndex(edges: readonly ParentEdge[]): Result<ParentIndex> {
  try {
    const list = readEdges(edges);
    if (!list.ok) return refuse<ParentIndex>(...list.diagnostics);
    const declared = new Set<string>();
    for (const edge of list.value) {
      const pair = pairKey(edge.child, edge.parent);
      if (declared.has(pair)) return refusal("SC_RES_DUPLICATE_EDGE", `edges.${edge.child}`, "an edge is declared twice");
      declared.add(pair);
    }
    const index = new Map<string, string>();
    for (const edge of list.value) {
      const known = index.get(edge.child);
      if (known !== undefined) return refusal("SC_RES_MULTI_PARENT", `edges.${edge.child}`, "a child has a single parent");
      index.set(edge.child, edge.parent);
    }
    for (const start of index.keys()) {
      const seen = new Set<string>([start]);
      for (let step = index.get(start); step !== undefined; step = index.get(step)) {
        if (seen.has(step)) return refusal("SC_RES_CYCLE", `edges.${start}`, "a parent chain returns to itself");
        seen.add(step);
      }
    }
    return ok(index);
  } catch {
    return malformed("edges", "a parent edge list is plain JSON");
  }
}
