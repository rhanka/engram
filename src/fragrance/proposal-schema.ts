import { z } from "zod/v4";

export const FRAGRANCE_PROPOSAL_TARGET = "fragrance@0.1.0";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
const proposalId = z.string().regex(/^FR-P-[0-9]{4,}$/);
export const proposalDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const digest = proposalDigestSchema;
const text = z.string().max(4096).regex(/\S/u);
const partition = z.enum(["L1", "L2", "L3", "L4", "shared"]);
const graphId = z.enum(["G1", "G3", "GF", "GI"]);
const natural = z.int().min(0);
const cardinality = z.strictObject({ min: natural, max: z.union([natural, z.literal("unbounded")]) });
const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/);
const nonnegativeDecimal = z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/);
const url = z.url({ protocol: /^https?$/ }).regex(/^https?:\/\//i);
const pointer = z.string().regex(/^(?:\/(?:[^~/]|~[01])*)*$/);
const date = z.iso.date();
const dateTime = z.iso.datetime({ offset: true });
const instant = z.union([date, dateTime]);
const publicationDate = z.union([
  z.string().regex(/^[0-9]{4}(?:-(?:0[1-9]|1[0-2]))?$/),
  date,
]);
const operation = z.enum(["collect", "ingest", "derive", "train", "embed", "ground", "redistribute"]);
const requestedUse = z.enum(["bib-only", "id-only", "names", "content"]);
const graphRelease = z.strictObject({ graphId, releasePin: text });
const qualifiedSource = graphRelease.extend({ kind: z.literal("sourceRelease"), id: text });
const graphAssertion = graphRelease.extend({ assertionId: text });
const existing = z.strictObject({ kind: z.literal("existing"), id: text });
const local = z.strictObject({ kind: z.literal("new"), localKey: id });
const sourceRef = z.union([existing, local]);
const externalFact = z.strictObject({
  factId: text,
  targetPath: pointer,
  sourceReleaseId: text,
  sourceUrl: url,
  edition: text,
  locator: text,
  licence: text,
  licenceUrl: url,
  coverage: z.strictObject({
    fields: z.array(text).min(1),
    operations: z.array(operation).min(1).max(3),
  }),
  upstreamSources: z.array(qualifiedSource),
  requestedUse,
});
const externalFacts = z.array(externalFact).max(128);
const change = z.strictObject({ externalFacts });
const term = { termId: id, partition, definition: text };

const sourceReleaseDraft = z.strictObject({
  resourceId: sourceRef,
  sourceReleaseId: sourceRef,
  title: text,
  standardIdentifier: text.nullable(),
  publisher: text,
  edition: text,
  publicationDate,
  sourceUrl: url,
  access: z.enum(["public", "member", "paid", "private"]),
  licence: z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("known"), identifier: text }),
    z.strictObject({ state: z.enum(["unknown", "unverified"]) }),
  ]),
  licenceUrl: url.nullable(),
  rightsHolder: text.nullable(),
  attribution: text.nullable(),
  requestedUses: z.array(requestedUse),
  coverage: z.array(z.strictObject({
    records: z.array(text).min(1),
    fields: z.array(text).min(1),
    operations: z.array(operation).min(1),
  })),
  digest: z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("resolved"), sha256: digest }),
    z.strictObject({ state: z.literal("unresolved") }),
  ]),
  upstreamSources: z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("resolved"), refs: z.array(z.union([qualifiedSource, local])) }),
    z.strictObject({ state: z.literal("unresolved") }),
  ]),
  registrationMode: z.enum(["bibliographic", "independent_alignment", "requested_import"]),
  previousReleaseId: z.union([text, qualifiedSource, sourceRef]).optional(),
  metadataEvidence: z.array(z.strictObject({ targetPath: pointer, url, locator: text })),
});

const registration = change.extend({ graphId, externalFacts: z.array(externalFact).max(0) });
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
function fact<O extends z.ZodType, G extends z.ZodType, K extends z.ZodType>(op: O, graph: G, assertionKind: K) {
  const common = z.strictObject({
    op, graphId: graph, assertionKind, externalFacts,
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
  proposePublicFact: fact(z.literal("proposePublicFact"), z.literal("G1").optional(), z.enum(["measured", "observed", "declared", "documented"])),
  proposeSupplementaryFact: z.union([
    fact(z.literal("proposeSupplementaryFact"), z.literal("G3"), z.enum(["observed", "documented"])),
    fact(z.literal("proposeSupplementaryFact"), z.literal("GF"), z.enum(["observed", "declared", "documented"])),
  ]),
  withdrawFact: change.extend({ op: z.literal("withdrawFact"), graphId, assertionId: text, reason: text }),
  proposeSourceRelease: registration.extend({
    op: z.literal("proposeSourceRelease"),
    draft: sourceReleaseDraft.extend({ sourceReleaseId: local }),
  }),
  amendSourceRelease: registration.extend({
    op: z.literal("amendSourceRelease"),
    draft: sourceReleaseDraft.extend({ resourceId: existing, sourceReleaseId: existing }),
    previousMetadataDigest: digest, reason: text,
  }),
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
    ownerTypes: z.array(id).min(1), scaleId: id, cardinality,
  }),
  proposeInference: change.extend({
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
  }),
};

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
