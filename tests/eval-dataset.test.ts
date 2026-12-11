import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { card, digest, fixture, group, hash, seal } from "./eval-dataset-fixture.js";
import { parseDatasetManifest, strataDigestOf, verifyDatasetCore } from "../src/eval/dataset.js";

it("binds the frozen manifest to the expected card and every manifest field", () => {
  const manifest = fixture();
  expect(verifyDatasetCore(manifest, card, true)).toEqual(manifest);
  expect(() => verifyDatasetCore(manifest, digest("5"), true)).toThrow(/cardDigest/);
  manifest.frame.inclusion = "Another frame";
  expect(() => parseDatasetManifest(manifest)).toThrow(/manifestDigest mismatch/);
});

it("closed_parser_refuses_unknown_inherited_and_non_plain_shapes", () => {
  const manifest = fixture();
  for (const record of [manifest, manifest.frame, manifest.strata[0]!, manifest.strata[0]!.sample, manifest.partitions[0]!,
    manifest.duplicateGroups[0]!, manifest.splitCommitments[0]!, manifest.exposures[0]!]) {
    for (const key of ["extra", Symbol("extra")]) {
      Object.defineProperty(record, key, { value: true, configurable: true });
      expect(() => parseDatasetManifest(manifest)).toThrow(/closed/);
      Reflect.deleteProperty(record, key);
    }
  }
  for (const frame of [Object.create(manifest.frame), Object.assign(Object.create(null), manifest.frame), new Map(), { inclusion: "missing exclusion" }]) {
    expect(() => parseDatasetManifest({ ...manifest, frame })).toThrow(/plain object|closed/);
  }
  const get = vi.fn(() => manifest.frame.inclusion);
  const frame = Object.defineProperty({ ...manifest.frame }, "inclusion", { get });
  expect(() => parseDatasetManifest({ ...manifest, frame })).toThrow(/data properties/);
  expect(get).not.toHaveBeenCalled();
});

it("closed_parser_refuses_non_json_arrays_before_reading_members", () => {
  const manifest = fixture();
  const extra = Object.assign([...manifest.strata], { extra: true });
  const inherited = Object.setPrototypeOf(new Array(manifest.strata.length), manifest.strata);
  const accessor = Object.defineProperty([...manifest.strata], "0", { get: vi.fn(() => manifest.strata[0]) });
  for (const strata of [extra, inherited, accessor, new Array(manifest.strata.length)]) {
    expect(() => parseDatasetManifest({ ...manifest, strata })).toThrow(/closed/);
  }
});

it("exposed_items_live_only_in_dev", () => {
  const manifest = fixture();
  const exposures = [{ itemId: "b1", exposed: true }];
  expect(() => parseDatasetManifest(seal({ ...manifest, exposures }))).toThrow(/must resolve into dev/);
  exposures[0]!.exposed = false;
  expect(parseDatasetManifest(seal({ ...manifest, exposures })).exposures).toEqual(exposures);
});

it("duplicate_groups_disjoint_across_partitions", () => {
  const manifest = fixture();
  const duplicateGroups = [...manifest.duplicateGroups, group("g1", "s1", "test", "b1")];
  expect(() => parseDatasetManifest(seal({ ...manifest, duplicateGroups }))).toThrow(/must stay in one partition/);
  duplicateGroups[2] = group("g3", "s2", "test", "a1");
  expect(() => parseDatasetManifest(seal({ ...manifest, duplicateGroups }))).toThrow(/not an item of test/);
});

it("duplicate_groups_are_nested_in_strata", () => {
  const manifest = fixture();
  const duplicateGroups = [group("g1", "s1", "dev", "a1"), group("g1", "s2", "dev", "a3")];
  expect(() => parseDatasetManifest(seal({ ...manifest, duplicateGroups }))).toThrow(RangeError);
  expect(() => parseDatasetManifest(seal({ ...manifest, duplicateGroups }))).toThrow(/groupId g1 cannot span multiple strata/);
  duplicateGroups[1] = group("g2", "s2", "dev", "a3");
  expect(parseDatasetManifest(seal({ ...manifest, duplicateGroups })).duplicateGroups).toEqual(duplicateGroups);
});

