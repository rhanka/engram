// M-A (SPEC §6.2) forward map: one record per tree node — entity, port or
// relation — plus one containment link per contained node (M-A3), one link per
// item of a several-kind reference slot (M-A6), and the derived document fields
// of M-A8. `incoming`/`outgoing` are never stored (M-A7).
import type { FlattenedSlot } from "../../bpmn-profile/descriptor.js";
import { isContainmentSlot } from "../../bpmn-profile/tree-types.js";
import type { NativeAttributeValue, NativeSemanticDocument } from "../../ontology-guardian/diagram-native-types.js";
import { isEndpointSlot, slotKinds } from "./record-kinds.js";
import { containmentKey, DERIVED_SCHEMA_VERSION, PROFILE_REF, referenceKey } from "./record-keys.js";
import type { IndexedNode, SemanticIndex } from "./semantic-index.js";

type Attributes = Record<string, NativeAttributeValue>;

function scalarOf(slot: FlattenedSlot, value: unknown, semantic: SemanticIndex): NativeAttributeValue | undefined {
  if (slot.type === "Boolean") return typeof value === "boolean" ? { kind: "boolean", value } : undefined;
  if (slot.type === "Integer" || slot.type === "Real") {
    return typeof value === "number" ? { kind: "quantity", value, unit: "unit" } : undefined;
  }
  if (typeof value !== "string") return undefined;
  return semantic.treeIndex.enums.has(slot.type) ? { kind: "enum", value } : { kind: "text", value };
}

const indexAttribute = (index: number): NativeAttributeValue => ({ kind: "quantity", value: index, unit: "unit" });

/** Attributes of one node: scalars, enumerations, and the single-kind reference slots (M-A5). */
function attributesOf(node: IndexedNode, semantic: SemanticIndex): Attributes {
  const info = semantic.treeIndex.typeMap.get(node.localType), attributes: Attributes = {};
  if (info === undefined) return attributes;
  const referenceOf = (raw: unknown): NativeAttributeValue | undefined => {
    const target = typeof raw === "string" ? semantic.byId.get(raw) : undefined;
    return target === undefined ? undefined : { kind: "reference", value: target.recordId };
  };
  for (const [name, slot] of info.slots) {
    if (slot.isId || !Object.hasOwn(node.node, name) || name === "incoming" || name === "outgoing") continue;
    if (isContainmentSlot(slot, semantic.treeIndex.enums)) continue;
    const value = node.node[name];
    if (!slot.isReference) {
      const scalar = scalarOf(slot, value, semantic);
      if (scalar !== undefined) attributes[name] = scalar;
      continue;
    }
    if (isEndpointSlot(node.kind, name) || slotKinds(slot.type, semantic.treeIndex).size > 1) continue;
    if (slot.isMany) {
      const items = (Array.isArray(value) ? value : []).map(referenceOf).filter((item) => item !== undefined);
      if (items.length > 0) attributes[name] = { kind: "collection", items: items as NativeAttributeValue[] };
    } else {
      const reference = referenceOf(value);
      if (reference !== undefined) attributes[name] = reference;
    }
  }
  return attributes;
}

function endpointsOf(node: IndexedNode, semantic: SemanticIndex) {
  return (["source", "target"] as const).flatMap((role) => {
    const raw = node.node[`${role}Ref`];
    const target = typeof raw === "string" ? semantic.byId.get(raw) : undefined;
    return target === undefined ? [] : [{ role, target: target.recordId }];
  });
}

/** Builds the native semantic document of M-A; the tree must already be admitted. */
export function deriveComparisonDocument(semantic: SemanticIndex, documentId: string): NativeSemanticDocument {
  type Entities = Record<string, NativeSemanticDocument["entities"][string]>;
  type Relations = Record<string, NativeSemanticDocument["relations"][string]>;
  type Ports = Record<string, NativeSemanticDocument["ports"][string]>;
  const entities: Entities = {}, relations: Relations = {}, ports: Ports = {};
  for (const node of semantic.nodes) {
    const id = node.recordId, type = `bpmn:${node.localType}`, attributes = attributesOf(node, semantic);
    if (node.kind === "entity") entities[id] = { id, profile: PROFILE_REF, type, attributes };
    else if (node.kind === "port") {
      ports[id] = { id, profile: PROFILE_REF, type, owner: node.parent?.recordId ?? "", name: node.id,
        direction: node.localType === "DataInput" ? "in" : "out", attributes };
    } else relations[id] = { id, profile: PROFILE_REF, type, endpoints: endpointsOf(node, semantic), attributes };
  }
  for (const node of semantic.nodes) {
    if (node.parent === undefined || node.slot === undefined) continue;
    const key = containmentKey(node.localId);
    relations[key] = {
      id: key, profile: PROFILE_REF, type: `bpmn:${node.slot.declaringType}.${node.slot.name}`,
      endpoints: [{ role: "parent", target: node.parent.recordId }, { role: "child", target: node.recordId }],
      attributes: { index: indexAttribute(node.indexInSlot) },
    };
  }
  for (const reference of semantic.references) {
    if (reference.endpoint || reference.target === undefined) continue;
    if (slotKinds(reference.slot.type, semantic.treeIndex).size < 2) continue;
    const key = referenceKey(reference.from.localId, reference.slot.name, reference.indexInSlot);
    relations[key] = {
      id: key, profile: PROFILE_REF, type: `bpmn:${reference.slot.declaringType}.${reference.slot.name}`,
      endpoints: [{ role: "holder", target: reference.from.recordId },
        { role: "referent", target: reference.target.recordId }],
      attributes: { index: indexAttribute(reference.indexInSlot) },
    };
  }
  return {
    documentId, schemaVersion: { ...DERIVED_SCHEMA_VERSION }, revision: 0, profileRefs: [PROFILE_REF],
    typeDefinitions: {}, entities, relations, ports, resources: {}, extensions: [],
  };
}
