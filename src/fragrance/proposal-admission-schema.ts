import { z } from "zod/v4";

import { digest, graphId, natural, proposalId, text } from "./proposal-schema-common.js";
import { sourceReleaseDraft } from "./proposal-schema-registration.js";

export const CANDIDATE_FORMAT = "engram.fragrance-proposal-candidate/0.2.0";
export const DECISION_FORMAT = "engram.fragrance-proposal-decision/0.1.0";
export const HEAD_FORMAT = "engram.fragrance-proposal-head/0.2.0";
export const LEGACY_HEAD_FORMAT = "engram.fragrance-proposal-head/0.1.0";
export type GraphId = z.infer<typeof graphId>;

const reviewerId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
export const trustSchema = z.record(reviewerId, z.string().min(1).max(256));
export const approvalSchema = z.strictObject({
  format: z.literal(DECISION_FORMAT),
  proposalDigest: digest,
  candidateDigest: digest,
  baseRevision: digest,
  policyDigest: digest,
  reviewerId,
  cleanRoomAttested: z.literal(true),
  publicEvidenceAttested: z.literal(true),
  privacyAttested: z.literal(true),
  decision: z.literal("accept"),
  reviewedAt: z.iso.datetime({ offset: true }),
  signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
});
export type Approval = z.infer<typeof approvalSchema>;

export const sourceDependencySchema = z.strictObject({
  graphId,
  sourceReleaseId: text,
  metadataDigest: digest,
  releasePin: digest.optional(), // A graph-qualified input pin, when the proposal supplied one.
});
export type SourceDependency = z.infer<typeof sourceDependencySchema>;

export const sourceMetadataSchema = z.strictObject({
  graphId,
  resourceId: text,
  sourceReleaseId: text,
  metadataRevision: natural.min(1),
  draft: sourceReleaseDraft.omit({ resourceId: true, sourceReleaseId: true, previousReleaseId: true, upstreamSources: true }),
  previousRelease: sourceDependencySchema.optional(),
  upstream: z.array(sourceDependencySchema).nullable(),
  amendmentReason: text.optional(),
});
export type SourceMetadata = z.infer<typeof sourceMetadataSchema>;

export const sourcePatchSchema = sourceMetadataSchema.extend({
  metadataDigest: digest,
  clearanceStatus: z.literal("unverified"),
  permittedUses: z.tuple([]),
  clearedCoverage: z.tuple([]),
  policyDigest: digest,
});
export type SourcePatch = z.infer<typeof sourcePatchSchema>;

export const admissionStateSchema = z.strictObject({
  previousRevision: digest,
  reviewerTrust: z.strictObject({ digest, keys: trustSchema }),
  withdrawalEpoch: natural,
  sourceLedger: z.array(sourcePatchSchema.extend({
    decisionRef: digest,
    reviewedAt: approvalSchema.shape.reviewedAt,
  })),
  deprecations: z.array(z.strictObject({ termId: text, reason: text, replacementTermIds: z.array(text) })),
});
export type AdmissionState = z.infer<typeof admissionStateSchema>;

export const proposalPinSchema = z.strictObject({ proposalId, proposalDigest: digest });
export type ProposalPin = z.infer<typeof proposalPinSchema>;

const candidateSourcePatchSchema = z.strictObject({
  proposalId,
  changeIndex: natural,
  patch: sourcePatchSchema,
});
export type CandidateSourcePatch = z.infer<typeof candidateSourcePatchSchema>;

// Replay validates the fields it uses and hashes the whole signed preimage, including the plan fields it does not interpret.
export const recordedCandidateSchema = z.looseObject({
  format: z.literal(CANDIDATE_FORMAT),
  proposals: z.array(proposalPinSchema).min(1),
  baseRevision: digest,
  policyDigest: digest,
  profileBundleDigest: digest,
  snapshotContextDigest: digest,
  reviewerTrustDigest: digest,
  sourcePatches: z.array(candidateSourcePatchSchema),
  vocabularyDigest: digest,
  withdrawalEpoch: natural,
});

export const receiptSchema = z.strictObject({
  disposition: z.literal("admitted"),
  proposals: z.array(proposalPinSchema).min(1),
  candidateDigest: digest,
  baseRevision: digest,
  nextRevision: digest,
});
export type BatchReceipt = z.infer<typeof receiptSchema>;
