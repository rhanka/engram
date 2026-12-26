import { generateKeyPairSync } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestOfPreimage } from "../src/authoring/index.js";
import { admitFragranceBatch, dryRunFragranceBatch } from "../src/fragrance/proposal-admission.js";
import { setup, source } from "./helpers/fragrance-admission.js";

describe("recorded approvals", () => {
  it.each([
    ["the review's forged approval", { reviewerId: "reviewer-1", policyDigest: "0".repeat(64), signature: "A".repeat(86) + "==" }],
    ["an invalid signature", { signature: "A".repeat(86) + "==" }],
    ["an untrusted reviewer", { reviewerId: "reviewer-1" }],
    ["a different policy digest", { policyDigest: "0".repeat(64) }],
    ["a different base revision", { baseRevision: "0".repeat(64) }],
    ["a different candidate digest", { candidateDigest: "0".repeat(64) }],
  ])("refuses %s on head load and replay", async (_case, changes) => {
    const { options, approvals, apply, signApproval } = setup();
    await apply(approvals());
    const head = JSON.parse(readFileSync(options.headPath, "utf8"));
    const [{ receipt, approvals: recorded }] = head.journal;
    const { signature: _signature, ...unsigned } = recorded[0];
    recorded[0] = "signature" in changes ? { ...unsigned, ...changes } : signApproval({ ...unsigned, ...changes });
    head.snapshot.admission.previousRevision = receipt.baseRevision;
    receipt.nextRevision = digestOfPreimage(head.snapshot);
    const modified = JSON.stringify(head);
    writeFileSync(options.headPath, modified);
    expect(() => dryRunFragranceBatch(options)).toThrow(/approval|proposal binding/);
    await expect(apply(recorded)).rejects.toThrow(/approval|proposal binding/);
    expect(readFileSync(options.headPath, "utf8")).toBe(modified);
  });

  it.each([
    ["deleted", /ENOENT.*reviewers\.json/],
    ["substituted", /recorded approval reviewer.*trust lists/],
  ])("refuses replay when the authorizing trust file is %s", async (change, reason) => {
    const { options, approvals, apply } = setup();
    const accepted = approvals();
    await apply(accepted);
    if (change === "deleted") {
      unlinkSync(options.trustPath);
    } else {
      const { publicKey } = generateKeyPairSync("ed25519");
      writeFileSync(options.trustPath, JSON.stringify({ reviewer: publicKey.export({ type: "spki", format: "der" }).toString("base64") }));
    }
    expect(() => dryRunFragranceBatch(options)).toThrow(reason);
    await expect(apply(accepted)).rejects.toThrow(reason);
  });

  it("pins the original trust list and allows a new key under a new ID while the old key remains trusted", async () => {
    const { options, first, proposalFile, candidate, approvals, apply } = setup();
    const trust = JSON.parse(readFileSync(options.trustPath, "utf8"));
    const trustDigest = digestOfPreimage(trust);
    const accepted = approvals();
    const receipt = await apply(accepted);
    const head = JSON.parse(readFileSync(options.headPath, "utf8"));
    expect(head.journal[0].reviewerTrust).toEqual(trust);
    expect(head.journal[0].candidate.reviewerTrustDigest).toBe(trustDigest);
    expect(head.snapshot.admission.reviewerTrust).toEqual({ digest: trustDigest, keys: trust });

    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const nextKey = publicKey.export({ type: "spki", format: "der" }).toString("base64");
    writeFileSync(options.trustPath, JSON.stringify({ ...trust, successor: nextKey }));
    expect(await apply(accepted)).toEqual(receipt);
    const next = {
      ...options,
      proposalPaths: [proposalFile({
        ...first, proposalId: "FR-P-9012", baseRevision: receipt.nextRevision,
        changes: [{ ...source, draft: { ...source.draft, edition: "3" } }],
      })],
    };
    const nextApprovals = approvals(candidate(next), privateKey, "successor");
    const nextReceipt = await apply(nextApprovals, next);
    expect(await apply(accepted)).toEqual(receipt);
    expect(await apply(nextApprovals, next)).toEqual(nextReceipt);
    const twoBatchHead = readFileSync(options.headPath, "utf8");
    const forged = JSON.parse(twoBatchHead);
    expect(forged.snapshot.admission.reviewerTrust).toEqual({
      digest: digestOfPreimage({ ...trust, successor: nextKey }), keys: { successor: nextKey },
    });
    forged.journal[0].approvals[0].signature = "A".repeat(86) + "==";
    writeFileSync(options.headPath, JSON.stringify(forged));
    expect(() => dryRunFragranceBatch(next)).toThrow(/signature/);
    await expect(apply(nextApprovals, next)).rejects.toThrow(/signature/);
    writeFileSync(options.headPath, twoBatchHead);
    writeFileSync(options.trustPath, JSON.stringify({ successor: nextKey }));
    expect(() => dryRunFragranceBatch(next)).toThrow(/reviewer.*trust/i);
  });

  it("refuses a rewritten trust list even when its altered digest is copied to the candidate and snapshot", async () => {
    const { options, approvals, apply } = setup();
    await apply(approvals());
    const head = JSON.parse(readFileSync(options.headPath, "utf8"));
    const [entry] = head.journal;
    expect(entry.candidate).toBeDefined();
    const { publicKey } = generateKeyPairSync("ed25519");
    entry.reviewerTrust = {
      ...entry.reviewerTrust,
      other: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    };
    const trustDigest = digestOfPreimage(entry.reviewerTrust);
    entry.candidate.reviewerTrustDigest = trustDigest;
    head.snapshot.admission.reviewerTrust.digest = trustDigest;
    entry.receipt.candidateDigest = digestOfPreimage(entry.candidate);
    entry.receipt.nextRevision = digestOfPreimage(head.snapshot);
    for (const approval of entry.approvals) approval.candidateDigest = entry.receipt.candidateDigest;
    writeFileSync(options.headPath, JSON.stringify(head));
    expect(() => dryRunFragranceBatch(options)).toThrow(/signature/);
  });

  it.each([
    ["metadata", (snapshot) => { snapshot.name = "Rewritten head"; }],
    ["source ledger", (snapshot) => { snapshot.admission.sourceLedger[0].draft.title = "Rewritten source"; }],
    ["vocabulary", (snapshot) => { snapshot.definitions.Unsigned = "Rewritten definitions"; }],
  ] as const)("refuses rewritten snapshot %s with a recomputed receipt digest", async (_case, tamper) => {
    const { options, approvals, apply } = setup();
    await apply(approvals());
    const head = JSON.parse(readFileSync(options.headPath, "utf8"));
    tamper(head.snapshot);
    head.journal[0].receipt.nextRevision = digestOfPreimage(head.snapshot);
    writeFileSync(options.headPath, JSON.stringify(head));
    expect(() => dryRunFragranceBatch(options)).toThrow(/snapshot/);
  });

  it("refuses legacy heads that lack a signed trust binding", async () => {
    const { options, approvals, apply } = setup();
    await apply(approvals());
    const head = JSON.parse(readFileSync(options.headPath, "utf8"));
    head.format = "engram.fragrance-proposal-head/0.1.0";
    delete head.snapshot.admission.reviewerTrust;
    for (const entry of head.journal) {
      delete entry.candidate;
      delete entry.reviewerTrust;
    }
    head.journal[0].receipt.nextRevision = digestOfPreimage(head.snapshot);
    writeFileSync(options.headPath, JSON.stringify(head));
    expect(() => dryRunFragranceBatch(options)).toThrow(/legacy admission head/);
  });
});

it.each([
  ["malformed JSON", "{", "["],
  ["invalid records", "[]", "{}"],
])("names the trust or decisions file for %s", async (_case, trustInput, decisionsInput) => {
  const { options, approvals, decisionsPath } = setup();
  const trust = readFileSync(options.trustPath);
  approvals();
  writeFileSync(options.trustPath, trustInput);
  expect(() => dryRunFragranceBatch(options)).toThrow(options.trustPath);
  writeFileSync(options.trustPath, trust);
  writeFileSync(decisionsPath, decisionsInput);
  await expect(admitFragranceBatch({ ...options, decisionsPath })).rejects.toThrow(decisionsPath);
});
