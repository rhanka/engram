// Closed nesting refusal codes and the structural nesting relation table
// (typed-nesting r1 §§1–2, §5). These four codes join the codec-port closed
// inventory in codes.ts as `refused`; there is no second kind table.
export const NESTING_CODES = Object.freeze([
  "codec-nesting-missing-relation",
  "codec-nesting-invalid-relation",
  "codec-nesting-ambiguous-relation",
  "codec-nesting-invalid-tree",
] as const);
export type NestingCode = (typeof NESTING_CODES)[number];
/** The one profile whose pinned matrix governs formal nesting. */
export const NESTING_PROFILE_ID = "archimate@2" as const;
/** `containerEnd` indexes the model relation ends: 0 is source, 1 is target. */
export interface NestingRelationRule { readonly type: string; readonly containerEnd: 0 | 1; }
export const NESTING_RELATION_RULES: readonly NestingRelationRule[] = Object.freeze([
  { type: "composition", containerEnd: 0 },
  { type: "aggregation", containerEnd: 0 },
  { type: "assignment", containerEnd: 0 },
  { type: "realization", containerEnd: 0 },
  { type: "access", containerEnd: 0 },
  { type: "specialization", containerEnd: 1 },
].map((rule: NestingRelationRule): NestingRelationRule => Object.freeze(rule)));
export const NESTING_ELIGIBLE_TYPES: readonly string[] = Object.freeze(NESTING_RELATION_RULES.map((rule) => rule.type));
export function nestingRuleFor(type: string): NestingRelationRule | undefined {
  return NESTING_RELATION_RULES.find((rule) => rule.type === type);
}
