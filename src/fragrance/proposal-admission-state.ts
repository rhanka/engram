import { digestOfPreimage } from "../authoring/index.js";
import type { ReviewerTrust } from "./proposal-admission-decision.js";
import type { AdmissionState, Approval, CandidateSourcePatch, ProposalPin } from "./proposal-admission-schema.js";
import type { proposalSnapshotSchema } from "./proposal-snapshot.js";

type Snapshot = ReturnType<typeof proposalSnapshotSchema.parse>;

// The vocabulary and admission state are verified separately from the snapshot metadata.
export function admissionSnapshotContextDigest({ format, name, profileBundleDigest, corpus, policyDigest }: Snapshot): string {
  return digestOfPreimage({ format, name, profileBundleDigest, corpus, policyDigest });
}

export function admissionTrustBinding(trust: ReviewerTrust, approvals: Approval[]): AdmissionState["reviewerTrust"] {
  return {
    digest: trust.trustDigest,
    keys: Object.fromEntries(approvals.map(({ reviewerId }) => [reviewerId, trust.encodedKeys[reviewerId]!])),
  };
}

export function approvedSourceRows(
  candidate: { proposals: ProposalPin[]; sourcePatches: CandidateSourcePatch[] },
  approvals: Approval[],
): AdmissionState["sourceLedger"] {
  const byProposal = new Map(candidate.proposals.map(({ proposalId }, index) => [proposalId, approvals[index]!]));
  return candidate.sourcePatches.map(({ proposalId, patch }) => {
    const approval = byProposal.get(proposalId);
    if (!approval) throw new Error("source patch has no corresponding approval");
    return { ...patch, decisionRef: digestOfPreimage(approval), reviewedAt: approval.reviewedAt };
  });
}
