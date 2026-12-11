// EM-J3a (SPEC s5.2): the registered binding a J-CITE run stamps into its
// manifest — upstream digests the runner cannot know, plus the three seat
// makers, cross-checked against the maker map wherever the seat is mapped.
import { isDigest } from "../ontology-guardian/types.js";
import { closedPlainRecord } from "./judge-bundle-closed.js";
import { failCite } from "./judge-bundle-write.js";
import type { DigestOrNull } from "./judge-manifest.js";
import { makerOfSeat } from "./maker-map.js";
import type { JudgeClaimLevel, JudgePartition } from "./judge-manifest.js";
import type { JudgeSeat, Sha256Hex } from "./judge-types.js";
import type { JudgeTrio } from "./judge-trio.js";

export interface CiteSeatMakers {
  readonly primaryA: string;
  readonly primaryB: string;
  readonly tieBreaker: string;
}
export interface JudgeCiteBinding {
  readonly cardDigest: DigestOrNull;
  readonly stubDigest: DigestOrNull;
  readonly datasetDigest: DigestOrNull;
  readonly extractionRunDigest: DigestOrNull;
  readonly judgeConfigId: string;
  readonly judgeConfigDigest: Sha256Hex;
  readonly tuningRecordDigest: DigestOrNull;
  readonly testSelectionDigest: DigestOrNull;
  readonly seatMakers: CiteSeatMakers;
}

const trimmedText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();
const BINDING_DIGESTS_NULL = [
  "cardDigest", "stubDigest", "datasetDigest", "extractionRunDigest", "tuningRecordDigest", "testSelectionDigest",
] as const;

function digestOrNullField(record: Record<string, unknown>, field: string): DigestOrNull {
  const value = record[field];
  if (value !== null && !isDigest(value)) {
    failCite("binding_digest", `binding ${field} must be 64-hex or null`);
  }
  return value as DigestOrNull;
}

function validateSeatMakers(value: unknown): CiteSeatMakers {
  const record = closedPlainRecord(value, ["primaryA", "primaryB", "tieBreaker"], [], "binding seatMakers");
  const makers: Record<string, string> = {};
  for (const field of ["primaryA", "primaryB", "tieBreaker"]) {
    const maker = record[field];
    if (!trimmedText(maker)) {
      failCite("binding_maker", `binding seatMakers ${field} must be a trimmed maker id`);
    }
    makers[field] = maker;
  }
  return Object.freeze({
    primaryA: makers.primaryA!,
    primaryB: makers.primaryB!,
    tieBreaker: makers.tieBreaker!,
  });
}

/** Closed validation of the registered binding before any dispatch or write. */
export function validateCiteBinding(value: unknown): JudgeCiteBinding {
  const required = [...BINDING_DIGESTS_NULL, "judgeConfigId", "judgeConfigDigest", "seatMakers"];
  const record = closedPlainRecord(value, required, [], "judge-cite binding");
  const digests: Record<string, DigestOrNull> = {};
  for (const field of BINDING_DIGESTS_NULL) {
    digests[field] = digestOrNullField(record, field);
  }
  if (!isDigest(record.judgeConfigDigest)) {
    failCite("binding_digest", "binding judgeConfigDigest must be 64-hex");
  }
  if (!trimmedText(record.judgeConfigId)) {
    failCite("binding_id", "binding judgeConfigId must be trimmed non-empty");
  }
  return Object.freeze({
    cardDigest: digests.cardDigest!,
    stubDigest: digests.stubDigest!,
    datasetDigest: digests.datasetDigest!,
    extractionRunDigest: digests.extractionRunDigest!,
    judgeConfigId: record.judgeConfigId,
    judgeConfigDigest: record.judgeConfigDigest,
    tuningRecordDigest: digests.tuningRecordDigest!,
    testSelectionDigest: digests.testSelectionDigest!,
    seatMakers: validateSeatMakers(record.seatMakers),
  });
}

/**
 * Manifest binding rules that depend only on the binding, partition and claim
 * level (the digest iff-rules of the closed manifest parser), checked before
 * dispatch so an unbindable run never consumes a judge call.
 */
export function assertBindingForPartition(
  binding: JudgeCiteBinding,
  partition: JudgePartition,
  claimLevel: JudgeClaimLevel,
): void {
  const discovery = claimLevel === "discovery";
  if (discovery) {
    if (!isDigest(binding.stubDigest)) {
      failCite("binding_digest", "binding stubDigest must be 64-hex on discovery");
    }
    if (binding.cardDigest !== null) {
      failCite("binding_digest", "binding cardDigest must be null on discovery");
    }
    if (binding.datasetDigest !== null) {
      failCite("binding_digest", "binding datasetDigest must be null on discovery");
    }
  } else {
    if (!isDigest(binding.cardDigest)) {
      failCite("binding_digest", "binding cardDigest must be 64-hex unless discovery");
    }
    if (binding.stubDigest !== null) {
      failCite("binding_digest", "binding stubDigest must be null unless discovery");
    }
    if (!isDigest(binding.datasetDigest)) {
      failCite("binding_digest", "binding datasetDigest must be 64-hex unless discovery");
    }
    if (!isDigest(binding.extractionRunDigest)) {
      failCite("binding_digest", "binding extractionRunDigest must be 64-hex unless discovery");
    }
  }
  const needsTuning = partition === "test" || partition === "eval-open" || partition === "eval-sealed";
  if (needsTuning && !isDigest(binding.tuningRecordDigest)) {
    failCite("binding_digest", "binding tuningRecordDigest must be 64-hex on this partition");
  }
  const needsSelection = partition === "eval-open" || partition === "eval-sealed";
  if (needsSelection && !isDigest(binding.testSelectionDigest)) {
    failCite("binding_digest", "binding testSelectionDigest must be 64-hex on this partition");
  }
  if (!needsSelection && binding.testSelectionDigest !== null) {
    failCite("binding_digest", "binding testSelectionDigest must be null on this partition");
  }
}

function assertMakerAgrees(seat: JudgeSeat, supplied: string, label: string): void {
  const mapped = makerOfSeat(seat);
  if (mapped !== null && mapped.maker !== supplied) {
    failCite("seat_maker_mismatch", `seat ${label} maker ${supplied} differs from maker map maker ${mapped.maker}`);
  }
}

/** Supplied makers must agree with the maker map where mapped, and be distinct. */
export function assertSeatMakers(trio: JudgeTrio, makers: CiteSeatMakers): void {
  assertMakerAgrees(trio.primaryA, makers.primaryA, "primaryA");
  assertMakerAgrees(trio.primaryB, makers.primaryB, "primaryB");
  assertMakerAgrees(trio.tieBreaker, makers.tieBreaker, "tieBreaker");
  const distinct = new Set([makers.primaryA, makers.primaryB, makers.tieBreaker]);
  if (distinct.size !== 3) {
    failCite("seat_maker_mismatch", "the three seat makers must be distinct");
  }
}
