import { z } from "zod";
export const MAPPING_SCHEMA_ID = "urn:sentropic:engram:sparx-bridge:mapping:1";
export const RESERVED_IDENTITY_TAG = "engram.id";
export const LAYERS = ["conceptual", "logical", "trace"] as const;
export const GROUPING_MECHANISMS = ["element-parent-id", "supported-alternative", "structural-connector", "visual-containment", "tag-or-notes-mirror"] as const;
export const LOSS_POLICIES = ["lossless-required", "preserve-locally", "refuse", "report-only"] as const;
const s = z.string().min(1);
const rejectedMechanisms = new Set(["visual-containment", "tag-or-notes-mirror"]);
export const entityRuleSchema = z.object({ profile: s, type: s, eaType: s, stereotypeEx: s, allowColumns: z.boolean() }).strict();
export const relationRuleSchema = z.object({
  profile: s, type: s, eaType: s, stereotypeEx: z.string().optional(), layer: z.enum(LAYERS), orientation: z.enum(["forward", "reverse"]),
}).strict();
export const attributeRuleSchema = z.object({ profile: s, nativeProperty: s, eaProperty: s, operation: s }).strict();
export const datatypeRuleSchema = z.object({ profile: s, nativeType: s, eaType: s }).strict();
export const diagramRuleSchema = z.object({ profile: s, diagramType: s, coordinates: z.enum(["native", "fallback"]) }).strict();
export const groupingRuleSchema = z.object({ profile: s, mechanism: z.enum(GROUPING_MECHANISMS), applicableTypes: z.array(s).min(1) }).strict();
export const reverseRuleSchema = z.object({
  profile: s, eaType: s, stereotypeEx: z.string().optional(), layer: z.enum(LAYERS).optional(), nativeType: s,
}).strict();
export const lossPolicySchema = z.object({ subject: s, policy: z.enum(LOSS_POLICIES) }).strict();
export const mappingSchema = z.object({
  version: z.literal(1), profiles: z.array(s).min(1), conventionProfiles: z.array(s).min(1), activeConventionProfile: s,
  entityRules: z.array(entityRuleSchema), relationRules: z.array(relationRuleSchema), attributeRules: z.array(attributeRuleSchema),
  datatypeRules: z.array(datatypeRuleSchema), diagramRules: z.array(diagramRuleSchema), groupingRules: z.array(groupingRuleSchema),
  reverseRules: z.array(reverseRuleSchema), lossPolicies: z.array(lossPolicySchema),
}).strict();
export type MappingConfig = z.infer<typeof mappingSchema>;
export class MappingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
const need = (cond: boolean, code: string, message: string): void => { if (!cond) throw new MappingError(code, message); };
function assertUnambiguous<T>(items: readonly T[], keyOf: (item: T) => string, nameOf: (item: T) => string, what: string): void {
  const seen = new Map<string, string>();
  for (const item of items) {
    need(!seen.has(keyOf(item)), "ambiguous_reverse_mapping", `ambiguous reverse ${what}: "${seen.get(keyOf(item))}" and "${nameOf(item)}"`);
    seen.set(keyOf(item), nameOf(item));
  }
}
export function parseMapping(input: unknown): MappingConfig {
  const parsed = mappingSchema.safeParse(input);
  if (!parsed.success) {
    throw new MappingError("invalid_mapping", `invalid_mapping: ${parsed.error.issues.map((i) => `${i.path.join(".") || "<root>"} ${i.message}`).join("; ")}`);
  }
  need(parsed.data.conventionProfiles.includes(parsed.data.activeConventionProfile), "invalid_mapping",
    `active convention "${parsed.data.activeConventionProfile}" is not declared; implicit fallback is refused`);
  need(parsed.data.attributeRules.every((r) => r.eaProperty !== RESERVED_IDENTITY_TAG), "invalid_mapping",
    `reserved identity tag ${RESERVED_IDENTITY_TAG} cannot be overridden`);
  need(parsed.data.groupingRules.every((g) => !rejectedMechanisms.has(g.mechanism)), "unsupported_grouping_membership",
    "visual containment and tag or notes mirrors do not establish semantic Grouping membership");
  assertUnambiguous(parsed.data.entityRules, (e) => JSON.stringify([e.profile, e.eaType, e.stereotypeEx]), (e) => e.type, "entity rule");
  assertUnambiguous(parsed.data.reverseRules, (r) => JSON.stringify([r.profile, r.eaType, r.stereotypeEx ?? "", r.layer ?? ""]), (r) => r.nativeType, "rule");
  return parsed.data;
}
