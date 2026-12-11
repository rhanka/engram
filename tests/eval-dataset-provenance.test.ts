// EM-M1b2 (L11b): evidence-based split provenance (criteria a-d), DEV freshness, computed
// splitProvenanceVerified/testEligible flags, accessory field cells, and the R54 source-pass
// gold-provenance checks. Every test names the check it discriminates: deleting that check
// from the implementation must turn the test red (see REPORT-L11b.md mutation table).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { digest, fixture, seal } from "./eval-dataset-fixture.js";
import { itemIdsDigestOf } from "../src/eval/dataset.js";
import { SR1_RULE } from "../src/eval/field-support.js";
import { cardDigestOf } from "../src/eval/task-card-card-types.js";
import type { TaskCard } from "../src/eval/task-card-card-types.js";
import {
  custodianAttestationDigestOf, exposureLedgerDigestOf, frameDefinitionDigestOf,
  splitCommitmentsDigestOf, splitProvenanceCheckDigestOf, verifyProvenance,
} from "../src/eval/dataset-provenance.js";
import { governingBlockIndex, sourcePassAttestationDigestOf, verifySourcePasses } from "../src/eval/dataset-provenance-sourcepass.js";

type Rec = Record<string, unknown>;

const custDigest = (value: Rec): string => custodianAttestationDigestOf(value as never);
const attDigest = (value: Rec): string => sourcePassAttestationDigestOf(value as never);

function fakeCard(over: Rec = {}): TaskCard {
  const base: Rec = {
    schema: "engram.eval.task-card/v1",
    cardVersion: "4.0.0",
    predecessorCardDigest: null,
    classes: [
      { id: "fundraising", fields: [
        { field: "buyer", requiredWhenCited: true },
        { field: "round", requiredWhenCited: true },
        { field: "note", requiredWhenCited: false },
      ] },
      { id: "acquisition", fields: [{ field: "buyer", requiredWhenCited: true }] },
    ],
    metrics: { accessoryFieldPolicy: { fieldSufficiencyRule: SR1_RULE } },
  };
  return Object.assign(base, over) as unknown as TaskCard;
}

function manifestFor(cardObj: TaskCard) {
  return seal({ ...fixture(), cardDigest: cardDigestOf(cardObj) });
}

const cleanCheck = {
  digestMismatches: 0,
  duplicateIds: 0,
  cardinalityMismatches: 0,
  crossPartitionIds: 0,
  exposedOutsideDev: 0,
  listLengths: { dev: 3, "eval-open": 1, "eval-sealed": 1, test: 1 },
  passed: true,
};

const cleanLedger = [{ itemId: "a1", exposedAt: "2026-01-01T00:00:00.000Z" }];

const cleanCells = [
  { eventType: "fundraising", field: "round", nCited: 93, status: "scored" },
  { eventType: "fundraising", field: "buyer", nCited: 10, status: "diagnostic_insufficient_support" },
  { eventType: "acquisition", field: "buyer", nCited: 60, status: "diagnostic_insufficient_support" },
];

function fieldEvidence(over: Rec = {}): Rec {
  const populationEventIds = ["e1", "e2"];
  return {
    fieldSupportPopulationDigest: itemIdsDigestOf(populationEventIds),
    populationEventIds,
    cells: cleanCells,
    ...over,
  };
}

function evidenceFor(manifest: ReturnType<typeof manifestFor>, over: Rec = {}): Rec {
  const devDigest = manifest.partitions[0]!.itemIdsDigest;
  const attestation: Rec = {
    frameDefinitionDigest: frameDefinitionDigestOf(manifest.frame),
    exposureLedgerDigest: exposureLedgerDigestOf(cleanLedger),
    splitCommitmentsDigest: splitCommitmentsDigestOf(manifest.splitCommitments, manifest.auditSampleSeedCommitment),
    splitProvenanceCheckDigest: splitProvenanceCheckDigestOf(cleanCheck),
    sourcePassAttestationDigests: [],
  };
  const base: Rec = {
    custodianAttestation: attestation,
    custodianAttestationDigest: custDigest(attestation),
    historicalExposureLedger: cleanLedger,
    devFreeze: { frozenAt: "2026-02-01T00:00:00.000Z", cardFrozenDevItemDigest: devDigest },
    splitProvenanceCheck: cleanCheck,
    claimed: { splitProvenanceVerified: true, testEligible: true },
    fieldEvidence: fieldEvidence(),
  };
  return Object.assign(base, over);
}

