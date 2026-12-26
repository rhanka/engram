import { createPublicKey, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { digestOfPreimage, signMessage } from "../authoring/index.js";
import { parseReviewerTrust, readReviewerTrust } from "./proposal-admission-decision.js";
import { approvalSchema, DECISION_FORMAT, type Approval } from "./proposal-admission-schema.js";
import { prepareFragranceBatch, readBatchProposal, readFragranceAdmissionHead } from "./proposal-admission.js";
import { readFragranceReviewerKey } from "./proposal-reviewer-key.js";

export const reviewerAttestations = [
  ["attestCleanRoom", "--attest-clean-room", "The proposed material was independently authored without copying source expression."],
  ["attestPublicEvidence", "--attest-public-evidence", "Any evidence relied on is publicly accessible and supports the proposal."],
  ["attestPrivacy", "--attest-privacy", "The batch has been reviewed for privacy and discloses no private or personal information."],
] as const;

export type FragranceSignOptions = {
  head: string;
  key: string;
  out: string;
  reviewerId: string;
  trustedReviewers?: string;
} & Partial<Record<(typeof reviewerAttestations)[number][0], boolean>>;

function inspectProposal(path: string) {
  try {
    const entry = readBatchProposal(path);
    const counts = new Map<string, number>();
    const terms = new Set<string>();
    for (const change of entry.proposal.changes) {
      counts.set(change.op, (counts.get(change.op) ?? 0) + 1);
      if ("termId" in change) terms.add(change.termId);
    }
    const operations = [...counts].map(([op, count]) => `${op}=${count}`).join(", ");
    return { entry, summary: `${path} | ${entry.proposal.proposalId} | ${operations} | terms: ${[...terms].join(", ") || "none"}` };
  } catch (error) {
    return { error, summary: `${path} | Refusal: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function publishApprovals(path: string, approvals: Approval[]): void {
  const temporary = join(dirname(path), `.fragrance-approvals-${randomUUID()}.tmp`);
  const fd = openSync(temporary, "wx");
  try {
    try {
      writeFileSync(fd, `${JSON.stringify(approvals, null, 2)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // Publish the entire file in one step without replacing an existing path.
    linkSync(temporary, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`${path}: output file already exists`);
    throw error;
  } finally {
    unlinkSync(temporary);
  }
}

export function signFragranceBatch(
  options: FragranceSignOptions, proposalPaths: readonly string[], profilesRoot: string, print: (summary: string) => void,
): boolean {
  const files = proposalPaths.map(inspectProposal);
  let baseRevision: string | undefined;
  let candidateDigest: string | undefined;
  let privateKey: ReturnType<typeof readFragranceReviewerKey> | undefined;
  let prepared: ReturnType<typeof prepareFragranceBatch>;
  const printSummary = (refusal?: string) => print([
    `Base revision: ${baseRevision ?? "unavailable"}`,
    `Candidate digest: ${candidateDigest ?? "unavailable"}`,
    ...files.map(({ summary }) => `  ${summary}`),
    ...(refusal ? [`Refusal: ${refusal}`] : []),
    "Required reviewer attestations:",
    ...reviewerAttestations.map(([, flag, meaning]) => `  ${flag} — ${meaning}`),
    "The signature grants no rights over sources.",
  ].join("\n"));

  try {
    if (!approvalSchema.shape.reviewerId.safeParse(options.reviewerId).success) throw new Error("invalid reviewer ID");
    let trust;
    if (options.trustedReviewers !== undefined) {
      trust = readReviewerTrust(options.trustedReviewers);
    } else {
      privateKey = readFragranceReviewerKey(options.key);
      const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64");
      trust = parseReviewerTrust({ [options.reviewerId]: spki }, "derived reviewer trust list");
    }
    const head = readFragranceAdmissionHead(options.head, trust);
    baseRevision = digestOfPreimage(head.snapshot);
    const batch = files.map((file) => {
      if ("error" in file) throw file.error;
      return file.entry;
    });
    prepared = prepareFragranceBatch(head, batch, trust, profilesRoot);
    if (prepared.kind === "replay") throw new Error("batch was already admitted. Use the recorded approvals for replay");
    candidateDigest = prepared.candidateDigest;
  } catch (error) {
    printSummary(error instanceof Error ? error.message : String(error));
    return false;
  }

  printSummary();
  const missing = reviewerAttestations.filter(([option]) => options[option] !== true);
  if (missing.length) {
    print(`Dry run. No approvals written. Missing ${missing.map(([, flag]) => flag).join(", ")}.`);
    return true;
  }
  privateKey ??= readFragranceReviewerKey(options.key);
  const trustedKey = prepared.trust.keys.get(options.reviewerId);
  if (!trustedKey || !trustedKey.equals(createPublicKey(privateKey))) {
    throw new Error(`private key does not match the trusted public key for reviewer ${options.reviewerId}`);
  }

  const { candidate } = prepared;
  const reviewedAt = new Date().toISOString();
  const approvals: Approval[] = candidate.proposals.map(({ proposalDigest }) => {
    const unsigned = {
      format: DECISION_FORMAT, proposalDigest, candidateDigest: prepared.candidateDigest,
      baseRevision: candidate.baseRevision, policyDigest: candidate.policyDigest,
      reviewerId: options.reviewerId, cleanRoomAttested: true, publicEvidenceAttested: true, privacyAttested: true,
      decision: "accept", reviewedAt,
    } as const;
    return { ...unsigned, signature: signMessage(DECISION_FORMAT, unsigned, privateKey) };
  });
  publishApprovals(options.out, approvals);
  print(`Wrote ${approvals.length} signed approval(s) to ${options.out}.`);
  return true;
}
