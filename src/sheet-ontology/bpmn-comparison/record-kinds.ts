// §3.11 record classification, reused by M-A and by the typed-reference check:
// a K-2 node is a port, a K-3 node a relation, everything else an entity, and a
// reference slot whose usable targets span several kinds becomes a link (M-A6).
import type { FlattenedSlot } from "../../bpmn-profile/descriptor.js";
import type { BpmnTreeIndex } from "../../bpmn-profile/tree-types.js";
import type { BpmnRecordKind } from "./record-keys.js";

const KIND_CACHE = new WeakMap<BpmnTreeIndex, Map<string, ReadonlySet<BpmnRecordKind>>>();

/** K-3 predicate of §3.11: a flattened `sourceRef` and `targetRef`, both single references. */
export function isRelationType(localType: string, index: BpmnTreeIndex): boolean {
  const slots = index.typeMap.get(localType)?.slots;
  const source = slots?.get("sourceRef"), target = slots?.get("targetRef");
  return source?.isReference === true && source.isMany !== true
    && target?.isReference === true && target.isMany !== true;
}

/** The record kind M-A1 gives one usable concrete type. */
export function recordKindOf(localType: string, index: BpmnTreeIndex): BpmnRecordKind {
  if (localType === "DataInput" || localType === "DataOutput") return "port";
  return isRelationType(localType, index) ? "relation" : "entity";
}

/** The kinds a reference of declared type `typeName` may point at, from the usable concrete types. */
export function slotKinds(typeName: string, index: BpmnTreeIndex): ReadonlySet<BpmnRecordKind> {
  let perIndex = KIND_CACHE.get(index);
  if (perIndex === undefined) KIND_CACHE.set(index, (perIndex = new Map()));
  const cached = perIndex.get(typeName);
  if (cached !== undefined) return cached;
  const kinds = new Set<BpmnRecordKind>();
  if (typeName === "Element") kinds.add("entity").add("port").add("relation");
  else for (const localType of index.typeMap.keys()) {
    if (index.isSubtype(localType, typeName)) kinds.add(recordKindOf(localType, index));
  }
  perIndex.set(typeName, kinds);
  return kinds;
}

/** The two ends of a K-3 relation name their target kinds directly (DC-6). */
export function isEndpointSlot(ownerKind: BpmnRecordKind, slotName: string): boolean {
  return ownerKind === "relation" && (slotName === "sourceRef" || slotName === "targetRef");
}

/** The slot type a reference value must conform to; `Element` admits every kind. */
export function admitsType(slot: FlattenedSlot, targetType: string, index: BpmnTreeIndex): boolean {
  return slot.type === "Element" || index.isSubtype(targetType, slot.type);
}