function passBlock(over: Rec = {}): Rec {
  const base: Rec = {
    arbitration: {
      arbiterIdentity: { model: "arbiter-model", modelVersion: "2", effort: "max" },
      disagreementTotal: 1,
    },
    passItemsDigest: itemIdsDigestOf(["a1", "a2"]),
    disagreementItemsDigest: itemIdsDigestOf(["a2"]),
    sourcePassManifestDigest: digest("7"),
  };
  return Object.assign(base, over);
}

function attestationFor(block: Rec): Rec {
  return { block, countedBeforeArbitration: true, singleArbiterExecuted: true };
}

const cleanLists = [{ passItems: ["a1", "a2"], disagreementItems: ["a2"] }];
const devIds = ["a1", "a2", "a3"];

function sourcePassInput(over: Rec = {}): Rec {
  const block = passBlock();
  const attestation = attestationFor(block);
  const base: Rec = {
    blocks: [block],
    lists: cleanLists,
    attestations: [attestation],
    devItemIds: devIds,
    admittedAttestationDigests: [attDigest(attestation)],
  };
  return Object.assign(base, over);
}

it("provenance_verified_and_test_eligible_on_clean_evidence", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const result = verifyProvenance(manifest, evidenceFor(manifest), cardObj);
  expect(result.splitProvenanceVerified).toBe(true);
  expect(result.testEligible).toBe(true);
  expect(result.devFresh).toBe(true);
  expect(result.failureCodes).toEqual([]);
  expect(Object.isFrozen(result)).toBe(true);
});

it("exposure_ledger_item_in_test_sets_ineligible", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-01-15T00:00:00.000Z" }];
  const evidence = evidenceFor(manifest, { historicalExposureLedger: ledger, claimed: undefined });
  const attestation = evidence.custodianAttestation as Rec;
  attestation.exposureLedgerDigest = exposureLedgerDigestOf(ledger);
  evidence.custodianAttestationDigest = custDigest(attestation);
  delete evidence.claimed;
  const result = verifyProvenance(manifest, evidence, cardObj);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.testEligible).toBe(false);
  expect(result.failureCodes).toContain("EXPOSURE_OUTSIDE_DEV");
});

it("self_declared_true_with_failing_evidence_is_refused", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-01-15T00:00:00.000Z" }];
  const evidence = evidenceFor(manifest, { historicalExposureLedger: ledger });
  const attestation = evidence.custodianAttestation as Rec;
  attestation.exposureLedgerDigest = exposureLedgerDigestOf(ledger);
  evidence.custodianAttestationDigest = custDigest(attestation);
  let caught: unknown;
  try {
    verifyProvenance(manifest, evidence, cardObj);
  } catch (error) {
    caught = error;
  }
  expect((caught as { code?: unknown }).code).toBe("TEST_INELIGIBLE_UNVERIFIED_SPLIT");
});

it("claimed_false_against_passing_evidence_is_refused", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const evidence = evidenceFor(manifest, {
    claimed: { splitProvenanceVerified: false, testEligible: false },
  });
  expect(() => verifyProvenance(manifest, evidence, cardObj)).toThrow(/claimed/);
});

it("dev_freshness_requires_frozen_digest", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const evidence = evidenceFor(manifest, {
    devFreeze: { frozenAt: "2026-02-01T00:00:00.000Z", cardFrozenDevItemDigest: digest("9") },
    claimed: undefined,
  });
  delete evidence.claimed;
  const result = verifyProvenance(manifest, evidence, cardObj);
  expect(result.devFresh).toBe(false);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.testEligible).toBe(false);
  expect(result.failureCodes).toContain("DEV_STALE_DIGEST");
});

it("dev_stale_when_exposure_postdates_freeze_outside_dev", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const ledger = [...cleanLedger, { itemId: "b1", exposedAt: "2026-03-01T00:00:00.000Z" }];
  const evidence = evidenceFor(manifest, { historicalExposureLedger: ledger });
  delete evidence.claimed;
  const attestation = evidence.custodianAttestation as Rec;
  attestation.exposureLedgerDigest = exposureLedgerDigestOf(ledger);
  evidence.custodianAttestationDigest = custDigest(attestation);
  const result = verifyProvenance(manifest, evidence, cardObj);
  expect(result.devFresh).toBe(false);
  expect(result.failureCodes).toContain("DEV_STALE_EXPOSURE");
});

it("frame_digest_mismatch_fails_criterion_a_without_throwing", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const evidence = evidenceFor(manifest, { claimed: undefined });
  delete evidence.claimed;
  const attestation = evidence.custodianAttestation as Rec;
  attestation.frameDefinitionDigest = digest("8");
  evidence.custodianAttestationDigest = custDigest(attestation);
  const result = verifyProvenance(manifest, evidence, cardObj);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.failureCodes).toContain("FRAME_DIGEST_MISMATCH");
});

