import type { FlattenedSlot } from "./descriptor.js";
import { collectTreeIds, getTreeIndex, resolveNodeType } from "./tree-index.js";
import { checkRawTreeValues, checkSlotScalar, isXmlCharData } from "./tree-scalars.js";
import {
  MAX_ARRAY_ITEMS,
  MAX_CONTAINMENT_DEPTH,
  MAX_DOCUMENT_NODES,
  isContainmentSlot,
  isPlainObject,
  type BpmnTreeRuleCode,
  type TreeFinding,
  type TreeTypeInfo,
  type TreeValidationOptions,
  type TreeValidationResult,
} from "./tree-types.js";

/** Validates a BPMN semantic tree against structural rules S-1 to S-11 (§4.1, §4.2). */
export function validateTreeStructure(tree: unknown, options?: TreeValidationOptions): TreeValidationResult {
  const index = getTreeIndex(options);
  const findings: TreeFinding[] = [];
  const emit = (code: BpmnTreeRuleCode, path: string, message: string): void => {
    findings.push({ code, level: "error", path, message });
  };
  if (tree === null) {
    emit("S-8", "$", "null value is not allowed");
    return { valid: false, findings };
  }
  if (!isPlainObject(tree)) {
    emit("S-1", "$", "root must be a bpmn:Definitions object");
    return { valid: false, findings };
  }
  if (tree["$type"] === null) {
    emit("S-8", "$.$type", "null value is not allowed");
    return { valid: false, findings };
  }
  const rootType = resolveNodeType(tree, index);
  if (rootType.kind !== "valid" || rootType.localType !== "Definitions" || !rootType.info) {
    emit("S-1", "$", "root must be a bpmn:Definitions object");
    return { valid: false, findings };
  }

  const docIds = new Set(collectTreeIds(tree, index).map((entry) => entry.id));
  const scalarCtx = { index, docIds, seenIds: new Set<string>(), emit };
  const ancestors = new Set<object>();
  const rawState = { visits: 0, limitHit: false };
  let nodeCount = 0;
  let nodeLimitHit = false;

  const checkItem = (item: unknown, slot: FlattenedSlot, path: string, depth: number): void => {
    if (item === null) { emit("S-8", path, "null value is not allowed"); return; }
    if (!isContainmentSlot(slot, index.enums)) { checkSlotScalar(item, slot, path, scalarCtx); return; }
    if (!isPlainObject(item)) { emit("S-2", path, `expected ${index.prefix}:${slot.type} object`); return; }
    if (item["$type"] === null) { emit("S-8", `${path}.$type`, "null value is not allowed"); return; }
    const childType = resolveNodeType(item, index);
    if (childType.kind !== "valid" || !childType.info || !childType.localType) {
      emit("S-2", path, `${childType.kind} type ${String(item["$type"])}`);
      return;
    }
    if (slot.type !== "Element" && !index.isSubtype(childType.localType, slot.type)) {
      emit("S-2", path, `${String(item["$type"])} is not assignable to ${index.prefix}:${slot.type}`);
      return;
    }
    visit(item, childType.info, path, depth);
  };

  const checkRequiredAndChoices = (node: Record<string, unknown>, info: TreeTypeInfo, path: string): void => {
    for (const { slot, minOccurs } of info.required) {
      const val = node[slot.name];
      if (!Object.hasOwn(node, slot.name) || val === undefined) {
        emit("S-11", `${path}.${slot.name}`, `required slot ${slot.declaringType}.${slot.name}`);
      } else if (slot.isMany && Array.isArray(val) && val.length < minOccurs) {
        emit("S-11", `${path}.${slot.name}`, `requires at least ${minOccurs} item(s)`);
      }
    }
    const hasSlot = (name: string) => Object.hasOwn(node, name) && node[name] !== null
      && node[name] !== undefined && (!Array.isArray(node[name]) || (node[name] as unknown[]).length > 0);
    for (const group of info.groups) {
      if (group.branches.filter((b) => b.some(hasSlot)).length > 1) {
        emit("S-11", path, `exclusive choice violation on ${group.declaringType}`);
      }
      for (const b of group.branches) {
        if (b.slice(1).some(hasSlot) && !hasSlot(b[0]!)) {
          emit("S-11", `${path}.${b[0]}`, `${b[0]} required with ${b.slice(1).join("/")}`);
        }
      }
    }
  };

  const visit = (node: Record<string, unknown>, info: TreeTypeInfo, path: string, depth: number): void => {
    if (++nodeCount > MAX_DOCUMENT_NODES) {
      if (!nodeLimitHit) { nodeLimitHit = true; emit("S-10", path, `document exceeds ${MAX_DOCUMENT_NODES} nodes`); }
      return;
    }
    if (depth > MAX_CONTAINMENT_DEPTH) { emit("S-10", path, `depth exceeds ${MAX_CONTAINMENT_DEPTH}`); return; }
    if (ancestors.has(node)) { emit("S-2", path, "cyclic containment object"); return; }
    ancestors.add(node);
    for (const key of Object.keys(node)) {
      if (key === "$type") continue;
      const val = node[key], slotPath = `${path}.${key}`;
      if (!isXmlCharData(key)) emit("S-9", slotPath, "invalid XML 1.0 character in key");
      const slot = info.slots.get(key);
      if (!slot) {
        const msg = key === "$attrs" ? "$attrs is not allowed"
          : info.excluded.has(key) ? "excluded slot"
          : key === "$body" || key === "$children" ? "generic element" : "unknown slot";
        emit("S-3", slotPath, msg);
        checkRawTreeValues(val, slotPath, emit, ancestors, depth + 1, rawState);
        continue;
      }
      if (val === null) { emit("S-8", slotPath, "null value is not allowed"); continue; }
      if (slot.isMany) {
        if (!Array.isArray(val)) { emit("S-6", slotPath, "many-valued slot requires an array"); continue; }
        if (val.length > MAX_ARRAY_ITEMS) emit("S-10", slotPath, `array exceeds ${MAX_ARRAY_ITEMS} items`);
        for (let i = 0; i < val.length; i++) checkItem(val[i], slot, `${slotPath}[${i}]`, depth + 1);
      } else {
        if (Array.isArray(val)) { emit("S-6", slotPath, "single-valued slot must not hold an array"); continue; }
        checkItem(val, slot, slotPath, depth + 1);
      }
    }
    checkRequiredAndChoices(node, info, path);
    ancestors.delete(node);
  };

  visit(tree, rootType.info, "$", 0);
  return { valid: findings.length === 0, findings };
}
