import { createPublicKey } from "node:crypto";
import { z } from "zod/v4";

import { digestOfPreimage, verifyMessage } from "../authoring/index.js";
import { approvalSchema, trustSchema, type Approval, type ProposalPin } from "./proposal-admission-schema.js";
import { readProposalSnapshot } from "./proposal-snapshot.js";

export function readReviewerTrust(path: string) {
  const trust = trustSchema.parse(readProposalSnapshot(path));
  if (!Object.keys(trust).length) throw new Error("reviewer trust list is empty");
  const keys = new Map(Object.entries(trust).map(([id, base64]) => {
    const der = Buffer.from(base64, "base64");
    let key;
    try {
      if (der.toString("base64") !== base64) throw new Error();
      key = createPublicKey({ key: der, format: "der", type: "spki" });
      if (key.asymmetricKeyType !== "ed25519" || !key.export({ format: "der", type: "spki" }).equals(der)) {
        throw new Error();
      }
    } catch {
      throw new Error("reviewer trust list contains an invalid Ed25519 public key");
    }
    return [id, key] as const;
  }));
  return { keys, trustDigest: digestOfPreimage(trust) };
}

export function readApprovals(path: string): Approval[] {
  const result = z.array(approvalSchema).safeParse(readProposalSnapshot(path));
  if (!result.success) throw new Error("invalid signed approval record or missing acceptance attestations");
  return result.data;
}

export function verifyApprovals(
  approvals: Approval[],
  candidate: { baseRevision: string; policyDigest: string; proposals: ProposalPin[] },
  candidateDigest: string,
  trust: ReturnType<typeof readReviewerTrust>,
): Approval[] {
  const byDigest = new Map(approvals.map((approval) => [approval.proposalDigest, approval]));
  if (approvals.length !== candidate.proposals.length || byDigest.size !== approvals.length) {
    throw new Error("admission requires one approval for every proposal in the batch");
  }
  return candidate.proposals.map(({ proposalDigest }) => {
    const approval = byDigest.get(proposalDigest);
    if (!approval || approval.candidateDigest !== candidateDigest ||
      approval.baseRevision !== candidate.baseRevision || approval.policyDigest !== candidate.policyDigest) {
      throw new Error("approval does not bind the current proposal, candidate, base and policy");
    }
    const { signature, ...unsigned } = approval;
    const key = trust.keys.get(approval.reviewerId);
    if (!key) throw new Error("approval reviewer is not trusted");
    if (Buffer.from(signature, "base64").toString("base64") !== signature ||
      !verifyMessage(approval.format, unsigned, key, signature)) {
      throw new Error("invalid signature on proposal approval");
    }
    return approval;
  });
}
