import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { ArchivedOntology, InventoryPin } from "./archive-types.js";
import { safeText } from "./archive-validation.js";
import { record } from "./e2-validation.js";
import { applyCollection } from "./evolution-apply-ops.js";
import { canonicalizeState, evoShape } from "./evolution-state.js";
import { EvolutionRefusal, needEvo } from "./evolution-types.js";

const PATCH_KEYS: Record<string, readonly string[]> = {
  class: ["fields"],
  predicate: ["fields", "roles"],
  entity: ["type", "label", "fields"],
  link: ["type", "ends", "qualifiers", "grade", "evidence"],
};

function applySet<T>(items: readonly T[], changes: readonly Record<string, unknown>[]): T[] {
  const map = new Map(items.map(item => [canonicalBytes(item), item]));
  const consumed = new Set<string>(), added = new Map<string, T>();
  for (const c of changes) {
    if (c.kind === "remove") {
      evoShape(c, "kind target before", "invalid_change");
      const key = canonicalBytes(c.before);
      needEvo(map.has(key) && !consumed.has(key), "replay_mismatch");
      consumed.add(key);
    } else if (c.kind === "add") {
      evoShape(c, "kind target after", "invalid_change");
      const key = canonicalBytes(c.after);
      needEvo(!added.has(key), "replay_mismatch");
      added.set(key, c.after as T);
    } else throw new EvolutionRefusal("invalid_change");
  }
  for (const [key, item] of map) if (!consumed.has(key)) {
    needEvo(!added.has(key), "replay_mismatch");
    added.set(key, item);
  }
  return [...added.values()];
}

export function applyValidatedChanges(
  parent: ArchivedOntology,
  rawChanges: readonly unknown[],
  childInventories: readonly InventoryPin[],
): ArchivedOntology {
  const byTarget: Record<string, Record<string, unknown>[]> = {
    profile: [], class: [], predicate: [], entity: [], link: [], alias: [], link_alignment: [],
  };
  for (const item of rawChanges) {
    needEvo(record(item), "invalid_change");
    const target = (item as Record<string, unknown>).target;
    needEvo(typeof target === "string" && Object.hasOwn(byTarget, target), "invalid_change");
    byTarget[target]!.push(item as Record<string, unknown>);
  }
  let profile = parent.profile;
  needEvo(byTarget.profile!.length <= 1, "invalid_change");
  if (byTarget.profile!.length === 1) {
    const c = byTarget.profile![0]!;
    evoShape(c, "kind target before after", "invalid_change");
    needEvo(c.kind === "field_edit" && safeText(c.before) && safeText(c.after) && c.before !== c.after, "invalid_change");
    needEvo(c.before === profile, "replay_mismatch");
    profile = c.after;
  }
  return canonicalizeState({
    profile,
    classes: applyCollection(parent.classes, byTarget.class!, PATCH_KEYS.class!, false),
    predicates: applyCollection(parent.predicates, byTarget.predicate!, PATCH_KEYS.predicate!, false),
    entities: applyCollection(parent.entities, byTarget.entity!, PATCH_KEYS.entity!, true),
    links: applyCollection(parent.links, byTarget.link!, PATCH_KEYS.link!, true),
    aliases: applySet(parent.aliases, byTarget.alias!),
    linkAlignments: applySet(parent.linkAlignments, byTarget.link_alignment!),
  }, childInventories, "replay_mismatch");
}
