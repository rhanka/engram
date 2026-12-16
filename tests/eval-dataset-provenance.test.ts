// EM-M1b2 (L11b fix r1): criteria (a)-(d) and DEV freshness decided from evidence anchored on the
// manifest digest, the computed flags, and the claimed-flag refusal. Each test names the single
// check it discriminates; every record either comes from the manifest preimage or is recomputed
// from bytes, so no test can be satisfied by a record carrying its own expected digest.
import { expect, it } from "vitest";
import { digest } from "./eval-dataset-fixture.js";
import {
  bound, cleanCheck, cleanLedger, frozenAt, makeCard, manifestFor, refusalCode,
} from "./eval-dataset-provenance-fixture.js";
import type { Rec } from "./eval-dataset-provenance-fixture.js";
import { TENANT_ATTESTED_FACTS, verifyProvenance } from "../src/eval/dataset-provenance.js";

const claimedTrue = { splitProvenanceVerified: true, testEligible: true };

it("provenance_verified_and_test_eligible_on_clean_evidence", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card), { evidenceOver: { claimed: claimedTrue } });
  const result = verifyProvenance(manifest, evidence, card);
  expect(result.splitProvenanceVerified).toBe(true);
  expect(result.testEligible).toBe(true);
  expect(result.devFresh).toBe(true);
  expect(result.failureCodes).toEqual([]);
  expect(result.datasetDigest).toBe(manifest.manifestDigest);
  expect(result.devItemDigest).toBe((manifest.partitions as Rec[])[0]!.itemIdsDigest);
  expect(result.tenantAttested).toEqual([...TENANT_ATTESTED_FACTS]);
  expect(result.sourcePasses.blocks).toEqual([]);
  expect(result.sourcePasses.governing).toEqual([]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.failureCodes)).toBe(true);
});

it("exposure_ledger_item_in_test_sets_ineligible", () => {
  const card = makeCard();
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-01-15T00:00:00.000Z" }];
  const { manifest, evidence } = bound(manifestFor(card), { ledger });
  const result = verifyProvenance(manifest, evidence, card);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.testEligible).toBe(false);
  expect(result.failureCodes).toContain("EXPOSURE_OUTSIDE_DEV");
  expect(result.failureCodes).not.toContain("EXPOSURE_UNKNOWN_ITEM");
});

it("self_declared_true_with_failing_evidence_is_refused", () => {
  const card = makeCard();
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-01-15T00:00:00.000Z" }];
  const { manifest, evidence } = bound(manifestFor(card), { ledger, evidenceOver: { claimed: claimedTrue } });
  expect(refusalCode(() => verifyProvenance(manifest, evidence, card))).toBe("TEST_INELIGIBLE_UNVERIFIED_SPLIT");
});

it("claimed_false_against_passing_evidence_is_refused", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card), {
    evidenceOver: { claimed: { splitProvenanceVerified: false, testEligible: false } },
  });
  expect(refusalCode(() => verifyProvenance(manifest, evidence, card))).toBe("TEST_INELIGIBLE_UNVERIFIED_SPLIT");
});

it("one_wrong_claimed_flag_alone_is_refused", () => {
  const card = makeCard();
  const exposure = [...cleanLedger, { itemId: "b1", exposedAt: "2026-01-15T00:00:00.000Z" }];
  const codeFor = (ledger: readonly Rec[], claimed: Rec) => {
    const { manifest, evidence } = bound(manifestFor(card), { ledger, evidenceOver: { claimed } });
    return refusalCode(() => verifyProvenance(manifest, evidence, card));
  };
  const cases: [string, readonly Rec[], Rec][] = [
    ["passing/split wrong", cleanLedger, { splitProvenanceVerified: false, testEligible: true }],
    ["passing/eligible wrong", cleanLedger, { splitProvenanceVerified: true, testEligible: false }],
    ["failing/split wrong", exposure, { splitProvenanceVerified: true, testEligible: false }],
    ["failing/eligible wrong", exposure, { splitProvenanceVerified: false, testEligible: true }],
  ];
  expect(cases.map(([label, ledger, claimed]) => `${label}: ${codeFor(ledger, claimed)}`))
    .toEqual(cases.map(([label]) => `${label}: TEST_INELIGIBLE_UNVERIFIED_SPLIT`));
});

it("frame_digest_mismatch_fails_criterion_a_without_throwing", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card), {
    attestationOver: { frameDefinitionDigest: digest("8") },
  });
  const result = verifyProvenance(manifest, evidence, card);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.failureCodes).toEqual(["FRAME_DIGEST_MISMATCH"]);
});

it("commitments_and_ledger_digests_are_criteria", () => {
  const card = makeCard();
  const commitments = bound(manifestFor(card), { attestationOver: { splitCommitmentsDigest: digest("8") } });
  expect(verifyProvenance(commitments.manifest, commitments.evidence, card).failureCodes)
    .toEqual(["COMMITMENTS_MISMATCH"]);
  const ledgerDigest = bound(manifestFor(card), { attestationOver: { exposureLedgerDigest: digest("8") } });
  expect(verifyProvenance(ledgerDigest.manifest, ledgerDigest.evidence, card).failureCodes)
    .toEqual(["EXPOSURE_LEDGER_MISMATCH"]);
});

it("split_provenance_check_digest_is_a_criterion", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card), {
    attestationOver: { splitProvenanceCheckDigest: digest("8") },
  });
  const result = verifyProvenance(manifest, evidence, card);
  expect(result.failureCodes).toEqual(["SPLIT_PROVENANCE_CHECK_MISMATCH"]);
  expect(result.splitProvenanceVerified).toBe(false);
});

it("split_provenance_check_failed_sets_ineligible", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card), {
    check: { ...cleanCheck, crossPartitionIds: 1, passed: false },
  });
  const result = verifyProvenance(manifest, evidence, card);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.failureCodes).toEqual(["SPLIT_PROVENANCE_CHECK_FAILED"]);
});

it("dev_stale_when_exposure_postdates_the_manifest_freeze", () => {
  const card = makeCard();
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-03-01T00:00:00.000Z" }];
  const { manifest, evidence } = bound(manifestFor(card), { ledger });
  expect((manifest as Rec).devFrozenAt).toBe(frozenAt);
  const result = verifyProvenance(manifest, evidence, card);
  expect(result.devFresh).toBe(false);
  expect(result.failureCodes).toEqual(["EXPOSURE_OUTSIDE_DEV", "DEV_STALE_EXPOSURE"]);
});

it("closed_evidence_shapes_refuse_inherited_symbol_and_accessor_keys", () => {
  const card = makeCard();
  const { manifest, evidence } = bound(manifestFor(card));
  const inherited = Object.assign(Object.create(evidence as object), {});
  expect(refusalCode(() => verifyProvenance(manifest, inherited, card))).toBe("closed");
  const symbolKeyed = { ...evidence };
  Object.defineProperty(symbolKeyed, Symbol("extra"), { value: true, configurable: true });
  expect(refusalCode(() => verifyProvenance(manifest, symbolKeyed, card))).toBe("closed");
  const accessor = { ...evidence };
  Object.defineProperty(accessor, "historicalExposureLedger",
    { get: () => (evidence as Rec).historicalExposureLedger, configurable: true });
  expect(refusalCode(() => verifyProvenance(manifest, accessor, card))).toBe("closed");
  expect(refusalCode(() => verifyProvenance(manifest, { ...evidence, surprise: true }, card))).toBe("closed");
});
