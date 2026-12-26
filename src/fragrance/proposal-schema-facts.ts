import { z } from "zod/v4";

import { change, digest, externalFacts, graphAssertion, graphRelease, id, instant, local, nonnegativeDecimal, text } from "./proposal-schema-common.js";

const existingEntity = z.strictObject({ kind: z.literal("existing"), entityId: text });
const localEntity = z.strictObject({ kind: z.literal("local"), localKey: id });
const assertionDependency = z.union([
  graphAssertion,
  z.strictObject({ kind: z.literal("existing"), assertionId: text }),
  z.strictObject({ kind: z.literal("local"), assertionKey: id }),
]);
const modelRef = z.strictObject({
  modelDigest: digest, configurationDigest: digest, featureSchemaDigest: digest, trainingLineageDigest: digest,
});
const qualifiers = {
  methodId: text.optional(),
  observedAt: instant.optional(),
  validPeriod: z.strictObject({ start: instant, end: instant }).optional(),
  sampleSize: z.int().positive().optional(),
  reportedUncertainty: z.json().optional(),
};
function fact<O extends z.ZodType, G extends z.ZodRawShape, K extends z.ZodType>(op: O, graph: G, assertionKind: K) {
  const common = z.strictObject({
    op, ...graph, assertionKind, externalFacts,
    assertionKey: id,
    subject: z.union([existingEntity, local.extend({ typeId: id })]),
    derivedFrom: z.array(assertionDependency),
    modelRef: modelRef.optional(),
    ...qualifiers,
  });
  return z.union([
    common.extend({
      predicate: z.strictObject({ kind: z.literal("property"), field: id }), value: z.json(),
    }),
    common.extend({
      predicate: z.strictObject({ kind: z.literal("relation"), typeId: id }),
      value: z.union([existingEntity, localEntity]),
    }),
  ]);
}

const unitInterval = z.number().min(0).max(1);
const detectionState = z.enum(["detected", "not_detected", "below_threshold", "not_tested", "unknown"]);
const observation = { detectionState, perceptId: text.optional(), measuredAttributes: z.record(id, z.json()).optional() };
const inference = z.strictObject({
  sourceReleaseId: text,
  evidenceLocator: text,
  evidence: z.array(graphAssertion.extend({
    type: z.enum([
      "analytical_measurement", "scientific_prior", "partial_declaration",
      "sensory_observation", "declared_note", "material_constraint", "perception_capacity", "sensory_measurement",
    ]),
  })).min(1),
  derivedFrom: z.array(graphAssertion),
  modelRef,
  inputPins: z.array(graphRelease),
  calibrationRef: text,
  ...qualifiers,
});

export const factOperations = {
  proposePublicFact: fact(z.literal("proposePublicFact"), {}, z.enum(["measured", "observed", "declared", "documented"])),
  proposeSupplementaryFact: z.union([
    fact(z.literal("proposeSupplementaryFact"), { graphId: z.literal("G3") }, z.enum(["observed", "documented"])),
    fact(z.literal("proposeSupplementaryFact"), { graphId: z.literal("GF") }, z.enum(["observed", "declared", "documented"])),
  ]),
};

export const proposeInference = change.extend({
  op: z.literal("proposeInference"), graphId: z.literal("GI"), assertionKey: id,
  assertion: z.discriminatedUnion("assertionType", [
    inference.extend({
      assertionType: z.literal("InferredCompositionAssertion"), assertionKind: z.literal("inferred"),
      perfumeVersionId: text, candidateId: text,
      presenceEvent: z.strictObject({
        formulationScope: z.enum(["concentrate", "finished_product"]),
        basis: z.enum(["mass_fraction", "volume_fraction", "mole_fraction", "mass_per_volume"]),
        threshold: nonnegativeDecimal,
      }),
      estimate: z.strictObject({ kind: z.enum(["probability", "score"]), value: unitInterval }),
    }),
    inference.extend({
      assertionType: z.literal("FragranceObservation"), assertionKind: z.literal("predicted"),
      kind: z.literal("fragrance"), fragranceId: text, ...observation,
    }),
    inference.extend({
      assertionType: z.literal("ProductObservation"), assertionKind: z.literal("predicted"),
      kind: z.literal("product"), perfumeVersionId: text, perceiverProfileId: text,
      stimulusContextId: text, ...observation,
    }),
  ]),
});
