import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { digestOfPreimage, syncVisibleReceipt, withCorpusHeadFence, writeDurable } from "../authoring/index.js";
import { buildFragranceCandidate, resolveAdmissionBase, type FragranceBatchOptions } from "./proposal-candidate.js";
import { readAdmissionHead, replayAdmission } from "./proposal-admission-head.js";
import { readApprovals, readReviewerTrust, verifyApprovals, type ReviewerTrust } from "./proposal-admission-decision.js";
import { HEAD_FORMAT, type Approval, type BatchReceipt } from "./proposal-admission-schema.js";
import { admissionTrustBinding, approvedSourceRows } from "./proposal-admission-state.js";
import { loadFragranceProposal } from "./proposal.js";

export function readBatchProposal(path: string) {
  if (!lstatSync(path).isFile()) throw new Error(`${basename(path)}: proposal must be a regular file`);
  const parsed = loadFragranceProposal(path);
  if (!parsed.ok) throw new Error(`${basename(path)}: ${parsed.reasons.join(", ")}`);
  const { proposal, proposalDigest } = parsed;
  return { proposal, proposalDigest };
}

type Batch = readonly ReturnType<typeof readBatchProposal>[];

function proposalPins(batch: Batch) {
  const seen = new Set<string>();
  if (!batch.length) throw new Error("a batch requires at least one proposal");
  return batch.map(({ proposal: { proposalId }, proposalDigest }) => {
    if (seen.has(proposalId)) throw new Error(`duplicate proposal ID ${proposalId}`);
    seen.add(proposalId);
    return { proposalId, proposalDigest };
  });
}

export function readFragranceAdmissionHead(path: string, trust: ReviewerTrust) {
  if (!lstatSync(path).isFile()) throw new Error("admission head must be a regular file");
  return readAdmissionHead(path, trust);
}

export function prepareFragranceBatch(
  head: ReturnType<typeof readFragranceAdmissionHead>, batch: Batch, trust: ReviewerTrust, profilesRoot?: string,
) {
  const proposals = proposalPins(batch);
  const recorded = replayAdmission(head.journal, proposals);
  if (recorded) {
    resolveAdmissionBase(head.snapshot, digestOfPreimage(head.snapshot), profilesRoot);
    return { kind: "replay" as const, recorded };
  }
  return { kind: "candidate" as const, head, ...buildFragranceCandidate(profilesRoot, head.snapshot, batch, proposals, trust), trust };
}

function prepare(options: FragranceBatchOptions) {
  const trust = readReviewerTrust(options.trustPath);
  const head = readFragranceAdmissionHead(options.headPath, trust);
  return prepareFragranceBatch(head, options.proposalPaths.map(readBatchProposal), trust, options.profilesRoot);
}

export function dryRunFragranceBatch(options: FragranceBatchOptions) {
  const result = prepare(options);
  if (result.kind === "replay") return { kind: "replay" as const, receipt: result.recorded.receipt };
  const { candidate, candidateDigest } = result;
  return { kind: "candidate" as const, candidate, candidateDigest };
}

function approvalDigests(approvals: Approval[]): string {
  return digestOfPreimage(approvals.map(digestOfPreimage).sort());
}

export async function admitFragranceBatch(
  options: FragranceBatchOptions & { readonly decisionsPath: string },
): Promise<BatchReceipt> {
  const headPath = join(realpathSync(dirname(options.headPath)), basename(options.headPath));
  return withCorpusHeadFence(headPath, () => {
    const result = prepare({ ...options, headPath });
    const submitted = readApprovals(options.decisionsPath);
    if (result.kind === "replay") {
      if (approvalDigests(submitted) !== approvalDigests(result.recorded.approvals)) {
        throw new Error("replay requires the recorded batch approvals");
      }
      syncVisibleReceipt(headPath);
      return result.recorded.receipt;
    }
    const { candidate, candidateDigest, head, nextVocabulary, trust } = result;
    const approvals = verifyApprovals(submitted, candidate, candidateDigest, trust);
    const sourceLedger = [...(head.snapshot.admission?.sourceLedger ?? []), ...approvedSourceRows(candidate, approvals)];
    const { definitions, vocabulary, deprecations } = nextVocabulary;
    const snapshot = {
      ...head.snapshot, definitions, vocabulary,
      admission: {
        previousRevision: candidate.baseRevision,
        reviewerTrust: admissionTrustBinding(trust, approvals),
        withdrawalEpoch: candidate.withdrawalEpoch,
        sourceLedger, deprecations,
      },
    };
    const receipt: BatchReceipt = {
      disposition: "admitted", proposals: candidate.proposals, candidateDigest,
      baseRevision: candidate.baseRevision, nextRevision: digestOfPreimage(snapshot),
    };
    writeDurable(headPath, {
      format: HEAD_FORMAT, snapshot,
      journal: [...head.journal, { receipt, candidate, reviewerTrust: trust.encodedKeys, approvals }],
    }, "head");
    return receipt;
  });
}
