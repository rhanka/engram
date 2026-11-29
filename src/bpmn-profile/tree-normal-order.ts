import { collectTreeIds, resolveNodeType } from "./tree-index.js";
import type { EmitTreeFinding } from "./tree-scalars.js";
import { isPlainObject, type BpmnTreeIndex } from "./tree-types.js";

export interface FlowMaps {
  readonly expIn: Map<string, string[]>;
  readonly expOut: Map<string, string[]>;
}

/** Collects expected N-3 incoming and outgoing sequence flow lists in container order. */
export function computeFlowMaps(container: Record<string, unknown>, index: BpmnTreeIndex): FlowMaps {
  const expIn = new Map<string, string[]>(), expOut = new Map<string, string[]>();
  const flows = container["flowElements"];
  if (!Array.isArray(flows)) return { expIn, expOut };
  for (const el of flows) {
    if (!isPlainObject(el)) continue;
    const res = resolveNodeType(el, index);
    if (res.kind !== "valid" || !res.localType || !index.isSubtype(res.localType, "SequenceFlow")) continue;
    const id = el["id"], src = el["sourceRef"], tgt = el["targetRef"];
    if (typeof id !== "string") continue;
    if (typeof src === "string") expOut.set(src, [...(expOut.get(src) ?? []), id]);
    if (typeof tgt === "string") expIn.set(tgt, [...(expIn.get(tgt) ?? []), id]);
  }
  return { expIn, expOut };
}

/** Verifies N-3 incoming and outgoing slots on a FlowNode against container order. */
export function checkFlowEnds(
  node: Record<string, unknown>,
  path: string,
  emit: EmitTreeFinding,
  maps?: FlowMaps,
): void {
  const id = typeof node["id"] === "string" ? node["id"] : undefined;
  if (!id) return;
  for (const [slotName, expected] of [
    ["incoming", maps?.expIn.get(id) ?? []],
    ["outgoing", maps?.expOut.get(id) ?? []],
  ] as const) {
    const has = Object.hasOwn(node, slotName) && node[slotName] !== undefined;
    const actual = node[slotName];
    if (expected.length === 0) {
      if (has) emit("N-3", `${path}.${slotName}`, `${slotName} must be omitted when empty`);
    } else if (!has || !Array.isArray(actual) || actual.length !== expected.length
      || actual.some((v, i) => v !== expected[i])) {
      emit("N-3", `${path}.${slotName}`, `${slotName} must match flowElements order`);
    }
  }
}

/** Checks N-6 rootElements order: collaboration, processes, then shared definitions. */
export function checkRootOrder(tree: unknown, index: BpmnTreeIndex, emit: EmitTreeFinding): void {
  if (!isPlainObject(tree)) return;
  const root = resolveNodeType(tree, index);
  if (root.kind !== "valid" || root.localType !== "Definitions") return;
  const elems = tree["rootElements"];
  if (!Array.isArray(elems)) return;
  let maxRank = 0;
  for (let i = 0; i < elems.length; i++) {
    const item = elems[i];
    if (!isPlainObject(item)) continue;
    const res = resolveNodeType(item, index);
    if (res.kind !== "valid" || !res.localType) continue;
    const rank = index.isSubtype(res.localType, "Collaboration") ? 0
      : index.isSubtype(res.localType, "Process") ? 1 : 2;
    if (rank < maxRank) emit("N-6", `$.rootElements[${i}]`, "rootElements order violation");
    else maxRank = rank;
  }
}

/** Verifies N-5 id stability across versions without changing element $type. */
export function checkIdStability(
  tree: unknown,
  previousTree: unknown,
  index: BpmnTreeIndex,
  emit: EmitTreeFinding,
): void {
  const prev = new Map(collectTreeIds(previousTree, index).map((e) => [e.id, e.type]));
  for (const cur of collectTreeIds(tree, index)) {
    const prevType = prev.get(cur.id);
    if (prevType !== undefined && prevType !== cur.type) {
      emit("N-5", `${cur.path}.id`, `id ${cur.id} changed type from ${prevType} to ${cur.type}`);
    }
  }
}
