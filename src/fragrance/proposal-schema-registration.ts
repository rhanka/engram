import { z } from "zod/v4";

import { change, date, digest, existing, externalFact, graphId, local, operation, pointer, qualifiedSource, requestedUse, text, url } from "./proposal-schema-common.js";

const publicationDate = z.union([
  z.string().regex(/^[0-9]{4}(?:-(?:0[1-9]|1[0-2]))?$/),
  date,
]);
const sourceRef = z.union([existing, local]);

export const sourceReleaseDraft = z.strictObject({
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
export const sourceReleaseOperations = {
  proposeSourceRelease: registration.extend({
    op: z.literal("proposeSourceRelease"),
    draft: sourceReleaseDraft.extend({ sourceReleaseId: local }),
  }),
  amendSourceRelease: registration.extend({
    op: z.literal("amendSourceRelease"),
    draft: sourceReleaseDraft.extend({ resourceId: existing, sourceReleaseId: existing }),
    previousMetadataDigest: digest, reason: text,
  }),
};
