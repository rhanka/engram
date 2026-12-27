import type { z } from "zod/v4";

import { isRecord, parseStrictIJson, type NormalizedOntologyProfile } from "../authoring/index.js";

import { fragranceVocabularySchema, type proposalOperations } from "./proposal-schema.js";

// Frozen fragrance@0.1.0 partition membership (r3 §3).
export const FRAGRANCE_PARTITIONS = {
  L1: [
    "Substance", "Material", "Formula", "PhysicochemicalObservation",
    "MixtureInteractionObservation", "MaterialMarketObservation",
  ],
  L2: [
    "PerceiverProfile", "Descriptor", "Percept", "StimulusContext",
    "PerceptualObservation", "FragranceObservation", "ProductObservation",
    "SensoryInteractionObservation", "ReceptorVariant", "Fragrance",
  ],
  L3: ["Judgement", "EvaluationPanel"],
  L4: ["CulturalContext", "CulturalEntity", "CulturalAssociation"],
  shared: [
    "Perfume", "PerfumeVersion", "Launch", "Person", "ProfessionalRole", "Authorship",
    "House", "PublishedReview", "Accord", "DeclaredNote", "CompositionClaim", "Family",
    "Taxonomy", "RegulatoryRule", "RegulatoryTarget", "EvidenceSource", "Assertion",
  ],
};

function hasMembers(value: unknown, members: readonly string[]): boolean {
  return Array.isArray(value) && value.length === members.length && members.every((member) => value.includes(member));
}

type Vocabulary = z.infer<typeof fragranceVocabularySchema>;
type Relation = z.infer<typeof proposalOperations.addRelationType>;

export function fragrancePartitions(vocabulary: Vocabulary) {
  const partitions = structuredClone(FRAGRANCE_PARTITIONS);
  for (const term of vocabulary) {
    if (term.op === "addConcept" && term.termKind === "class") partitions[term.partition].push(term.termId);
  }
  return partitions;
}

export function nativeFragranceRelations(vocabulary: Vocabulary): Relation[] {
  return vocabulary.filter((term) => term.op === "addRelationType" &&
    term.fromTypes.length === 1 && term.toTypes.length === 1);
}

export function fragranceRelation(term: Relation) {
  function bound({ min, max }: Relation["incomingCardinality"]) {
    return { min, max: max === "unbounded" ? ("many" as const) : max };
  }

  return {
    source_types: term.fromTypes,
    target_types: term.toTypes,
    cardinality: { out: bound(term.outgoingCardinality), in: bound(term.incomingCardinality) },
  };
}

type SemanticsResult = { ok: true; termIds: string[] } | { ok: false; detail: string };

export function readFragranceSemantics(raw: Uint8Array, profile: NormalizedOntologyProfile, domainVersion: string): SemanticsResult {
  const fail = (detail: string): SemanticsResult => ({ ok: false, detail });
  const parsed = parseStrictIJson(raw);
  if (!parsed.ok) return fail(parsed.reason);
  const expanded = domainVersion === "0.2.0";
  if (!isRecord(parsed.value) || Object.keys(parsed.value).length !== (expanded ? 4 : 2)) {
    return fail(expanded ? "expected partitions, associations, definitions and vocabulary" : "expected partitions and associations");
  }
  const { partitions, associations, definitions } = parsed.value;
  const vocabulary = fragranceVocabularySchema.safeParse(expanded ? parsed.value.vocabulary : []);
  if (!vocabulary.success) return fail("invalid admitted vocabulary");
  if (expanded && (!isRecord(definitions) || Object.values(definitions).some((definition) =>
    typeof definition !== "string" || definition.trim().length === 0))) {
    return fail("invalid admitted definitions");
  }

  const expected = fragrancePartitions(vocabulary.data);
  const layers = Object.entries(expected);
  if (!isRecord(partitions) || Object.keys(partitions).length !== layers.length) {
    return fail("expected L1, L2, L3, L4 and shared partitions");
  }
  for (const [layer, members] of layers) {
    if (!hasMembers(partitions[layer], members)) return fail(`invalid ${layer} partition membership`);
  }
  const declared = Object.keys(profile.node_types);
  if (!hasMembers(declared, Object.values(expected).flat())) {
    return fail("partition membership does not match the native types");
  }
  if (!isRecord(associations) || Object.keys(associations).length !== 1 || !isRecord(associations.Fragrance)) {
    return fail("expected the Fragrance association");
  }
  const signature = associations.Fragrance;
  if (Object.keys(signature).length !== 3 || !hasMembers(signature.stimulus, ["Substance", "Material"]) ||
    signature.perceiverProfile !== "PerceiverProfile" || signature.stimulusContext !== "StimulusContext") {
    return fail("invalid Fragrance association signature");
  }

  const termIds = vocabulary.data.map(({ termId }) => termId);
  if (new Set(termIds).size !== termIds.length) return fail("duplicate admitted vocabulary term");
  if (expanded) {
    const relations = nativeFragranceRelations(vocabulary.data);
    if (!hasMembers(Object.keys(profile.relation_types), relations.map(({ termId }) => termId))) {
      return fail("admitted relations do not match the native types");
    }
    for (const term of relations) {
      const actual = profile.relation_types[term.termId]!;
      const expected = fragranceRelation(term);
      if (!hasMembers(actual.source_types, expected.source_types) ||
        !hasMembers(actual.target_types, expected.target_types) ||
        actual.cardinality?.out?.min !== expected.cardinality.out.min ||
        actual.cardinality?.out?.max !== expected.cardinality.out.max ||
        actual.cardinality?.in?.min !== expected.cardinality.in.min ||
        actual.cardinality?.in?.max !== expected.cardinality.in.max) {
        return fail(`invalid native relation ${term.termId}`);
      }
    }
  }
  return { ok: true, termIds };
}
