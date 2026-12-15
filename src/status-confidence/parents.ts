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
    const graph = new Map<string, string[]>();
    for (const edge of list.value) {
      const pair = pairKey(edge.child, edge.parent);
      if (declared.has(pair)) return refusal("SC_RES_DUPLICATE_EDGE", `edges.${edge.child}`, "an edge is declared twice");
      declared.add(pair);
      const parents = graph.get(edge.child) ?? [];
      parents.push(edge.parent);
      graph.set(edge.child, parents);
    }
    for (const [child, parents] of graph) {
      if (parents.length > 1) return refusal("SC_RES_MULTI_PARENT", `edges.${child}`, "a child has a single parent");
    }
    for (const start of graph.keys()) {
      const seen = new Set<string>([start]);
      for (let step = graph.get(start)?.[0]; step !== undefined; step = graph.get(step)?.[0]) {
        if (seen.has(step)) return refusal("SC_RES_CYCLE", `edges.${start}`, "a parent chain returns to itself");
        seen.add(step);
      }
    }
    return ok(new Map(list.value.map(({ child, parent }) => [child, parent])));
  } catch {
    return malformed("edges", "a parent edge list is plain JSON");
  }
}
