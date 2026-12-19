// X1 — opt-in default completion (semver note r2 §3 "BPMN (§6)": "Preserve optional flag and label presence
// with pinned defaults"). Before NX/N validation, every attribute slot that the pinned bpmn@2 descriptor
// declares with a `default` and that an element omits receives that default. The slot list is the tree index's
// `defaults` table, derived from the descriptor itself, never a hand-written list; present values stay untouched
// and unknown attributes still reach S-3 through `$attrs`.
import { isContainmentSlot, type BpmnTreeIndex } from "./tree-types.js";

type Node = Record<string, unknown>;

/** Fills the omitted descriptor defaults of `node` and of every element it contains, in place. */
export function completeDescriptorDefaults(node: Node, index: BpmnTreeIndex): void {
  // buildBpmnTree refused every element whose type has no index entry, so the lookup always succeeds.
  const info = index.typeMap.get((node.$type as string).slice(index.prefix.length + 1))!;
  for (const slot of info.defaults) if (!Object.hasOwn(node, slot.name)) node[slot.name] = slot.default;
  for (const [name, slot] of info.slots) {
    if (!Object.hasOwn(node, name) || !isContainmentSlot(slot, index.enums)) continue;
    for (const child of [node[name]].flat()) completeDescriptorDefaults(child as Node, index);
  }
}
