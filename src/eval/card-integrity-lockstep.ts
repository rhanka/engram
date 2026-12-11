import { refuse, type LockstepVerdict } from "./card-integrity-common.js";
import type { TaskCard } from "./task-card-card-types.js";

export function verifyRuleLockstep(card: TaskCard): LockstepVerdict {
  const textById = new Map<string, string>();
  const conflictingTexts = new Set<string>();
  for (const entry of card.classes) {
    for (const { ruleId, ruleText } of entry.boundaryRules) {
      const previous = textById.get(ruleId);
      if (previous !== undefined && previous !== ruleText) {
        conflictingTexts.add(ruleId);
      }
      textById.set(ruleId, ruleText);
    }
  }

  const ruleIds = [...textById.keys()].sort();
  const seedIds = new Set(card.toleranceSeed.boundaryRuleIds);
  const missing = [
    ...ruleIds.filter((id) => !seedIds.has(id)),
    ...card.toleranceSeed.boundaryRuleIds.filter((id) => !textById.has(id)),
  ].sort();
  if (missing.length > 0) {
    return refuse("LOCKSTEP_RULE_SET_MISMATCH", "class and tolerance seed rule ids must match", missing);
  }
  if (conflictingTexts.size > 0) {
    return refuse("LOCKSTEP_RULE_DIGEST_MISMATCH", "classes must agree on each rule's text", [...conflictingTexts].sort());
  }
  return { ok: true, ruleIds: Object.freeze(ruleIds) };
}
