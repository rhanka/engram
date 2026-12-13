// §2 semantic index: one walk that binds every node of a normal-form tree to its
// M-A identity (kind, local id, record id), its containment address, its owning
// root element and its immediate flow container, and collects every typed
// reference (including the two ends of a K-3 relation). `incoming` and
// `outgoing` are M-A7 derived lists and never enter the index.
import type { FlattenedSlot } from "../../bpmn-profile/descriptor.js";
import { getTreeIndex, resolveNodeType } from "../../bpmn-profile/tree-index.js";
import {
  MAX_CONTAINMENT_DEPTH, MAX_DOCUMENT_NODES, isContainmentSlot, isPlainObject,
  type BpmnTreeIndex,
} from "../../bpmn-profile/tree-types.js";
import { recordKindOf } from "./record-kinds.js";
import { syntheticLocalId, type BpmnRecordKind } from "./record-keys.js";

export interface IndexedNode {
  readonly id: string;
  readonly localId: string;
  readonly recordId: string;
  readonly localType: string;
  readonly kind: BpmnRecordKind;
  readonly path: string;
  readonly parent: IndexedNode | undefined;
  readonly slot: FlattenedSlot | undefined;
  readonly indexInSlot: number;
  readonly ownerRoot: string | undefined;
  readonly flowContainer: string | undefined;
  readonly node: Record<string, unknown>;
}

export interface IndexedReference {
  readonly from: IndexedNode;
  readonly slot: FlattenedSlot;
  readonly targetId: string;
  readonly path: string;
  readonly endpoint: boolean;
  readonly indexInSlot: number;
  readonly target: IndexedNode | undefined;
}

export interface SemanticIndex {
  readonly definitions: IndexedNode;
  readonly roots: readonly IndexedNode[];
  readonly nodes: readonly IndexedNode[];
  readonly byId: ReadonlyMap<string, IndexedNode>;
  readonly references: readonly IndexedReference[];
  readonly treeIndex: BpmnTreeIndex;
}

interface PendingReference {
  readonly from: IndexedNode;
  readonly slot: FlattenedSlot;
  readonly targetId: string;
  readonly path: string;
  readonly endpoint: boolean;
  readonly indexInSlot: number;
}

/** Walks the admitted tree once; a structurally invalid tree yields an empty index, not a throw. */
export function indexSemanticTree(tree: unknown, options?: { readonly index?: BpmnTreeIndex }): SemanticIndex {
  const treeIndex = options?.index ?? getTreeIndex();
  const nodes: IndexedNode[] = [], roots: IndexedNode[] = [], pending: PendingReference[] = [];
  const byId = new Map<string, IndexedNode>();
  let definitions: IndexedNode | undefined;

  const visit = (
    node: Record<string, unknown>, path: string, parent: IndexedNode | undefined,
    slot: FlattenedSlot | undefined, indexInSlot: number, depth: number,
  ): IndexedNode | undefined => {
    if (!isPlainObject(node) || depth > MAX_CONTAINMENT_DEPTH || nodes.length >= MAX_DOCUMENT_NODES) return undefined;
    const resolved = resolveNodeType(node, treeIndex);
    if (resolved.kind !== "valid" || !resolved.info || !resolved.localType) return undefined;
    const info = resolved.info, idName = info.idSlot?.name;
    const rawId = idName !== undefined && typeof node[idName] === "string" ? (node[idName] as string) : "";
    const localId = rawId.length > 0 ? rawId : syntheticLocalId(parent?.localId ?? "", slot?.name ?? "", indexInSlot);
    const kind = recordKindOf(resolved.localType, treeIndex);
    const ownerRoot = parent === undefined ? undefined
      : parent.parent === undefined ? rawId : parent.ownerRoot;
    const entry: IndexedNode = {
      id: rawId, localId, recordId: `${kind}:${localId}`, localType: resolved.localType, kind, path,
      parent, slot, indexInSlot, ownerRoot,
      flowContainer: slot?.name === "flowElements" ? parent?.recordId : undefined, node,
    };
    nodes.push(entry);
    if (parent === undefined) definitions = entry;
    else if (parent.parent === undefined) roots.push(entry);
    if (rawId.length > 0 && !byId.has(rawId)) byId.set(rawId, entry);
    for (const [name, childSlot] of info.slots) {
      if (!isContainmentSlot(childSlot, treeIndex.enums) || !Object.hasOwn(node, name)) continue;
      const value = node[name];
      if (childSlot.isMany && Array.isArray(value)) {
        value.forEach((item, i) => visit(item as Record<string, unknown>, `${path}.${name}[${i}]`, entry, childSlot, i, depth + 1));
      } else if (!childSlot.isMany && isPlainObject(value)) {
        visit(value, `${path}.${name}`, entry, childSlot, 0, depth + 1);
      }
    }
    for (const [name, refSlot] of info.slots) {
      if (!refSlot.isReference || name === "incoming" || name === "outgoing" || !Object.hasOwn(node, name)) continue;
      const endpoint = kind === "relation" && (name === "sourceRef" || name === "targetRef");
      const push = (item: unknown, at: string, i: number): void => {
        if (typeof item !== "string" || item.length === 0) return;
        pending.push({ from: entry, slot: refSlot, targetId: item, path: at, endpoint, indexInSlot: i });
      };
      const value = node[name];
      if (refSlot.isMany && Array.isArray(value)) value.forEach((item, i) => push(item, `${path}.${name}[${i}]`, i));
      else if (!refSlot.isMany) push(value, `${path}.${name}`, 0);
    }
    return entry;
  };

  visit(tree as Record<string, unknown>, "$", undefined, undefined, 0, 0);
  if (definitions === undefined) throw new Error("bpmn-comparison: semantic index needs a Definitions root");
  return {
    definitions, roots, nodes, byId, treeIndex,
    references: pending.map((reference) => ({ ...reference, target: byId.get(reference.targetId) })),
  };
}
