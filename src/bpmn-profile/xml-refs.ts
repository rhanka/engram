// D1 — typed references (spec §4.1 G-4, §6 row D1): a reference slot names an element of the same document
// whose type is the slot type or a subtype of it, so an existing but incompatible target refuses instead of
// passing as a resolved reference.
import { collectTreeIds, resolveNodeType } from "./tree-index.js";
import { MAX_CONTAINMENT_DEPTH, isContainmentSlot, isPlainObject, type BpmnTreeIndex } from "./tree-types.js";

export interface ReferenceMismatch { readonly path: string; readonly message: string }

/** Returns the first reference whose existing target is not assignable to its slot, or undefined. */
export function referenceTypeMismatch(root: unknown, index: BpmnTreeIndex): ReferenceMismatch | undefined {
  const prefix = `${index.prefix}:`;
  const types = new Map(collectTreeIds(root, index).map((entry) => [entry.id, entry.type.slice(prefix.length)]));
  const stack: { node: Record<string, unknown>; path: string; depth: number }[] = isPlainObject(root) ? [{ node: root, path: "$", depth: 0 }] : [];
  while (stack.length > 0) {
    const { node, path, depth } = stack.pop()!;
    const info = resolveNodeType(node, index).info;
    if (info === undefined || depth > MAX_CONTAINMENT_DEPTH) continue;
    for (const [name, slot] of info.slots) {
      if (!Object.hasOwn(node, name)) continue;
      const val = node[name], slotPath = `${path}.${name}`;
      if (slot.isReference) {
        for (const item of Array.isArray(val) ? val : [val]) {
          const target = typeof item === "string" ? types.get(item) : undefined;
          if (target !== undefined && !index.isSubtype(target, slot.type)) {
            return { path: slotPath, message: `${item} is ${target}, not ${slot.type}` };
          }
        }
        continue;
      }
      if (!isContainmentSlot(slot, index.enums)) continue;
      for (const [i, item] of (slot.isMany && Array.isArray(val) ? val : [val]).entries()) {
        if (isPlainObject(item)) stack.push({ node: item, path: slot.isMany ? `${slotPath}[${i}]` : slotPath, depth: depth + 1 });
      }
    }
  }
  return undefined;
}
