// EM-M1b1 (L11a, SPEC §3:164-219) frame, strata and partition blocks of `engram.eval.dataset/v1`.
// The strata table carries per-unit inclusion probabilities pi_i and Horvitz-Thompson weights
// w_i = 1/pi_i with their own digest. NOTE-D-L11b §3: only `dev` publishes item ids and their
// digest; the three custody partitions publish a list commitment only. Pure: no clock, no egress,
// no randomness.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { ALL_PARTITIONS } from "./task-card-types.js";
import type { Sha256Hex } from "./judge-types.js";
import { closed, closedArray, isPartition, nat, need, peek, text } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
import type { DatasetPartition, FrameDefinition, PartitionItems, StratumRow } from "./dataset-types.js";

// Allow roundoff in the product w_i * pi_i, which must be 1.
const RECIPROCAL_TOLERANCE = 1e-12;
const FRAME_KEYS: readonly string[] = ["inclusion", "exclusion"];
const STRATUM_KEYS: readonly string[] = ["stratumId", "frameN", "inclusionProbability", "weight", "sample"];
const PARTITION_KEYS: readonly string[] = ["partition", "itemIds", "itemIdsDigest"];
const SEALED_PARTITION_KEYS: readonly string[] = ["partition", "itemIdsDigest"];

const samplePreimage = (sample: Readonly<Record<DatasetPartition, number>>): Rec => ({
  dev: sample.dev, "eval-open": sample["eval-open"], "eval-sealed": sample["eval-sealed"], test: sample.test,
});
export const strataDigestOf = (rows: readonly StratumRow[]): Sha256Hex => digestOfPreimage({
  kind: "engram.eval.dataset.strata/v1",
  rows: rows.map((row) => ({ stratumId: row.stratumId, frameN: row.frameN, inclusionProbability: row.inclusionProbability,
    weight: row.weight, sample: samplePreimage(row.sample) })),
});
export const itemIdsDigestOf = (itemIds: readonly string[]): Sha256Hex => digestOfPreimage({
  kind: "engram.eval.dataset.items/v1", itemIds: [...itemIds],
});

export function parseFrame(value: unknown): FrameDefinition {
  const frame = closed(value, FRAME_KEYS, "frame");
  need(text(frame.inclusion), "frame", "frame.inclusion must be a trimmed non-empty string");
  need(text(frame.exclusion), "frame", "frame.exclusion must be a trimmed non-empty string");
  return Object.freeze({ inclusion: frame.inclusion, exclusion: frame.exclusion });
}

function parseStratum(value: unknown): StratumRow {
  const row = closed(value, STRATUM_KEYS, "stratum");
  need(text(row.stratumId), "strata", "stratum.stratumId must be a trimmed non-empty string");
  const stratumId = row.stratumId;
  need(nat(row.frameN), "strata", `stratum ${stratumId} frameN must be a non-negative integer`);
  const frameN = row.frameN;
  need(typeof row.inclusionProbability === "number" && Number.isFinite(row.inclusionProbability)
    && row.inclusionProbability > 0 && row.inclusionProbability <= 1, "strata",
  `stratum ${stratumId} inclusionProbability must be a finite number in (0, 1]`);
  const inclusionProbability = row.inclusionProbability;
  need(typeof row.weight === "number" && Number.isFinite(row.weight) && row.weight > 0, "strata",
    `stratum ${stratumId} weight must be finite and > 0`);
  const weight = row.weight;
  need(Math.abs(weight * inclusionProbability - 1) <= RECIPROCAL_TOLERANCE, "strata",
    `stratum ${stratumId} weight must be 1/inclusionProbability (w_i = 1/pi_i)`);
  const sample = closed(row.sample, ALL_PARTITIONS, `stratum ${stratumId} sample`);
  const counts: Record<string, number> = {};
  let drawn = 0;
  for (const partition of ALL_PARTITIONS) {
    const count = sample[partition];
    need(nat(count), "strata", `stratum ${stratumId} sample.${partition} must be a non-negative integer`);
    counts[partition] = count;
    drawn += count;
  }
  need(drawn <= frameN, "strata", `stratum ${stratumId} draws ${drawn} items from a frame of ${frameN}`);
  return Object.freeze({ stratumId, frameN, inclusionProbability, weight,
    sample: Object.freeze(counts as Record<DatasetPartition, number>) });
}

