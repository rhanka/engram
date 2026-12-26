import type { NormalizedOntologyProfile } from "../authoring/index.js";
import type { AdmissionState } from "./proposal-admission-schema.js";
import type { FragranceProposalChange } from "./proposal-schema.js";
import type { proposalSnapshotSchema } from "./proposal-snapshot.js";
import { checkTermReferences, declaration, type Vocabulary } from "./proposal-terms.js";

export function planVocabulary(
  base: ReturnType<typeof proposalSnapshotSchema.parse>,
  profile: NormalizedOntologyProfile,
  published: Vocabulary,
  deprecations: AdmissionState["deprecations"],
) {
  const earlier = new Map<string, NonNullable<ReturnType<typeof declaration>>>();
  const vocabulary = [...base.vocabulary];
  const definitions = { ...base.definitions };
  const amended = new Set<string>();
  const deprecated = new Set(deprecations.map(({ termId }) => termId));
  const ranks = new Set<string>();

  function recordRank(term: NonNullable<ReturnType<typeof declaration>>): void {
    if (term.kind !== "value" || term.rank === undefined) return;
    const rank = JSON.stringify([term.valueSetId, term.rank]);
    if (ranks.has(rank)) throw new Error(`duplicate ordinal rank ${term.rank} in ${term.valueSetId}`);
    ranks.add(rank);
  }
  for (const term of published.values()) recordRank(term);

  function apply(change: FragranceProposalChange) {
    checkTermReferences(change, published, earlier, profile, (field, reason) => {
      throw new Error(`${change.op}.${field}: ${reason}`);
    });
    switch (change.op) {
      case "addConcept":
      case "addRelationType":
      case "addValueSet":
      case "addScale":
      case "addAttributeType": {
        if (published.has(change.termId) || earlier.has(change.termId)) throw new Error("duplicate vocabulary term");
        if (change.op === "addScale" && change.scaleSpec.kind === "numeric" && change.scaleSpec.unit !== "dimensionless") {
          throw new Error("numeric scale unit has no pinned unit registry entry");
        }
        const term = declaration(change)!;
        recordRank(term);
        earlier.set(change.termId, term);
        vocabulary.push(change);
        break;
      }
      case "amendDefinition":
        if (amended.has(change.termId)) throw new Error("a batch can amend a definition only once");
        amended.add(change.termId);
        definitions[change.termId] = change.definition;
        break;
      case "deprecateTerm": {
        const { termId, reason, replacementTermIds } = change;
        if (deprecated.has(termId)) throw new Error("term is already deprecated");
        const replacements = new Set(replacementTermIds);
        if (replacements.size !== replacementTermIds.length || replacements.has(termId)) {
          throw new Error("replacement terms must be distinct and exclude the deprecated term");
        }
        deprecated.add(termId);
        deprecations.push({ termId, reason, replacementTermIds });
        break;
      }
      default:
        throw new Error("a vocabulary batch requires vocabulary changes");
    }
  }

  function finish() {
    const members = new Set<string>();
    for (const term of [...published.values(), ...earlier.values()]) {
      if (term.kind === "value") members.add(term.valueSetId);
    }
    for (const [id, term] of earlier) {
      if (term.kind === "valueSet" && !members.has(id)) throw new Error(`value set ${id} must have a member`);
    }
    return { definitions, vocabulary, deprecations };
  }
  return { apply, finish };
}
