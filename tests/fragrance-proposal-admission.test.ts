import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestOfPreimage } from "../src/authoring/index.js";
import { admitFragranceBatch, dryRunFragranceBatch } from "../src/fragrance/proposal-admission.js";
import { baseRevision, setup, snapshot, snapshotBytes, source } from "./helpers/fragrance-admission.js";

describe("fragrance atomic proposal admission", () => {
  it("admits two dependent registrations in order and returns the recorded result on replay", async () => {
    const { options, candidate, approvals, apply, first, proposalFile } = setup();
    const batch = candidate();
    expect(candidate()).toEqual(batch);
    expect(readFileSync(options.headPath, "utf8")).toBe(snapshotBytes);
    const accepted = approvals(batch);
    const receipt = await apply(accepted);
    const head = JSON.parse(readFileSync(options.headPath, "utf8"));
    expect(receipt.nextRevision).toBe(digestOfPreimage(head.snapshot));
    expect(receipt.nextRevision).not.toBe(baseRevision);
    const [a, b] = head.snapshot.admission.sourceLedger;
    expect(a.clearanceStatus).toBe("unverified");
    expect(a.permittedUses).toEqual([]);
    expect(b.resourceId).toBe(a.resourceId);
    expect(b.previousRelease).toMatchObject({ sourceReleaseId: a.sourceReleaseId, metadataDigest: a.metadataDigest });
    expect(b.upstream[0]).toEqual(b.previousRelease);
    expect(await apply(accepted)).toEqual(receipt);
    expect(dryRunFragranceBatch(options)).toEqual({ kind: "replay", receipt });
    await expect(admitFragranceBatch({ ...options, proposalPaths: options.proposalPaths.slice(0, 1), decisionsPath: "" }))
      .rejects.toThrow(/partial replay/);
    proposalFile({ ...first, changes: [{ ...source, draft: { ...source.draft, title: "Different title" } }] });
    expect(() => candidate()).toThrow(/already recorded with a different digest/);
  });

  it("refuses an approval against a stale head", async () => {
    const { options, approvals, apply } = setup();
    const accepted = approvals();
    const advanced = JSON.stringify({ ...snapshot, name: "New published base" });
    writeFileSync(options.headPath, advanced);
    await expect(apply(accepted)).rejects.toThrow(/stale base/);
    expect(readFileSync(options.headPath, "utf8")).toBe(advanced);
  });

  it("refuses a signature from an untrusted key and approval of a different candidate", async () => {
    const { options, candidate, approvals, apply } = setup();
    const other = generateKeyPairSync("ed25519");
    await expect(apply(approvals(candidate(), other.privateKey))).rejects.toThrow(/invalid signature/);
    const mismatched = { ...candidate(), withdrawalEpoch: 1 };
    await expect(apply(approvals(mismatched))).rejects.toThrow(/does not bind/);
    expect(readFileSync(options.headPath, "utf8")).toBe(snapshotBytes);
  });

  it("refuses partial approval and reversed dependency order without writing the head", async () => {
    const { options, approvals, apply } = setup();
    await expect(apply(approvals().slice(0, 1))).rejects.toThrow(/approval for every proposal/);
    expect(() => dryRunFragranceBatch({ ...options, proposalPaths: [...options.proposalPaths].reverse() })).toThrow(/earlier local source release/);
    expect(readFileSync(options.headPath, "utf8")).toBe(snapshotBytes);
  });
});

it("refuses an approval after the operator changes the trusted reviewer list", async () => {
  const { options, approvals, apply } = setup();
  const decisions = approvals();
  const reviewers = JSON.parse(readFileSync(options.trustPath, "utf8"));
  const { publicKey } = generateKeyPairSync("ed25519");
  reviewers.other = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  writeFileSync(options.trustPath, JSON.stringify(reviewers));
  await expect(apply(decisions)).rejects.toThrow(/does not bind/);
  expect(readFileSync(options.headPath, "utf8")).toBe(snapshotBytes);
});

it("allows only one of two distinct candidates against the same base to commit", async () => {
  const { options, approvals, candidate, decisionsPath, first, proposalFile } = setup();
  writeFileSync(decisionsPath, JSON.stringify(approvals()));
  const alternativeOptions = {
    ...options,
    proposalPaths: [proposalFile({ ...first, proposalId: "FR-P-9011" })],
    decisionsPath: `${decisionsPath}.alternative`,
  };
  writeFileSync(alternativeOptions.decisionsPath, JSON.stringify(approvals(candidate(alternativeOptions))));
  const results = await Promise.allSettled([
    admitFragranceBatch({ ...options, decisionsPath }),
    admitFragranceBatch(alternativeOptions),
  ]);
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  const refused = results.find(({ status }) => status === "rejected");
  if (refused?.status !== "rejected") throw new Error("expected a stale admission");
  expect(refused.reason.message).toMatch(/stale base/);
  expect(JSON.parse(readFileSync(options.headPath, "utf8")).journal).toHaveLength(1);
});