it("custodian_attestation_digest_is_recomputed", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const evidence = evidenceFor(manifest, { custodianAttestationDigest: digest("6") });
  expect(() => verifyProvenance(manifest, evidence, cardObj)).toThrow(/custodian/);
});

it("split_provenance_check_failed_sets_ineligible", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const failed = { ...cleanCheck, crossPartitionIds: 1, passed: false };
  const evidence = evidenceFor(manifest, { splitProvenanceCheck: failed });
  delete evidence.claimed;
  const attestation = evidence.custodianAttestation as Rec;
  attestation.splitProvenanceCheckDigest = splitProvenanceCheckDigestOf(failed);
  evidence.custodianAttestationDigest = custDigest(attestation);
  const result = verifyProvenance(manifest, evidence, cardObj);
  expect(result.splitProvenanceVerified).toBe(false);
  expect(result.failureCodes).toContain("SPLIT_PROVENANCE_CHECK_FAILED");
});

it("field_cells_require_population_digest_and_exact_set", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const missingDigest = evidenceFor(manifest, { fieldEvidence: fieldEvidence({ fieldSupportPopulationDigest: digest("5") }) });
  expect(() => verifyProvenance(manifest, missingDigest, cardObj)).toThrow(/fieldSupportPopulationDigest/);
  const missingCell = cleanCells.slice(0, 2);
  const missing = evidenceFor(manifest, { fieldEvidence: fieldEvidence({ cells: missingCell }) });
  expect(() => verifyProvenance(manifest, missing, cardObj)).toThrow(/FIELD_CELLS_INCOMPLETE/);
  const duplicate = [...cleanCells, cleanCells[0]!];
  const dupEvidence = evidenceFor(manifest, { fieldEvidence: fieldEvidence({ cells: duplicate }) });
  expect(() => verifyProvenance(manifest, dupEvidence, cardObj)).toThrow(/FIELD_CELLS_DUPLICATE/);
  const unexpected = [...cleanCells, { eventType: "liquidation", field: "buyer", nCited: 1, status: "diagnostic_insufficient_support" }];
  const extra = evidenceFor(manifest, { fieldEvidence: fieldEvidence({ cells: unexpected }) });
  expect(() => verifyProvenance(manifest, extra, cardObj)).toThrow(/FIELD_CELLS_UNEXPECTED/);
  const noPolicy = fakeCard({ metrics: {} });
  const noPolicyManifest = manifestFor(noPolicy);
  expect(() => verifyProvenance(noPolicyManifest, evidenceFor(noPolicyManifest), noPolicy)).toThrow(/accessoryFieldPolicy/);
});

it("accessory_field_cells_recomputed_and_frozen", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const tampered = cleanCells.map((cell) => ({ ...cell }));
  tampered[0] = { ...tampered[0]!, status: "diagnostic_insufficient_support" };
  const evidence = evidenceFor(manifest, { fieldEvidence: fieldEvidence({ cells: tampered }) });
  expect(() => verifyProvenance(manifest, evidence, cardObj)).toThrow(/FIELD_CELLS_MISMATCH/);
  const result = verifyProvenance(manifest, evidenceFor(manifest), cardObj);
  expect(result.accessoryFieldCells).toEqual([
    { eventType: "acquisition", field: "buyer", nCited: 60, status: "diagnostic_insufficient_support" },
    { eventType: "fundraising", field: "buyer", nCited: 10, status: "diagnostic_insufficient_support" },
    { eventType: "fundraising", field: "round", nCited: 93, status: "scored" },
  ]);
  expect(Object.isFrozen(result.accessoryFieldCells)).toBe(true);
  expect(Object.isFrozen(result.accessoryFieldCells[0])).toBe(true);
});

it("closed_evidence_shapes_refuse_inherited_symbol_and_accessor_keys", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const inherited = Object.assign(Object.create(evidenceFor(manifest)), {});
  expect(() => verifyProvenance(manifest, inherited, cardObj)).toThrow(/closed/);
  const symbolKeyed = evidenceFor(manifest);
  Object.defineProperty(symbolKeyed, Symbol("extra"), { value: true, configurable: true });
  expect(() => verifyProvenance(manifest, symbolKeyed, cardObj)).toThrow(/closed/);
  const accessor = evidenceFor(manifest);
  const get = () => accessor.devFreeze;
  Object.defineProperty(accessor, "devFreeze", { get, configurable: true });
  expect(() => verifyProvenance(manifest, accessor, cardObj)).toThrow(/closed|data properties/);
  const extra = { ...evidenceFor(manifest), surprise: true };
  expect(() => verifyProvenance(manifest, extra, cardObj)).toThrow(/closed/);
});

