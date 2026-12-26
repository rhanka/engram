import { readFileSync } from "node:fs";
import { z } from "zod/v4";

import { digestOfPreimage, parseStrictIJson, type NormalizedOntologyProfile } from "../authoring/index.js";
import { admissionStateSchema } from "./proposal-admission-schema.js";
import { id, text } from "./proposal-schema-common.js";
import { FRAGRANCE_PROPOSAL_TARGET, proposalDigestSchema, proposalOperations } from "./proposal-schema.js";
import { checkTermReferences, declaration, nativeVocabulary, publishedDefinitionDigest } from "./proposal-terms.js";
import { resolveFragranceRelease } from "./release.js";

// The bundle supplies native vocabulary. Synthetic snapshots predate the corpus and policy pins.
export const proposalSnapshotSchema = z.strictObject({
  format: z.literal("engram.fragrance-proposal-snapshot/0.1.0"),
  name: text,
  profileBundleDigest: proposalDigestSchema,
  definitions: z.record(id, text),
  vocabulary: z.array(z.union([
    proposalOperations.addConcept,
    proposalOperations.addRelationType,
    proposalOperations.addValueSet,
    proposalOperations.addScale,
    proposalOperations.addAttributeType,
  ])),
  corpus: z.strictObject({ entities: z.tuple([]), assertions: z.tuple([]) }).optional(),
  policyDigest: proposalDigestSchema.optional(),
  admission: admissionStateSchema.optional(),
}).refine(({ corpus, policyDigest }) => (corpus === undefined) === (policyDigest === undefined), {
  message: "base snapshot must provide corpus and policyDigest together",
});

export interface FragranceProposalCheckOptions {
  readonly profilesRoot?: string;
  /** Expected combined profile/corpus/policy revision, from a trusted input. */
  readonly baseRevision?: string;
  /** Published snapshot supplied by the caller. Its canonical digest is the expected pin. */
  readonly baseSnapshot?: unknown;
}

export function readProposalSnapshot(path: string, description = "base snapshot"): unknown {
  const parsed = parseStrictIJson(readFileSync(path));
  if (!parsed.ok) throw new Error(`Invalid ${description} in ${path}: ${parsed.reason}`);
  return parsed.value;
}

export function resolveFragranceProposalBase(options: FragranceProposalCheckOptions) {
  const base = resolveFragranceRelease(FRAGRANCE_PROPOSAL_TARGET, options);
  if (!base.ok) throw new Error(`Cannot verify ${FRAGRANCE_PROPOSAL_TARGET}: ${base.detail}`);
  const { profile } = base.release;
  return { profile, releaseDirectory: base.release.directory, ...resolveProposalSnapshot(base.release, options.baseRevision, options.baseSnapshot) };
}

export function getFragranceDefinitionDigest(termId: string, baseSnapshot: unknown, profilesRoot?: string): string {
  const { terms } = resolveFragranceProposalBase({ baseSnapshot, profilesRoot });
  const digest = publishedDefinitionDigest(terms, termId);
  if (digest === undefined) throw new Error(`${termId} has no published definition`);
  return digest;
}

export function resolveProposalSnapshot(
  base: { profile: NormalizedOntologyProfile; bundleDigest: string },
  pin: string | undefined,
  snapshot: unknown,
) {
  const terms = nativeVocabulary(base.profile);
  if (snapshot === undefined) {
    if (!pin) throw new Error("an expected baseRevision or a base snapshot is required");
    return { terms, revision: proposalDigestSchema.parse(pin) };
  }
  const parsed = proposalSnapshotSchema.parse(snapshot);
  const revision = digestOfPreimage(snapshot);
  if (parsed.profileBundleDigest !== base.bundleDigest) throw new Error("base snapshot pins a different profile bundle");
  if (pin !== undefined && pin !== revision) throw new Error("base snapshot does not match the expected snapshot digest");
  for (const change of parsed.vocabulary) {
    if (terms.has(change.termId)) throw new Error(`base snapshot redeclares ${change.termId}`);
    checkTermReferences(change, terms, terms, base.profile, (field, reason) => {
      throw new Error(`base snapshot vocabulary ${change.termId}.${field}: ${reason}`);
    });
    terms.set(change.termId, declaration(change)!);
  }
  for (const [id, definition] of Object.entries(parsed.definitions)) {
    const term = terms.get(id);
    if (!term) throw new Error(`base snapshot defines unknown term ${id}`);
    terms.set(id, { ...term, definition });
  }
  return { terms, revision };
}