it("manifest_carries_commitments_not_seeds", () => {
  const manifest = fixture();
  const splitCommitments = [{ ...manifest.splitCommitments[0]!, seed: digest("1") }];
  expect(() => parseDatasetManifest(seal({ ...manifest, splitCommitments }))).toThrow(/raw seed refused/);
  expect(() => parseDatasetManifest(seal({ ...manifest, auditSampleSeed: digest("3") }))).toThrow(/raw seed refused/);
  expect(() => parseDatasetManifest(seal({ ...manifest, splitCommitments: [{ splitId: "split", commitment: "raw" }] }))).toThrow(/64-hex/);
});

it("frame_weights_positive_finite_and_digested", () => {
  for (const [inclusionProbability, weight] of [[0, 4], [1.5, 4], [NaN, 4], [0.25, 0], [0.25, Infinity], [0.25, 5]] as const) {
    const manifest = fixture();
    Object.assign(manifest.strata[0]!, { inclusionProbability, weight });
    expect(() => parseDatasetManifest(manifest)).toThrow(/weight|inclusionProbability/);
  }
  const manifest = fixture();
  Object.assign(manifest.strata[0]!, { inclusionProbability: 0.5, weight: 2 });
  expect(() => parseDatasetManifest(seal(manifest))).toThrow(/strataDigest mismatch/);
  expect(parseDatasetManifest(seal({ ...manifest, strataDigest: strataDigestOf(manifest.strata) })).strata[0]!.weight).toBe(2);
});

it("checks the frame definition and reconciles frame and partition counts", () => {
  const manifest = fixture();
  expect(() => parseDatasetManifest(seal({ ...manifest, frame: { ...manifest.frame, exclusion: "" } }))).toThrow(/frame.exclusion/);
  manifest.strata[0]!.frameN = 1;
  expect(() => parseDatasetManifest(seal({ ...manifest, strataDigest: strataDigestOf(manifest.strata) }))).toThrow(/draws.*frame/);
  manifest.strata[0]!.frameN = 20;
  manifest.strata[0]!.sample.dev = 3;
  expect(() => parseDatasetManifest(seal({ ...manifest, strataDigest: strataDigestOf(manifest.strata) }))).toThrow(/sample counts/);
});

it("audit_sample_seed_commitment_required", () => {
  const manifest = fixture();
  expect(verifyDatasetCore(manifest, card, true).auditSampleSeedCommitment).toBe(digest("3"));
  const absent = seal({ ...manifest, auditSampleSeedCommitment: null });
  expect(() => verifyDatasetCore(absent, card, true)).toThrow(/auditSampleSeedCommitment is required/);
  expect(verifyDatasetCore(absent, card, false).auditSampleSeedCommitment).toBeNull();
  expect(() => parseDatasetManifest(seal({ ...manifest, auditSampleSeedCommitment: "raw" }))).toThrow(/64-hex/);
});

it("partition_item_digests_are_recomputed", () => {
  const manifest = fixture();
  expect(manifest.partitions[0]!.itemIdsDigest).toBe(hash('{"itemIds":["a1","a2","a3"],"kind":"engram.eval.dataset.items/v1"}'));
  manifest.partitions[0]!.itemIds[0] = "a0";
  expect(() => parseDatasetManifest(seal(manifest))).toThrow(/itemIdsDigest mismatch/);
});

it("validators_make_zero_port_calls", () => {
  expect(verifyDatasetCore(fixture(), card, true)).toEqual(parseDatasetManifest(fixture()));
  for (const part of ["", "-blocks", "-closed", "-groups", "-types"]) {
    const source = readFileSync(new URL(`../src/eval/dataset${part}.ts`, import.meta.url), "utf8");
    expect(source).not.toMatch(/\bnode:|\bfetch\s*\(|\bDate\b|Math\.random|\bprocess\.|\brequire\s*\(/);
  }
});