it("source_pass_block_dev_only", () => {
  const block = passBlock({
    passItemsDigest: itemIdsDigestOf(["a1", "b1"]),
    disagreementItemsDigest: itemIdsDigestOf(["a2"]),
  });
  const attestation = attestationFor(block);
  const input = sourcePassInput({
    blocks: [block],
    lists: [{ passItems: ["a1", "b1"], disagreementItems: ["a2"] }],
    attestations: [attestation],
    admittedAttestationDigests: [attDigest(attestation)],
  });
  expect(() => verifySourcePasses(input)).toThrow(/dev/);
});

it("item_digests_recomputed", () => {
  const block = passBlock({ passItemsDigest: digest("3") });
  const attestation = attestationFor(block);
  const input = sourcePassInput({
    blocks: [block],
    attestations: [attestation],
    admittedAttestationDigests: [attDigest(attestation)],
  });
  expect(() => verifySourcePasses(input)).toThrow(/passItemsDigest/);
});

it("items_consistent_with_total", () => {
  const tooMany = passBlock();
  (tooMany.arbitration as Rec).disagreementTotal = 0;
  const attestationA = attestationFor(tooMany);
  const inputA = sourcePassInput({
    blocks: [tooMany],
    attestations: [attestationA],
    admittedAttestationDigests: [attDigest(attestationA)],
  });
  expect(() => verifySourcePasses(inputA)).toThrow(/disagreementTotal/);
  const zeroItems = passBlock({
    arbitration: {
      arbiterIdentity: { model: "arbiter-model", modelVersion: "2", effort: "max" },
      disagreementTotal: 2,
    },
    disagreementItemsDigest: itemIdsDigestOf([]),
  });
  const attestationB = attestationFor(zeroItems);
  const inputB = sourcePassInput({
    blocks: [zeroItems],
    lists: [{ passItems: ["a1", "a2"], disagreementItems: [] }],
    attestations: [attestationB],
    admittedAttestationDigests: [attDigest(attestationB)],
  });
  expect(() => verifySourcePasses(inputB)).toThrow(/disagreementTotal/);
});

it("tenant_attestation_binds_arbitration_and_item_digests", () => {
  expect(() => verifySourcePasses(sourcePassInput({ attestations: [] }))).toThrow(/attestation/);
  const block = passBlock();
  const wrongBlock = passBlock({ sourcePassManifestDigest: digest("8") });
  const differing = sourcePassInput({
    attestations: [attestationFor(wrongBlock)],
    admittedAttestationDigests: [attDigest(attestationFor(wrongBlock))],
  });
  expect(() => verifySourcePasses(differing)).toThrow(/attestation/);
  const unadmitted = sourcePassInput({ admittedAttestationDigests: [] });
  expect(() => verifySourcePasses(unadmitted)).toThrow(/attestation/);
  const doubled = sourcePassInput({ attestations: [attestationFor(block), attestationFor(block)] });
  expect(() => verifySourcePasses(doubled)).toThrow(/attestation/);
  expect(verifySourcePasses(sourcePassInput()).blockCount).toBe(1);
});

it("arbiter_identity_refuses_seat_members_and_null_version", () => {
  const withSeatMember = passBlock({
    arbitration: {
      arbiterIdentity: { model: "arbiter-model", effort: "max", promptDigest: digest("1") },
      disagreementTotal: 1,
    },
  });
  const attestationA = attestationFor(withSeatMember);
  const inputA = sourcePassInput({
    blocks: [withSeatMember],
    attestations: [attestationA],
    admittedAttestationDigests: [attDigest(attestationA)],
  });
  expect(() => verifySourcePasses(inputA)).toThrow(/closed/);
  const nullVersion = passBlock({
    arbitration: {
      arbiterIdentity: { model: "arbiter-model", modelVersion: null, effort: "max" },
      disagreementTotal: 1,
    },
  });
  const attestationB = attestationFor(nullVersion);
  const inputB = sourcePassInput({
    blocks: [nullVersion],
    attestations: [attestationB],
    admittedAttestationDigests: [attDigest(attestationB)],
  });
  expect(() => verifySourcePasses(inputB)).toThrow(/modelVersion/);
});

it("duplicate_source_pass_manifest_refused", () => {
  const block = passBlock();
  const attestation = attestationFor(block);
  const input = sourcePassInput({
    blocks: [block, block],
    lists: [...cleanLists, ...cleanLists],
    attestations: [attestation],
    admittedAttestationDigests: [attDigest(attestation)],
  });
  expect(() => verifySourcePasses(input)).toThrow(/sourcePassManifestDigest/);
});

