// EM-M1b2 (L11b fix r1) B6 and M2 (NOTE D-L11b §1, §3, §4): the R54-4 check is consumed as a record,
// partition counts are the strata sample sums (the only count a manifest publishes for custody
// partitions), so no sealed item id is ever read, and a genuine verification failure — unequal list
// lengths included — computes false instead of throwing. Only a self-contradicting record throws.
import { expect, it } from "vitest";
import { bound, cleanCheck, cleanLedger, makeCard, manifestFor, refusalCode } from "./eval-dataset-provenance-fixture.js";
import type { Rec } from "./eval-dataset-provenance-fixture.js";
import { verifyProvenance } from "../src/eval/dataset-provenance.js";

const withCheck = (check: Rec) => {
  const card = makeCard();
  const boundPod = bound(manifestFor(card), { check });
  return { card, ...boundPod };
};

it("verifier_reads_no_sealed_id", () => {
  const card = makeCard();
  const sealedIds = ["b1", "c1", "d1"];
  const ledger = [...cleanLedger, { itemId: "c1", exposedAt: "2026-01-15T00:00:00.000Z" }];
  const exposed = bound(manifestFor(card), { ledger });
  const result = verifyProvenance(exposed.manifest, exposed.evidence, card);
  expect(result.failureCodes).toEqual(["EXPOSURE_OUTSIDE_DEV"]);
  expect(result.splitProvenanceVerified).toBe(false);
  for (const row of (exposed.manifest.partitions as Rec[]).slice(1)) {
    expect(Object.hasOwn(row, "itemIds")).toBe(false);
    expect(Object.keys(row)).toEqual(["partition", "itemIdsDigest"]);
  }
  const serialized = JSON.stringify(result);
  for (const sealedId of sealedIds) {
    expect(serialized.includes(`"${sealedId}"`)).toBe(false);
  }
});

it("each_split_check_total_alone_computes_false", () => {
  const totals = ["digestMismatches", "duplicateIds", "cardinalityMismatches", "crossPartitionIds", "exposedOutsideDev"];
  for (const total of totals) {
    const pod = withCheck({ ...cleanCheck, [total]: 1, passed: false });
    const result = verifyProvenance(pod.manifest, pod.evidence, pod.card);
    expect(`${total}: ${result.splitProvenanceVerified}: ${result.failureCodes.join(",")}`)
      .toBe(`${total}: false: SPLIT_PROVENANCE_CHECK_FAILED`);
    expect(result.testEligible).toBe(false);
  }
});

it("length_mismatch_computes_false", () => {
  const card = makeCard();
  const reportOnly = withCheck({ ...cleanCheck, listLengths: { ...cleanCheck.listLengths as Rec, test: 2 } });
  const result = verifyProvenance(reportOnly.manifest, reportOnly.evidence, card);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.failureCodes).toEqual(["SPLIT_PROVENANCE_LENGTH_MISMATCH"]);
  const failed = withCheck({ ...cleanCheck, listLengths: { ...cleanCheck.listLengths as Rec, "eval-sealed": 0 },
    passed: false, reason: "list_missing" });
  expect(verifyProvenance(failed.manifest, failed.evidence, card).failureCodes)
    .toEqual(["SPLIT_PROVENANCE_LENGTH_MISMATCH", "SPLIT_PROVENANCE_CHECK_FAILED"]);
  for (const partition of ["dev", "eval-open", "eval-sealed", "test"]) {
    const one = withCheck({ ...cleanCheck, listLengths: { ...cleanCheck.listLengths as Rec, [partition]: 0 } });
    expect(`${partition}: ${verifyProvenance(one.manifest, one.evidence, card).failureCodes.join(",")}`)
      .toBe(`${partition}: SPLIT_PROVENANCE_LENGTH_MISMATCH`);
  }
});

it("self_contradicting_check_refused", () => {
  for (const check of [
    { ...cleanCheck, crossPartitionIds: 1 },
    { ...cleanCheck, reason: "list_unreadable" },
    { ...cleanCheck, passed: false },
  ]) {
    const pod = withCheck(check);
    expect(`${JSON.stringify(check)}: ${refusalCode(() => verifyProvenance(pod.manifest, pod.evidence, pod.card))}`)
      .toBe(`${JSON.stringify(check)}: SPLIT_PROVENANCE_CHECK`);
  }
  const unlistedReason = withCheck({ ...cleanCheck, passed: false, duplicateIds: 1, reason: "not_a_reason" });
  expect(refusalCode(() => verifyProvenance(unlistedReason.manifest, unlistedReason.evidence, unlistedReason.card)))
    .toBe("provenance");
  const honest = withCheck({ ...cleanCheck, duplicateIds: 1, passed: false });
  expect(verifyProvenance(honest.manifest, honest.evidence, honest.card).failureCodes)
    .toEqual(["SPLIT_PROVENANCE_CHECK_FAILED"]);
});
