import { z } from "zod/v4";

import { digestOfPreimage, type NormalizedOntologyProfile } from "../authoring/index.js";
import { id, text } from "./proposal-schema-common.js";
import { proposalDigestSchema, proposalOperations } from "./proposal-schema.js";
import { checkTermReferences, declaration, nativeVocabulary } from "./proposal-terms.js";

// A digestible vocabulary view for structural checks and synthetic fixtures.
const snapshotSchema = z.strictObject({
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
});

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
  const parsed = snapshotSchema.parse(snapshot);
  const revision = digestOfPreimage(parsed);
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
