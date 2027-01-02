// M-A inverse (M-A11): `toTree(fromTree(T)) = T` and `fromTree(toTree(D)) = D`.
// Containment links rebuild the child slots and their order (M-A3), several-kind
// links rebuild a reference slot (M-A6), a K-3 record rebuilds its two ends and
// `incoming`/`outgoing` are rebuilt from sequence flows (M-A7).
import type { BpmnTreeIndex } from "../../bpmn-profile/tree-types.js";
import { getTreeIndex } from "../../bpmn-profile/tree-index.js";
import type { NativeAttributeValue, NativeSemanticDocument } from "../../ontology-guardian/diagram-native-types.js";
import { isSyntheticLocalId, localIdOf } from "./record-keys.js";

type TreeNode = Record<string, unknown>;
type Attribute = NativeAttributeValue;

function attributeValue(attribute: Attribute): unknown {
  if (attribute.kind === "reference") return localIdOf(attribute.value);
  if (attribute.kind === "collection") return attribute.items.map(attributeValue);
  return attribute.kind === "struct" ? undefined : attribute.value;
}

function quantityOf(attribute: Attribute | undefined): number {
  return attribute?.kind === "quantity" ? attribute.value : 0;
}

function slotNameOf(type: string): string {
  const at = type.lastIndexOf(".");
  return at < 0 ? type : type.slice(at + 1);
}

function nodeOf(id: string, type: string, attributes: Readonly<Record<string, Attribute>>): TreeNode {
  const local = localIdOf(id), node: TreeNode = { $type: type };
  if (!isSyntheticLocalId(local)) node["id"] = local;
  for (const [name, attribute] of Object.entries(attributes)) {
    const value = attributeValue(attribute);
    if (value !== undefined) node[name] = value;
  }
  return node;
}

function isManySlot(owner: TreeNode, slot: string, treeIndex: BpmnTreeIndex): boolean {
  const type = typeof owner["$type"] === "string" ? (owner["$type"] as string).slice("bpmn:".length) : "";
  return treeIndex.typeMap.get(type)?.slots.get(slot)?.isMany === true;
}

/** Rebuilds a tree from a native semantic document; the document must satisfy M-A9. */
export function reconstructSemanticTree(
  document: Omit<NativeSemanticDocument, "schemaVersion">,
  options?: { readonly index?: BpmnTreeIndex },
): TreeNode {
  const treeIndex = options?.index ?? getTreeIndex();
  const nodes = new Map<string, TreeNode>();
  const children = new Map<string, { index: number; target: string; asNode: boolean }[]>();
  const push = (owner: string, slot: string, index: number, target: string, asNode: boolean): void => {
    const key = `${owner}\u0000${slot}`;
    children.set(key, [...(children.get(key) ?? []), { index, target, asNode }]);
  };
  for (const record of Object.values(document.entities)) nodes.set(record.id, nodeOf(record.id, record.type, record.attributes));
  for (const record of Object.values(document.ports)) nodes.set(record.id, nodeOf(record.id, record.type, record.attributes));
  for (const record of Object.values(document.relations)) {
    nodes.set(record.id, nodeOf(record.id, record.type, record.attributes));
    const end = (role: string): string | undefined => record.endpoints.find((e) => e.role === role)?.target;
    const node = nodes.get(record.id) as TreeNode;
    const source = end("source"), target = end("target");
    if (source !== undefined) node["sourceRef"] = localIdOf(source);
    if (target !== undefined) node["targetRef"] = localIdOf(target);
    const slot = slotNameOf(record.type), index = quantityOf(record.attributes["index"]);
    const parent = end("parent"), child = end("child"), holder = end("holder"), referent = end("referent");
    if (parent !== undefined && child !== undefined) push(parent, slot, index, child, true);
    if (holder !== undefined && referent !== undefined) push(holder, slot, index, referent, false);
  }
  for (const [key, entries] of children) {
    const [owner, slot] = key.split("\u0000") as [string, string];
    const node = nodes.get(owner);
    if (node === undefined) continue;
    const ordered = [...entries].sort((a, b) => a.index - b.index);
    const value = (entry: { target: string; asNode: boolean }): unknown =>
      entry.asNode ? nodes.get(entry.target) ?? entry.target : localIdOf(entry.target);
    if (isManySlot(node, slot, treeIndex)) node[slot] = ordered.map(value);
    else if (ordered[0] !== undefined) node[slot] = value(ordered[0]);
  }
  const root = nodes.get(`entity:${localIdOf(document.documentId)}`);
  if (root === undefined) throw new Error("bpmn-comparison: the document has no Definitions entity");
  const isTreeNode = (value: unknown): value is TreeNode =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  const wire = (node: TreeNode): void => {
    const elements = node["flowElements"];
    if (Array.isArray(elements)) {
      const incoming = new Map<string, string[]>(), outgoing = new Map<string, string[]>();
      for (const element of elements as TreeNode[]) {
        if (element["$type"] !== "bpmn:SequenceFlow") continue;
        const id = element["id"] as string, source = element["sourceRef"] as string, target = element["targetRef"] as string;
        outgoing.set(source, [...(outgoing.get(source) ?? []), id]);
        incoming.set(target, [...(incoming.get(target) ?? []), id]);
      }
      for (const element of elements as TreeNode[]) {
        const id = element["id"] as string;
        if (outgoing.has(id)) element["outgoing"] = outgoing.get(id) as string[];
        if (incoming.has(id)) element["incoming"] = incoming.get(id) as string[];
      }
    }
    for (const [name, value] of Object.entries(node)) {
      if (name === "incoming" || name === "outgoing") continue;
      if (Array.isArray(value)) { for (const item of value) if (isTreeNode(item)) wire(item); }
      else if (isTreeNode(value)) wire(value);
    }
  };
  wire(root);
  return root;
}
