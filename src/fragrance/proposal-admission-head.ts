import { z } from "zod/v4";

import { digestOfPreimage, findImmutableRecord, isRecord } from "../authoring/index.js";
import { approvalSchema, HEAD_FORMAT, receiptSchema, type ProposalPin } from "./proposal-admission-schema.js";
import { proposalSnapshotSchema, readProposalSnapshot } from "./proposal-snapshot.js";

const recordSchema = z.strictObject({ receipt: receiptSchema, approvals: z.array(approvalSchema).min(1) });
const headSchema = z.strictObject({
  format: z.literal(HEAD_FORMAT),
  snapshot: proposalSnapshotSchema,
  journal: z.array(recordSchema).min(1),
});

type JournalRecord = z.infer<typeof recordSchema>;

export function readAdmissionHead(path: string) {
  const raw = readProposalSnapshot(path);
  if (isRecord(raw) && raw.format === HEAD_FORMAT) {
    const { snapshot, journal } = headSchema.parse(raw);
    let nextRevision: string | undefined;
    const recorded = new Set<string>();
    for (const { receipt, approvals } of journal) {
      if (nextRevision !== undefined && receipt.baseRevision !== nextRevision) throw new Error("invalid head journal chain");
      nextRevision = receipt.nextRevision;
      if (approvals.length !== receipt.proposals.length) throw new Error("incomplete head journal entry");
      for (const [index, { proposalId, proposalDigest }] of receipt.proposals.entries()) {
        const approval = approvals[index]!;
        if (recorded.has(proposalId) || approval.proposalDigest !== proposalDigest ||
          approval.candidateDigest !== receipt.candidateDigest || approval.baseRevision !== receipt.baseRevision) {
          throw new Error("invalid head journal proposal binding");
        }
        recorded.add(proposalId);
      }
    }
    if (nextRevision !== digestOfPreimage(snapshot) ||
      snapshot.admission?.previousRevision !== journal.at(-1)?.receipt.baseRevision) {
      throw new Error("head journal does not match the current snapshot");
    }
    return { snapshot, journal };
  }
  const snapshot = proposalSnapshotSchema.parse(raw);
  if (snapshot.admission) throw new Error("an admitted snapshot requires its head journal");
  return { snapshot, journal: [] as JournalRecord[] };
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
