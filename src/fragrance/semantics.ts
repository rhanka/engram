import { isRecord } from "../model-schemas.js";
import { parseStrictIJson } from "../ontology-guardian/archi-shapes.js";
import type { NormalizedOntologyProfile } from "../types.js";

// Frozen fragrance@0.1.0 partition membership (r3 §3).
const PARTITIONS = {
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

export function checkFragranceSemantics(raw: Uint8Array, profile: NormalizedOntologyProfile): string | null {
  const parsed = parseStrictIJson(raw);
  if (!parsed.ok) return parsed.reason;
  if (!isRecord(parsed.value) || Object.keys(parsed.value).length !== 2) {
    return "expected partitions and associations";
  }
  const { partitions, associations } = parsed.value;
  const layers = Object.entries(PARTITIONS);
  if (!isRecord(partitions) || Object.keys(partitions).length !== layers.length) {
    return "expected L1, L2, L3, L4 and shared partitions";
  }
  for (const [layer, members] of layers) {
    if (!hasMembers(partitions[layer], members)) return `invalid ${layer} partition membership`;
  }
  const declared = Object.keys(profile.node_types);
  if (!hasMembers(declared, Object.values(PARTITIONS).flat())) {
    return "partition membership does not match the native types";
  }
  if (!isRecord(associations) || Object.keys(associations).length !== 1 || !isRecord(associations.Fragrance)) {
    return "expected the Fragrance association";
  }
  const signature = associations.Fragrance;
  if (Object.keys(signature).length !== 3 || !hasMembers(signature.stimulus, ["Substance", "Material"]) ||
    signature.perceiverProfile !== "PerceiverProfile" || signature.stimulusContext !== "StimulusContext") {
    return "invalid Fragrance association signature";
  }
  return null;
}
