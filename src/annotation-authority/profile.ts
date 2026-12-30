import { z } from "zod";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { AnnotationAuthorityProfile, OntologyProfile } from "../types.js";

export type { AnnotationAuthorityProfile, AnnotationClaimKind as ClaimKind } from "../types.js";

const name = z.string().trim().min(1);
const fields = z.strictObject({
  area: name.optional(), from: name.optional(), to: name.optional(), unit: name.optional(),
});
const claimKind = z.strictObject({
  on: name,
  value: name.optional(),
  compare: z.enum(["exact", "decimal", "date", "record", "none"]),
  unit: name.optional(),
  fields: fields.default({}),
  qualifiers: z.array(name).default([]),
  area_from: z.enum(["text", "subject", "everywhere"]).default("text"),
  period_from: z.enum(["text", "document-date", "timeless"]).default("text"),
  between_references: z.enum(["narrowest", "widest", "delegator", "none"]).default("none"),
});

const declaration = z.strictObject({
  requires: z.strictObject({ id: z.literal("annotation-trust-feedback"), version: z.literal("0.2.3") }),
  root: z.strictObject({ area: name, function: name }),
  tables: z.strictObject({
    areas: name.optional(), sources: name.optional(), grants: name.optional(), rights: name.optional(),
  }).default({}),
  records: z.record(name, fields.omit({ unit: true }).extend({ title: name.optional() })).default({}),
  claim_kinds: z.record(name, claimKind),
});

export const QUESTION_SLOTS = {
  "source-rank": "rank", conflict: "outcome", mention: "referent", identity: "identity",
} as const;
export type QuestionKind = keyof typeof QUESTION_SLOTS;
export const BOTH_HOLD_REASONS = ["area", "period", "definition", "stage", "use", "identity"] as const;
export const SOURCE_RANKS = ["reference", "contributing", "excluded"] as const;
export const ANSWER_GRAMMAR = {
  format: "annotation-authority-answers",
  slots: QUESTION_SLOTS,
  codes: { rank: SOURCE_RANKS, outcome: ["prevails/<value>", "both-hold/<reason>", "none-holds"],
    referent: ["record/<id>", "none-of-these"], identity: ["same", "distinct"] },
  reasons: BOTH_HOLD_REASONS,
} as const;
const legacyAnswerGrammar = { ...ANSWER_GRAMMAR,
  codes: { ...ANSWER_GRAMMAR.codes, outcome: ["prevails/<position>", "both-hold/<reason>", "none-holds"] } };

export function answerVocabulary(kind?: QuestionKind) {
  const conflict = kind === "conflict";
  return { id: ANSWER_GRAMMAR.format, version: conflict ? "0.2.0" : "0.1.0",
    contentDigest: digestOfPreimage(conflict ? ANSWER_GRAMMAR : legacyAnswerGrammar) };
}

export function parseAnnotationAuthority(profile: OntologyProfile): AnnotationAuthorityProfile | undefined {
  if (profile.annotation_authority === undefined) return undefined;
  if (profile.metamodel_version !== "engram.metamodel/v1" || profile.data_model !== undefined) {
    throw new Error("annotation_authority requires engram.metamodel/v1");
  }
  const parsed = declaration.safeParse(profile.annotation_authority);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map(issue =>
      `annotation_authority.${issue.path.join(".")}: ${issue.message}`).join("\n"));
  }
  for (const [id, kind] of Object.entries(parsed.data.claim_kinds)) {
    const node = Object.hasOwn(profile.node_types ?? {}, kind.on);
    const relation = Object.hasOwn(profile.relation_types ?? {}, kind.on);
    if ((!node && !relation) || (node && !kind.value && kind.compare !== "none")) {
      throw new Error(`annotation_authority.claim_kinds.${id}: specify a known type and a value field for nodes`);
    }
  }
  for (const registry of Object.keys(parsed.data.records)) {
    if (!Object.hasOwn(profile.registries ?? {}, registry)) {
      throw new Error(`annotation_authority.records.${registry}: unknown registry`);
    }
  }
  return parsed.data;
}
