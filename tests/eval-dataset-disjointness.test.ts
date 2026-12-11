import { expect, it } from "vitest";
import { card, digest, fixture, group, partition, seal } from "./eval-dataset-fixture.js";
import { datasetManifestDigest, itemIdsDigestOf, parseDatasetManifest, strataDigestOf, verifyDatasetCore } from "../src/eval/dataset.js";

const parse = (patch: object) => () => parseDatasetManifest(seal({ ...fixture(), ...patch }));

it("refuses_an_item_listed_in_two_partitions", () => {
  const manifest = fixture();
  const strata = manifest.strata.map((row) => ({ ...row, sample: { ...row.sample } }));
  strata[0]!.sample["eval-open"] = 1;
  strata[1]!.sample["eval-open"] = 0;
  strata[0]!.sample.test = 0;
  strata[1]!.sample.test = 1;
  const partitions = [partition("dev", "a1", "a2", "a3"), partition("eval-open", "c1"), partition("eval-sealed", "d1"), partition("test", "a1")];
  expect(partitions[3]!.itemIdsDigest).toBe(itemIdsDigestOf(["a1"]));
  expect(parse({ partitions, strata, strataDigest: strataDigestOf(strata) })).toThrow(/item a1 cannot live in two partitions/);
});

it("refuses_duplicate_group_ids_and_shared_members", () => {
  const same = [group("g1", "s1", "dev", "a1"), group("g1", "s1", "dev", "a2")];
  expect(parse({ duplicateGroups: same })).toThrow(/duplicate group g1 listed twice/);
  const shared = [group("g1", "s1", "dev", "a1"), group("g2", "s1", "dev", "a1")];
  expect(parse({ duplicateGroups: shared })).toThrow(/member a1 belongs to two duplicate groups/);
});

it("returns_deeply_frozen_manifests", () => {
  const manifest = parseDatasetManifest(fixture());
  const containers = [manifest, manifest.frame, manifest.strata, manifest.strata[0], manifest.strata[0]!.sample, manifest.partitions,
    manifest.partitions[0], manifest.partitions[0]!.itemIds, manifest.duplicateGroups, manifest.duplicateGroups[0],
    manifest.duplicateGroups[0]!.memberIds, manifest.splitCommitments, manifest.splitCommitments[0], manifest.exposures, manifest.exposures[0]];
  for (const container of containers) {
    expect(Object.isFrozen(container)).toBe(true);
  }
});

it("refuses_a_commitment_when_no_audit_sample_is_declared", () => {
  expect(() => verifyDatasetCore(fixture(), card, false)).toThrow(/present but the card declares no audit sample/);
});

it("digests_only_the_declared_payload_keys", () => {
  const manifest = fixture();
  expect(datasetManifestDigest({ ...manifest, auditSampleSeed: digest("9") } as typeof manifest)).toBe(manifest.manifestDigest);
});
