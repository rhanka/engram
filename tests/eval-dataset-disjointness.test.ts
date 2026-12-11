import { expect, it } from "vitest";
import { card, digest, fixture, group, seal } from "./eval-dataset-fixture.js";
import { datasetManifestDigest, devItemIds, parseDatasetManifest, verifyDatasetCore } from "../src/eval/dataset.js";

const parse = (patch: object) => () => parseDatasetManifest(seal({ ...fixture(), ...patch }));

it("refuses_duplicate_group_ids_and_shared_members", () => {
  const same = [group("g1", "s1", "a1"), group("g1", "s1", "a2")];
  expect(parse({ duplicateGroups: same })).toThrow(/duplicate group g1 listed twice/);
  const shared = [group("g1", "s1", "a1"), group("g2", "s1", "a1")];
  expect(parse({ duplicateGroups: shared })).toThrow(/member a1 belongs to two duplicate groups/);
});

it("returns_deeply_frozen_manifests", () => {
  const manifest = parseDatasetManifest(fixture());
  const containers = [manifest, manifest.frame, manifest.strata, manifest.strata[0], manifest.strata[0]!.sample, manifest.partitions,
    manifest.partitions[0], devItemIds(manifest.partitions), manifest.partitions[1], manifest.partitions[3],
    manifest.duplicateGroups, manifest.duplicateGroups[0], manifest.duplicateGroups[0]!.memberIds,
    manifest.splitCommitments, manifest.splitCommitments[0], manifest.exposures, manifest.exposures[0],
    manifest.fieldSupport, manifest.fieldSupport!.accessoryFieldCells, manifest.fieldSupport!.accessoryFieldCells[0],
    manifest.sealedGroupCommitments, manifest.sealedGroupCommitments[0], manifest.goldProvenance, manifest.goldProvenance.sourcePasses];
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
