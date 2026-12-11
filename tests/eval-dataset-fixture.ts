import { createHash } from "node:crypto";
import { DATASET_SCHEMA, datasetManifestDigest, itemIdsDigestOf, strataDigestOf,
  type DatasetManifestPayload, type DatasetPartition, type DuplicateGroup, type ExposureFlag } from "../src/eval/dataset.js";

export const digest = (character: string) => character.repeat(64);
export const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export const card = digest("4");
export const devFrozenAt = "2026-01-01T00:00:00.000Z";

// NOTE-D-L11b §3: only `dev` publishes its item ids; every other partition carries a commitment.
export function partition(partition: DatasetPartition, ...itemIds: string[]) {
  if (partition === "dev") {
    return { partition, itemIds, itemIdsDigest: itemIdsDigestOf(itemIds) };
  }
  return { partition, itemIdsDigest: itemIdsDigestOf(itemIds) };
}

export function group(groupId: string, stratumId: string, ...memberIds: string[]): DuplicateGroup {
  return { groupId, stratumId, partition: "dev", memberIds };
}

export function seal<T extends DatasetManifestPayload>(payload: T) {
  return { ...payload, manifestDigest: datasetManifestDigest(payload) };
}

export function fixture() {
  const strata = [
    { stratumId: "s1", frameN: 20, inclusionProbability: 0.25, weight: 4, sample: { dev: 2, "eval-open": 1, "eval-sealed": 1, test: 0 } },
    { stratumId: "s2", frameN: 8, inclusionProbability: 0.5, weight: 2, sample: { dev: 1, "eval-open": 0, "eval-sealed": 0, test: 1 } },
  ];
  const exposures: ExposureFlag[] = [{ itemId: "a1", exposed: true }];
  return seal({
    schema: DATASET_SCHEMA,
    cardDigest: card,
    frame: { inclusion: "In the frozen window", exclusion: "Republications" },
    strata,
    strataDigest: strataDigestOf(strata),
    partitions: [partition("dev", "a1", "a2", "a3"), partition("eval-open", "c1"), partition("eval-sealed", "d1"), partition("test", "b1")],
    duplicateGroups: [group("g1", "s1", "a1", "a2"), group("g2", "s2", "a3")],
    splitCommitments: [{ splitId: "split", commitment: digest("1") }],
    auditSampleSeedCommitment: digest("3"),
    exposures,
    goldProvenance: { sourcePasses: [] },
    custodianAttestationDigest: digest("e"),
    devFrozenAt,
    fieldSupport: {
      fieldSupportPopulationDigest: digest("f"),
      fieldAttestationDigest: digest("0"),
      accessoryFieldCells: [
        { eventType: "acquisition", field: "buyer", nCited: 60, status: "diagnostic_insufficient_support" as const },
        { eventType: "fundraising", field: "raised_amount", nCited: 592, status: "scored" as const },
      ],
    },
    sealedGroupCommitments: [
      { partition: "eval-open" as const, groupsDigest: digest("a") },
      { partition: "eval-sealed" as const, groupsDigest: digest("b") },
      { partition: "test" as const, groupsDigest: digest("c") },
    ],
  });
}
