// JSON shapes from GraphLM dream/cycle.rs and dream/utility.rs.
import { z } from "zod";

const text = z.string().min(1);
const digest = text.regex(/^sha256:[a-f0-9]{64}$/).length(71);
const digests = z.array(digest);
const uint = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const u32s = z.array(uint.max(0xFFFFFFFF));
const operator = z.enum(["merge", "abstract", "link", "supersede", "forget", "skip"]);
const patchStage = "propose->validate->dry-run->authorized-apply";
const captureStage = "validate->capture-encrypted-pending->request-admission";

export const evidence = z.strictObject({
  assertionId: text, factKey: text, rootDigest: digest, derivedFromRoots: digests.default([]),
  subject: text, predicate: text, object: text, scope: text, purpose: text, sourceRef: text,
  lifecycle: z.enum(["accepted_current", "historical", "accepted_disputed", "pending",
    "rejected", "withdrawn", "expired", "trust_invalid", "tombstoned"]),
  storedBytes: uint, expiresMs: uint, openObligation: z.boolean().default(false), paraphraseOf: text.optional(),
});
const candidate = z.strictObject({
  groupId: text, episodeId: text, roots: digests.min(1), split: z.enum(["train", "validation", "test"]),
  assignmentOverride: z.enum(["exposed", "withheld"]), assignmentProbabilityOverride: z.number().gt(0).max(1),
  expiresMs: uint, featureCutoff: uint, prefixTokens: u32s, selectedRecords: digests,
  outcome: z.strictObject({ cursor: text, reference: digest }).nullable(),
  actionScoreAllow: z.number(), actionScoreWithhold: z.number(), readCost: z.number().nonnegative(),
  addedStoredBytes: uint, eventKind: text, recommendedOperator: operator, operatorActionScore: z.number(),
  skipActionScore: z.number(), hasOpenObligation: z.boolean().optional(), dependencyFanout: uint.optional(),
  ageSteps: uint.optional(), priorNll: z.number().optional(), priorMissRate: z.number().optional(),
  sourceQuality: z.number().optional(), priorCorrectionObserved: z.boolean().optional(),
  operatorWriteCost: z.number().optional(), operatorTrainCost: z.number().optional(),
  operatorServeCost: z.number().optional(), targetAssertionIds: z.array(text).optional(),
  linkTargetId: text.optional(), supersedePredecessorId: text.optional(),
});
const trajectory = z.strictObject({
  trajectoryId: text, groupId: text, withheldRoots: digests, prefixIds: u32s, suffixIds: u32s,
  targetTokenId: uint.max(0xFFFFFFFF), allowSubject: text, withholdSubject: text,
});

export const cycle = z.strictObject({
  cycleId: text, operationId: text, nowMs: uint, baseDigest: digest, parentAdapterDigest: digest.nullable(),
  budgetSlots: uint, withdrawnRoots: digests, revokedManifests: digests, forceZeroChange: z.boolean(),
  candidateGroups: z.array(candidate).min(1).max(64), trajectories: z.array(trajectory),
});
export const admission = z.strictObject({
  schemaMajor: z.literal(1), cycleId: text, operationId: text, rawGraphDigest: digest, consolidatedGraphDigest: digest,
  zeroChange: z.boolean(), ontologyPatchStage: z.enum(["none", patchStage]),
  canonicalCaptureStage: z.enum(["none", captureStage]), proposalsSubmitted: uint.max(8),
  appliedCount: uint, rejectedCount: uint, adjudicationCount: uint, receiptDigest: digest,
  unsupportedAdmissions: z.literal(0), privateInputsInTraining: z.literal(0), futureLabelExposures: z.literal(0),
  decisions: z.array(z.strictObject({
    proposalId: text, groupId: text, operator, independentRootsAdded: uint, appliedToGraph: z.boolean(),
    decision: z.discriminatedUnion("verdict", [
      z.strictObject({ verdict: z.literal("accept") }),
      z.strictObject({ verdict: z.enum(["reject", "adjudication_required"]), reason: text }),
    ]),
  })),
});
