import { z } from "zod/v4";

import { digestOfPreimage, findImmutableRecord, isRecord } from "../authoring/index.js";
import { parseReviewerTrust, verifyApprovals, type ReviewerTrust } from "./proposal-admission-decision.js";
import {
  approvalSchema, HEAD_FORMAT, LEGACY_HEAD_FORMAT, receiptSchema, recordedCandidateSchema, trustSchema,
  type AdmissionState, type ProposalPin,
} from "./proposal-admission-schema.js";
import { admissionSnapshotContextDigest, admissionTrustBinding, approvedSourceRows } from "./proposal-admission-state.js";
import { proposalSnapshotSchema, readProposalSnapshot } from "./proposal-snapshot.js";

const recordSchema = z.strictObject({
  receipt: receiptSchema,
  candidate: recordedCandidateSchema,
  reviewerTrust: trustSchema,
  approvals: z.array(approvalSchema).min(1),
});
const headSchema = z.strictObject({
  format: z.literal(HEAD_FORMAT),
  snapshot: proposalSnapshotSchema,
  journal: z.array(recordSchema).min(1),
});

type JournalRecord = z.infer<typeof recordSchema>;

export function readAdmissionHead(path: string, operatorTrust: ReviewerTrust) {
  const raw = readProposalSnapshot(path, "admission head");
  if (isRecord(raw) && raw.format === LEGACY_HEAD_FORMAT) {
    throw new Error("legacy admission head has no verifiable reviewer trust binding");
  }
  if (isRecord(raw) && raw.format === HEAD_FORMAT) {
    const head = headSchema.parse(raw);
    verifyJournal(head, operatorTrust, path);
    return head;
  }
  const snapshot = proposalSnapshotSchema.parse(raw);
  if (snapshot.admission) throw new Error("an admitted snapshot requires its head journal");
  return { snapshot, journal: [] as JournalRecord[] };
}

function verifyJournal({ snapshot, journal }: z.infer<typeof headSchema>, operatorTrust: ReviewerTrust, path: string): void {
  const { admission, definitions, vocabulary } = snapshot;
  if (!admission || !snapshot.corpus || !snapshot.policyDigest) {
    throw new Error("admission head snapshot requires admission state, corpus and policy");
  }
  const contextDigest = admissionSnapshotContextDigest(snapshot);
  const recorded = new Set<string>();
  const sourceLedger: AdmissionState["sourceLedger"] = [];
  let nextRevision: string | undefined;
  let latestTrust: AdmissionState["reviewerTrust"] | undefined;
  for (const [index, { receipt, candidate, reviewerTrust, approvals }] of journal.entries()) {
    if (nextRevision !== undefined && receipt.baseRevision !== nextRevision) throw new Error("invalid head journal chain");
    nextRevision = receipt.nextRevision;
    if (candidate.baseRevision !== receipt.baseRevision || digestOfPreimage(candidate) !== receipt.candidateDigest ||
      digestOfPreimage(candidate.proposals) !== digestOfPreimage(receipt.proposals)) {
      throw new Error("invalid head journal candidate binding");
    }
    if (candidate.policyDigest !== snapshot.policyDigest || candidate.profileBundleDigest !== snapshot.profileBundleDigest ||
      candidate.snapshotContextDigest !== contextDigest) {
      throw new Error("head journal candidate does not bind the snapshot context and policy");
    }
    const historicalTrust = parseReviewerTrust(reviewerTrust, `${path} journal entry ${index + 1}`);
    if (candidate.reviewerTrustDigest !== historicalTrust.trustDigest) {
      throw new Error("head journal candidate does not bind the recorded reviewer trust list");
    }
    for (const { reviewerId } of approvals) {
      if (!historicalTrust.keys.has(reviewerId) || !operatorTrust.keys.has(reviewerId) ||
        historicalTrust.encodedKeys[reviewerId] !== operatorTrust.encodedKeys[reviewerId]) {
        throw new Error(`recorded approval reviewer ${reviewerId} and key must be present in both trust lists`);
      }
    }
    const verified = verifyApprovals(approvals, candidate, receipt.candidateDigest, historicalTrust);
    if (verified.some((approval, approvalIndex) => approval !== approvals[approvalIndex])) {
      throw new Error("invalid head journal approval order");
    }
    for (const { proposalId } of candidate.proposals) {
      if (recorded.has(proposalId)) throw new Error("invalid head journal proposal binding");
      recorded.add(proposalId);
    }
    for (const row of approvedSourceRows(candidate, verified)) sourceLedger.push(row);
    latestTrust = admissionTrustBinding(historicalTrust, verified);
  }
  const { receipt, candidate } = journal.at(-1)!;
  if (admission.previousRevision !== receipt.baseRevision ||
    admission.withdrawalEpoch !== candidate.withdrawalEpoch || nextRevision !== digestOfPreimage(snapshot) ||
    digestOfPreimage(admission.reviewerTrust) !== digestOfPreimage(latestTrust!) ||
    digestOfPreimage(admission.sourceLedger) !== digestOfPreimage(sourceLedger) ||
    digestOfPreimage({ definitions, vocabulary, deprecations: admission.deprecations }) !== candidate.vocabularyDigest) {
    throw new Error("head journal does not match the current snapshot");
  }
}

/** Only an identical, ordered batch can replay a completed admission. */
export function replayAdmission(journal: JournalRecord[], proposals: ProposalPin[]): JournalRecord | undefined {
  const index = new Map(journal.flatMap((record) => record.receipt.proposals.map((proposal) =>
    [proposal.proposalId, { record, digest: proposal.proposalDigest }] as const)));
  const matches = proposals.map(({ proposalDigest, proposalId }) => findImmutableRecord(index.get(proposalId), proposalDigest,
    (known) => known.digest, () => { throw new Error(`${proposalId} already recorded with a different digest`); }));
  const recorded = matches.find((match) => match !== undefined)?.record;
  if (recorded && digestOfPreimage(recorded.receipt.proposals) !== digestOfPreimage(proposals)) {
    throw new Error("partial replay or reordering of an admitted batch");
  }
  return recorded;
}