it("replay_binding_checked", () => {
  const predecessor = fixture();
  const successor = fakeCard();
  const replayBlock = passBlock({
    sourcePassManifestDigest: digest("9"),
    replay: {
      predecessorDatasetDigest: predecessor.manifestDigest,
      successorCardDigest: cardDigestOf(successor),
      selectionRuleDigest: digest("2"),
    },
  });
  const base = passBlock();
  const attestationBase = attestationFor(base);
  const attestationReplay = { ...attestationFor(replayBlock), listFixedBeforeReplay: true };
  const input = sourcePassInput({
    blocks: [base, replayBlock],
    lists: [...cleanLists, cleanLists[0]!],
    attestations: [attestationBase, attestationReplay],
    admittedAttestationDigests: [
      attDigest(attestationBase),
      attDigest(attestationReplay),
    ],
    replay: {
      predecessorManifest: predecessor,
      predecessorBlocks: [base],
      successorCardDigest: cardDigestOf(successor),
      successorPredecessorCardDigest: predecessor.cardDigest,
    },
  });
  expect(verifySourcePasses(input).blockCount).toBe(2);
  const wrongDigest = structuredClone(input) as Rec;
  const replayNow = (wrongDigest.blocks as Rec[])[1]!;
  (replayNow.replay as Rec).predecessorDatasetDigest = digest("4");
  expect(() => verifySourcePasses(wrongDigest)).toThrow(/predecessorDatasetDigest|attestation/);
  const wrongSuccessor = structuredClone(input) as Rec;
  (wrongSuccessor.replay as Rec).successorCardDigest = digest("5");
  expect(() => verifySourcePasses(wrongSuccessor)).toThrow(/successorCardDigest/);
});

it("replay_preserves_entire_predecessor_pass_prefix", () => {
  const predecessor = fixture();
  const successor = fakeCard();
  const base = passBlock();
  const mutated = passBlock({ sourcePassManifestDigest: digest("8") });
  const replayBlock = passBlock({
    sourcePassManifestDigest: digest("9"),
    replay: {
      predecessorDatasetDigest: predecessor.manifestDigest,
      successorCardDigest: cardDigestOf(successor),
      selectionRuleDigest: digest("2"),
    },
  });
  const attestationMut = attestationFor(mutated);
  const attestationReplay = { ...attestationFor(replayBlock), listFixedBeforeReplay: true };
  const input = sourcePassInput({
    blocks: [mutated, replayBlock],
    lists: [...cleanLists, cleanLists[0]!],
    attestations: [attestationMut, attestationReplay],
    admittedAttestationDigests: [
      attDigest(attestationMut),
      attDigest(attestationReplay),
    ],
    replay: {
      predecessorManifest: predecessor,
      predecessorBlocks: [base],
      successorCardDigest: cardDigestOf(successor),
      successorPredecessorCardDigest: predecessor.cardDigest,
    },
  });
  expect(() => verifySourcePasses(input)).toThrow(/prefix|predecessor/);
});

it("governing_block_is_last_reader", () => {
  const lists = [
    { passItems: ["a1"], disagreementItems: [] },
    { passItems: ["a1", "a2"], disagreementItems: ["a2"] },
    { passItems: ["a2"], disagreementItems: [] },
  ];
  expect(governingBlockIndex(lists, "a1")).toBe(1);
  expect(governingBlockIndex(lists, "a2")).toBe(2);
  expect(governingBlockIndex(lists, "a3")).toBe(-1);
});

it("validators_make_zero_port_calls_and_mutate_nothing", () => {
  const cardObj = fakeCard();
  const manifest = manifestFor(cardObj);
  const evidence = evidenceFor(manifest);
  const before = structuredClone(manifest) as Rec;
  verifyProvenance(manifest, evidence, cardObj);
  expect(manifest).toEqual(before);
  const parts = ["dataset-provenance", "dataset-provenance-closed", "dataset-provenance-fields",
    "dataset-provenance-sourcepass", "dataset-provenance-sourcepass-parse", "dataset-provenance-sourcepass-check",
    "dataset-provenance-sourcepass-digests",
    "dataset-provenance-types", "dataset-provenance-digests", "dataset-provenance-evidence", "dataset-provenance-criteria"];
  for (const part of parts) {
    const source = readFileSync(new URL(`../src/eval/${part}.ts`, import.meta.url), "utf8");
    expect(source).not.toMatch(/\bnode:|\bfetch\s*\(|\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(/);
  }
});
