// EM-M1b1 (SPEC §3:164-219): `engram.eval.dataset/v1` schema constant and manifest types. Split
// from ./dataset.js by responsibility (types vs parsers) so neither file packs members to fit the
// ceiling. One member per line: the manifest reads as the SPEC table it encodes.
import type { FieldSupportCommitments, Instant, SealedGroupCommitment } from "./dataset-anchors.js";
import type { GoldProvenance } from "./dataset-sourcepass.js";
import type { Sha256Hex } from "./judge-types.js";
import type { CardPartition } from "./task-card-types.js";

export const DATASET_SCHEMA = "engram.eval.dataset/v1";
export type DatasetPartition = CardPartition;

export interface FrameDefinition {
  readonly inclusion: string;
  readonly exclusion: string;
}
export interface StratumRow {
  readonly stratumId: string;
  readonly frameN: number;
  readonly inclusionProbability: number;
  readonly weight: number;
  readonly sample: Readonly<Record<DatasetPartition, number>>;
}
// NOTE-D-L11b §3: only `dev` publishes its item ids; the three custody partitions carry a
// commitment to their list, so no sealed id can be read back out of a manifest.
export interface DevPartitionItems {
  readonly partition: "dev";
  readonly itemIds: readonly string[];
  readonly itemIdsDigest: Sha256Hex;
}
export interface SealedPartitionItems {
  readonly partition: Exclude<DatasetPartition, "dev">;
  readonly itemIdsDigest: Sha256Hex;
}
export type PartitionItems = DevPartitionItems | SealedPartitionItems;
export interface DuplicateGroup {
  readonly groupId: string;
  readonly stratumId: string;
  readonly partition: "dev";
  readonly memberIds: readonly string[];
}
export interface SplitCommitment {
  readonly splitId: string;
  readonly commitment: Sha256Hex;
}
export interface ExposureFlag {
  readonly itemId: string;
  readonly exposed: boolean;
}
export interface DatasetManifestPayload {
  readonly schema: typeof DATASET_SCHEMA;
  readonly cardDigest: Sha256Hex;
  readonly frame: FrameDefinition;
  readonly strata: readonly StratumRow[];
  readonly strataDigest: Sha256Hex;
  readonly partitions: readonly PartitionItems[];
  readonly duplicateGroups: readonly DuplicateGroup[];
  readonly splitCommitments: readonly SplitCommitment[];
  readonly auditSampleSeedCommitment: Sha256Hex | null;
  readonly exposures: readonly ExposureFlag[];
  readonly goldProvenance: GoldProvenance;
  readonly custodianAttestationDigest: Sha256Hex;
  readonly devFrozenAt: Instant;
  readonly fieldSupport: FieldSupportCommitments | null;
  readonly sealedGroupCommitments: readonly SealedGroupCommitment[];
}
export type DatasetManifest = DatasetManifestPayload & {
  readonly manifestDigest: Sha256Hex;
};
