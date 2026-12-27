import { z } from "zod/v4";

import { cardinality, change, decimal, digest, graphId, id, natural, nonnegativeDecimal, proposalId, term, text } from "./proposal-schema-common.js";
import { sourceReleaseOperations } from "./proposal-schema-registration.js";
import { factOperations, proposeInference } from "./proposal-schema-facts.js";

export { proposalDigestSchema } from "./proposal-schema-common.js";

export const FRAGRANCE_PROPOSAL_TARGET = "fragrance@0.1.0";

export const proposalOperations = {
  addConcept: z.discriminatedUnion("termKind", [
    change.extend({ op: z.literal("addConcept"), ...term, termKind: z.literal("class") }),
    change.extend({
      op: z.literal("addConcept"), ...term, termKind: z.literal("value"), valueSetId: id, rank: natural.optional(),
    }),
  ]),
  addRelationType: change.extend({
    op: z.literal("addRelationType"), termId: id, definition: text,
    fromTypes: z.array(id).min(1), toTypes: z.array(id).min(1),
    outgoingCardinality: cardinality, incomingCardinality: cardinality,
  }),
  amendDefinition: change.extend({ op: z.literal("amendDefinition"), termId: id, definition: text, previousDefinitionDigest: digest }),
  deprecateTerm: change.extend({ op: z.literal("deprecateTerm"), termId: id, reason: text, replacementTermIds: z.array(id) }),
  ...factOperations,
  withdrawFact: change.extend({ op: z.literal("withdrawFact"), graphId, assertionId: text, reason: text }),
  ...sourceReleaseOperations,
  addValueSet: change.extend({ op: z.literal("addValueSet"), ...term, ordering: z.enum(["nominal", "ordinal"]) }),
  addScale: change.extend({
    op: z.literal("addScale"), ...term, interpretation: text,
    scaleSpec: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("categorical"), valueSetId: id }),
      z.strictObject({
        kind: z.literal("numeric"), level: z.enum(["ordinal", "interval", "ratio"]),
        minimum: decimal, maximum: decimal, unit: id,
        direction: z.enum(["ascending", "descending"]), step: nonnegativeDecimal.optional(),
      }),
    ]),
  }),
  addAttributeType: change.extend({
    op: z.literal("addAttributeType"), ...term,
    ownerTypes: z.array(id), scaleId: id, cardinality,
  }),
  proposeInference,
};

export const fragranceVocabularySchema = z.array(z.union([
  proposalOperations.addConcept,
  proposalOperations.addRelationType,
  proposalOperations.addValueSet,
  proposalOperations.addScale,
  proposalOperations.addAttributeType,
]));

export const proposalEnvelope = z.strictObject({
  proposalVersion: z.literal("0.1.0"),
  proposalId,
  targetProfileVersion: z.literal(FRAGRANCE_PROPOSAL_TARGET),
  baseRevision: digest,
  changes: z.array(z.unknown()).min(1).max(128),
});

export const fragranceProposalSchema = proposalEnvelope.extend({
  changes: z.array(z.union(Object.values(proposalOperations))).min(1).max(128),
});

export type FragranceProposal = z.infer<typeof fragranceProposalSchema>;
export type FragranceProposalChange = FragranceProposal["changes"][number];

export function fragranceProposalJsonSchema() {
  return z.toJSONSchema(fragranceProposalSchema, { reused: "ref" });
}
