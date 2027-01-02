import { createSubtypeLookup, flattenTypeSlots, loadBpmnDescriptor, type FlattenedSlot } from "./descriptor.js";
import { deepFreeze } from "./freeze.js";
import excludedJson from "./tables/excluded-slots.json" with { type: "json" };
import requiredJson from "./tables/required-slots.json" with { type: "json" };
import tiersJson from "./tables/tiers.json" with { type: "json" };
import { BPMN_PROFILE_ID, BPMN_PROFILE_ID_0_3_0 } from "./pins-constants.js";
import { failProfile } from "./profile-types.js";
import {
  MAX_CONTAINMENT_DEPTH,
  MAX_DOCUMENT_NODES,
  isContainmentSlot,
  isPlainObject,
  type BpmnTreeIndex,
  type CollectedTreeId,
  type TreeSchemaInputs,
  type TreeTypeInfo,
  type TreeValidationOptions,
} from "./tree-types.js";

let cachedDefaultIndex: BpmnTreeIndex | undefined;
let cachedIndex030: BpmnTreeIndex | undefined;

/** Builds a read-only tree validation index from a BPMN descriptor and L1b tables. */
export function createTreeIndex(inputs?: TreeSchemaInputs): BpmnTreeIndex {
  const src = inputs ?? {
    descriptor: loadBpmnDescriptor(), tiers: tiersJson, excluded: excludedJson, requiredSlots: requiredJson,
  };
  const isSubtype = createSubtypeLookup(src.descriptor);
  const enums = new Map(
    src.descriptor.enumerations.map((e) => [e.name, new Set(e.literalValues.map((v) => v.name))]),
  );
  const allTypes = new Set(src.descriptor.types.map((t) => t.name));
  const abstractTypes = new Set(src.descriptor.types.filter((t) => t.isAbstract).map((t) => t.name));
  const outTypes = new Set(src.tiers.out);
  const exclGlobal = new Set(src.excluded.global.map((e) => e.slot));
  const exclPer = new Set(src.excluded.perType.map((e) => `${e.type}|${e.slot}`));
  const reqMin = new Map(src.requiredSlots.requiredSlots.filter((r) => r.usable).map((r) => [r.slotId, r.minOccurs]));
  const typeMap = new Map<string, TreeTypeInfo>();
  for (const t of src.descriptor.types) {
    if (t.isAbstract || outTypes.has(t.name)) continue;
    const slots = new Map<string, FlattenedSlot>(), excluded = new Set<string>();
    const required: { slot: FlattenedSlot; minOccurs: number }[] = [], defaults: FlattenedSlot[] = [];
    let idSlot: FlattenedSlot | undefined;
    for (const s of flattenTypeSlots(src.descriptor, t.name)) {
      const slotId = `${s.declaringType}.${s.name}`;
      if (s.isVirtual || exclGlobal.has(slotId) || exclPer.has(`${t.name}|${slotId}`)) {
        excluded.add(s.name);
        continue;
      }
      const slot: FlattenedSlot = s.xml ? { ...s, xml: { ...s.xml } } : { ...s };
      slots.set(slot.name, slot);
      if (slot.isId) idSlot = slot;
      const minOccurs = reqMin.get(slotId);
      if (minOccurs !== undefined) required.push({ slot, minOccurs });
      if (slot.default !== undefined) defaults.push(slot);
    }
    const groups = src.requiredSlots.exclusiveGroups
      .filter((g) => isSubtype(t.name, g.declaringType))
      .map((g) => ({
        declaringType: g.declaringType,
        branches: g.branches.map((b) => [...b]),
      }));
    typeMap.set(t.name, { name: t.name, slots, excluded, idSlot, required, defaults, groups });
  }
  return deepFreeze({ prefix: src.descriptor.prefix, isSubtype, enums, allTypes, abstractTypes, outTypes, typeMap });
}

/** Returns the caller-supplied index or the lazily cached default BPMN index. */
export function getTreeIndex(options?: TreeValidationOptions): BpmnTreeIndex {
  if (options?.profileId === BPMN_PROFILE_ID_0_3_0) {
    if (options.index || options.inputs) failProfile("INVALID_TABLES", "explicit BPMN profile requires its pinned tree tables");
    return (cachedIndex030 ??= createTreeIndex());
  }
  if (options?.profileId !== undefined && options.profileId !== BPMN_PROFILE_ID) {
    failProfile("INVALID_PROFILE_ID", "unknown BPMN profile");
  }
  if (options?.index) return options.index;
  if (options?.inputs) return createTreeIndex(options.inputs);
  return (cachedDefaultIndex ??= createTreeIndex());
}

/** Classifies a node's `$type` tag against registered usable descriptor types. */
export function resolveNodeType(node: Record<string, unknown>, index: BpmnTreeIndex): {
  readonly kind: "valid" | "invalid-type" | "bad-prefix" | "unknown" | "abstract" | "out";
  readonly localType: string | undefined;
  readonly info: TreeTypeInfo | undefined;
} {
  const raw = node["$type"];
  if (typeof raw !== "string") return { kind: "invalid-type", localType: undefined, info: undefined };
  const pfx = `${index.prefix}:`;
  if (!raw.startsWith(pfx)) return { kind: "bad-prefix", localType: undefined, info: undefined };
  const localType = raw.slice(pfx.length);
  if (!index.allTypes.has(localType)) return { kind: "unknown", localType, info: undefined };
  if (index.abstractTypes.has(localType)) return { kind: "abstract", localType, info: undefined };
  if (index.outTypes.has(localType)) return { kind: "out", localType, info: undefined };
  return { kind: "valid", localType, info: index.typeMap.get(localType) };
}

/** Iteratively collects non-empty id entries across contained usable elements. */
export function collectTreeIds(root: unknown, index: BpmnTreeIndex): readonly CollectedTreeId[] {
  if (!isPlainObject(root)) return [];
  const seen = new Set<object>(), out: CollectedTreeId[] = [];
  const stack: { node: Record<string, unknown>; path: string; depth: number }[] = [{ node: root, path: "$", depth: 0 }];
  let validCount = 0;
  while (stack.length > 0 && validCount < MAX_DOCUMENT_NODES) {
    const { node, path, depth } = stack.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);
    const res = resolveNodeType(node, index);
    if (res.kind !== "valid" || !res.info) continue;
    validCount++;
    const idName = res.info.idSlot?.name;
    if (idName !== undefined && typeof node[idName] === "string" && (node[idName] as string).length > 0) {
      out.push({ id: node[idName] as string, path, type: node["$type"] as string });
    }
    if (depth === MAX_CONTAINMENT_DEPTH) continue;
    const slotEntries = [...res.info.slots.entries()].reverse();
    for (const [name, slot] of slotEntries) {
      if (!isContainmentSlot(slot, index.enums) || !Object.hasOwn(node, name)) continue;
      const val = node[name];
      const items = slot.isMany && Array.isArray(val) ? val : !slot.isMany && isPlainObject(val) ? [val] : [];
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (isPlainObject(item)) {
          const childPath = slot.isMany ? `${path}.${name}[${i}]` : `${path}.${name}`;
          stack.push({ node: item, path: childPath, depth: depth + 1 });
        }
      }
    }
  }
  return out;
}
