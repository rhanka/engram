import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach } from "vitest";
import { parse, stringify } from "yaml";

import { canonicalizeJcs, digestOfPreimage } from "../../src/authoring/index.js";
import { admitFragranceBatch, dryRunFragranceBatch } from "../../src/fragrance/proposal-admission.js";
import type { FragranceProposal } from "../../src/fragrance/proposal-schema.js";

export const root = new URL("../../profiles/fragrance/0.1.0/", import.meta.url);
export const snapshotBytes = readFileSync(new URL("base/base-revision.json", root), "utf8");
export const snapshot = JSON.parse(snapshotBytes);
export const baseRevision = digestOfPreimage(snapshot);
const registration = parse(readFileSync(new URL("fixtures/proposals/valid/proposeSourceRelease.proposal.yaml", root), "utf8")) as FragranceProposal;
const change = registration.changes[0]!;
if (change.op !== "proposeSourceRelease") throw new Error("expected registration fixture");
export const source = change;

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

export function setup() {
  const directory = mkdtempSync(join(tmpdir(), "fragrance-admission-"));
  directories.push(directory);
  const headPath = join(directory, "heads/fragrance/proposals/head.json");
  const trustPath = join(directory, "reviewers.json");
  const decisionsPath = join(directory, "decisions.json");
  mkdirSync(dirname(headPath), { recursive: true });
  writeFileSync(headPath, snapshotBytes);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(trustPath, JSON.stringify({ reviewer: publicKey.export({ type: "spki", format: "der" }).toString("base64") }));

  function proposalFile(proposal: FragranceProposal) {
    const path = join(directory, `${proposal.proposalId}.proposal.yaml`);
    writeFileSync(path, stringify(proposal, { aliasDuplicateObjects: false }));
    return path;
  }
  const first: FragranceProposal = { ...registration, baseRevision };
  const second: FragranceProposal = {
    ...first, proposalId: "FR-P-9008", changes: [{
      ...source, draft: {
        ...source.draft, sourceReleaseId: { kind: "new", localKey: "CatalogueTwo" }, edition: "2",
        previousReleaseId: source.draft.sourceReleaseId,
        upstreamSources: { state: "resolved", refs: [source.draft.sourceReleaseId] },
      },
    }],
  };
  const proposalPaths = [proposalFile(first), proposalFile(second)];
  const options = { headPath, trustPath, proposalPaths };

  function signApproval<T extends { format: string }>(decision: T, key: KeyObject = privateKey) {
    const signature = sign(null, Buffer.from(`${decision.format}\n${canonicalizeJcs(decision)}`), key).toString("base64");
    return { ...decision, signature };
  }

  function candidate(batchOptions = options) {
    const result = dryRunFragranceBatch(batchOptions);
    if (result.kind !== "candidate") throw new Error("expected a fresh candidate");
    return result.candidate;
  }
  function approvals(batch = candidate(), key = privateKey, reviewerId = "reviewer") {
    return batch.proposals.map(({ proposalDigest }) => {
      const decision = {
        format: "engram.fragrance-proposal-decision/0.1.0", proposalDigest,
        candidateDigest: digestOfPreimage(batch), baseRevision: batch.baseRevision, policyDigest: batch.policyDigest,
        reviewerId, cleanRoomAttested: true, publicEvidenceAttested: true, privacyAttested: true,
        decision: "accept", reviewedAt: "2026-12-25T00:00:00Z",
      };
      return signApproval(decision, key);
    });
  }
  function apply(decisions: unknown, batchOptions = options) {
    writeFileSync(decisionsPath, JSON.stringify(decisions));
    return admitFragranceBatch({ ...batchOptions, decisionsPath });
  }
  return { options, candidate, approvals, apply, first, second, proposalFile, decisionsPath, signApproval, privateKey };
}