export function parseStrata(value: unknown, digest: Sha256Hex): readonly StratumRow[] {
  const entries = closedArray(value, "strata");
  need(entries.length > 0, "strata", "strata must be a non-empty table");
  const rows: StratumRow[] = [];
  for (const entry of entries) {
    const row = parseStratum(entry);
    need(!rows.some((previous) => previous.stratumId === row.stratumId), "strata",
      `duplicate stratumId refused: ${row.stratumId}`);
    rows.push(row);
  }
  need(rows.every((row, index) => index === 0 || rows[index - 1]!.stratumId < row.stratumId), "strata",
    "strata must be sorted by stratumId");
  need(digest === strataDigestOf(rows), "digest", "strataDigest mismatch: recompute it from the strata table");
  return Object.freeze(rows);
}

export function parseItemIds(value: unknown, label: string): readonly string[] {
  const ids: string[] = [];
  for (const entry of closedArray(value, label)) {
    need(text(entry), "partitions", `${label} entries must be trimmed non-empty item ids`);
    const previous = ids.at(-1);
    need(previous === undefined || previous < entry, "partitions", `${label} entries must be sorted and distinct`);
    ids.push(entry);
  }
  return Object.freeze(ids);
}

function parsePartitionRow(value: unknown): PartitionItems {
  const partition = peek(value, "partition", "partition row");
  need(isPartition(partition), "partitions", "a partition row must name dev, eval-open, eval-sealed or test");
  if (partition !== "dev") {
    need(!Object.hasOwn(value as object, "itemIds"), "partitions",
      `partition ${partition} must not carry itemIds: sealed item ids stay under custody`);
    const sealedRow = closed(value, SEALED_PARTITION_KEYS, `partition ${partition}`);
    const itemIdsDigest = sealedRow.itemIdsDigest;
    need(isDigest(itemIdsDigest), "digest", `partition ${partition} itemIdsDigest must be 64-hex`);
    return Object.freeze({ partition, itemIdsDigest });
  }
  const row = closed(value, PARTITION_KEYS, `partition ${partition}`);
  const itemIds = parseItemIds(row.itemIds, `partition ${partition} itemIds`);
  const itemIdsDigest = row.itemIdsDigest;
  need(isDigest(itemIdsDigest), "digest", `partition ${partition} itemIdsDigest must be 64-hex`);
  need(itemIdsDigest === itemIdsDigestOf(itemIds), "digest",
    `partition ${partition} itemIdsDigest mismatch: recompute it from the item ids`);
  return Object.freeze({ partition, itemIds, itemIdsDigest });
}

export function parsePartitions(value: unknown): readonly PartitionItems[] {
  const entries = closedArray(value, "partitions");
  need(entries.length === ALL_PARTITIONS.length, "partitions",
    "partitions must list exactly dev, eval-open, eval-sealed, test");
  const rows: PartitionItems[] = [];
  for (const entry of entries) {
    rows.push(parsePartitionRow(entry));
  }
  need(rows.every((row, index) => row.partition === ALL_PARTITIONS[index]), "partitions",
    "partitions must be listed in dev, eval-open, eval-sealed, test order");
  return Object.freeze(rows);
}

// NOTE-D-L11b §3: the dev list is the only item list a manifest publishes. Groups, exposures and
// the frame-count check read it; every custody list stays behind its commitment.
export function devItemIds(partitions: readonly PartitionItems[]): readonly string[] {
  const first = partitions[0];
  need(first !== undefined, "partitions", "partitions must list dev first");
  need(first.partition === "dev", "partitions", "partitions must list dev first");
  return first.itemIds;
}

// SPEC §3: the strata table carries the frame counts and the sample counts per partition. Only the
// dev count can be reconciled with a published list; each other count is its strata sample sum.
export function checkFrameCounts(strata: readonly StratumRow[], partitions: readonly PartitionItems[]): void {
  const dev = devItemIds(partitions);
  const drawn = strata.reduce((sum, stratum) => sum + stratum.sample.dev, 0);
  need(drawn === dev.length, "strata", `strata dev sample counts must equal the dev item count: ${drawn} vs ${dev.length}`);
}
