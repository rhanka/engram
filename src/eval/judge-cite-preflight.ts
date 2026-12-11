// EM-J3a (SPEC s5.2): pre-dispatch closed validation for the J-CITE adapter —
// partition/claim closeness, strict array inputs (explicit null refuses, never
// normalises to absence), the sealed allowlist shape and a descriptor-safe
// trio snapshot. Everything here is checkable before dispatch and runs before
// any port probe or call.
import { closedArrayValues, closedPlainRecord } from "./judge-bundle-closed.js";
import { failCite } from "./judge-bundle-write.js";
import type { CiteSeatMakers } from "./judge-cite-binding.js";
import {
  JUDGE_CLAIM_LEVELS, JUDGE_PARTITIONS, OPEN_JUDGE_PARTITIONS,
  type JudgeClaimLevel, type JudgePartition,
} from "./judge-manifest.js";
import type { JudgeIdentity, JudgeSeat } from "./judge-types.js";
import type { JudgeTrio } from "./judge-trio.js";

export interface CiteArrayInputs {
  readonly auditUnitIds: readonly string[];
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly sealedMakerAllowlist: readonly string[];
  readonly primaryDispatch: "live" | "prestage" | undefined;
}

const trimmedText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();

/** Closed partition and claim level values, read from the input snapshot. */
export function citePartitionClaim(record: Record<string, unknown>): {
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
} {
  if (typeof record.partition !== "string" || !(JUDGE_PARTITIONS as readonly string[]).includes(record.partition)) {
    failCite("partition", "partition must be a closed judge partition");
  }
  if (typeof record.claimLevel !== "string" || !(JUDGE_CLAIM_LEVELS as readonly string[]).includes(record.claimLevel)) {
    failCite("claim_level", "claimLevel must be a closed judge claim level");
  }
  return Object.freeze({
    partition: record.partition as JudgePartition,
    claimLevel: record.claimLevel as JudgeClaimLevel,
  });
}

function optionalArrayValues(record: Record<string, unknown>, key: string, what: string): readonly unknown[] {
  if (!Object.hasOwn(record, key)) {
    return Object.freeze([]);
  }
  return closedArrayValues(record[key], what);
}

function tieBreakPartitionsOf(record: Record<string, unknown>): readonly JudgePartition[] {
  const entries = closedArrayValues(record.tieBreakPartitions, "tieBreakPartitions");
  if (entries.length === 0) {
    failCite("tie_break_partitions", "tieBreakPartitions must be a non-empty open-partition list");
  }
  const kept: JudgePartition[] = [];
  for (const entry of entries) {
    if (typeof entry !== "string" || !(OPEN_JUDGE_PARTITIONS as readonly string[]).includes(entry)) {
      failCite("tie_break_partitions", "tieBreakPartitions entries must be open partitions");
    }
    if (kept.length > 0 && !(kept[kept.length - 1]! < entry)) {
      failCite("tie_break_partitions", "tieBreakPartitions must be sorted unique");
    }
    kept.push(entry as JudgePartition);
  }
  return Object.freeze(kept);
}

function sealedAllowlistOf(record: Record<string, unknown>): readonly string[] {
  const entries = closedArrayValues(record.sealedMakerAllowlist, "sealedMakerAllowlist");
  if (entries.length !== 0 && entries.length !== 2) {
    failCite("sealed_allowlist", "sealedMakerAllowlist must be [] or exactly the two primary makers");
  }
  for (const entry of entries) {
    if (!trimmedText(entry)) {
      failCite("sealed_allowlist", "sealedMakerAllowlist entries must be trimmed maker ids");
    }
  }
  if (entries.length === 2) {
    const first = entries[0] as string;
    const second = entries[1] as string;
    if (!(first < second)) {
      failCite("sealed_allowlist", "sealedMakerAllowlist must be sorted unique");
    }
  }
  return Object.freeze([...entries]) as readonly string[];
}

function primaryDispatchOf(record: Record<string, unknown>): "live" | "prestage" | undefined {
  if (!Object.hasOwn(record, "primaryDispatch")) {
    return undefined;
  }
  const value = record.primaryDispatch;
  if (value !== "live" && value !== "prestage") {
    failCite("primary_dispatch", "primaryDispatch must be live or prestage");
  }
  return value;
}

/** Strict array inputs and the optional dispatch mode, before normalisation. */
export function citeArrayInputs(record: Record<string, unknown>): CiteArrayInputs {
  const auditUnitIds = optionalArrayValues(record, "auditUnitIds", "auditUnitIds");
  return Object.freeze({
    auditUnitIds: auditUnitIds as readonly string[],
    tieBreakPartitions: tieBreakPartitionsOf(record),
    sealedMakerAllowlist: sealedAllowlistOf(record),
    primaryDispatch: primaryDispatchOf(record),
  });
}

/** The allowlist must be [] or exactly the two bound primary makers. */
export function assertAllowlistMatchesMakers(allowlist: readonly string[], makers: CiteSeatMakers): void {
  if (allowlist.length === 0) {
    return;
  }
  const expected = [makers.primaryA, makers.primaryB].sort();
  if (allowlist[0] !== expected[0] || allowlist[1] !== expected[1]) {
    failCite("sealed_allowlist", "sealedMakerAllowlist must be [] or exactly the two primary makers");
  }
}

function snapshotIdentity(value: unknown, what: string): JudgeIdentity {
  const record = closedPlainRecord(value, ["model", "modelVersion", "promptDigest"], ["promptId"], what);
  return record as unknown as JudgeIdentity;
}

function snapshotSeat(value: unknown, what: string): JudgeSeat {
  const record = closedPlainRecord(value, ["provider", "seatId", "identity"], [], what);
  const seat = {
    provider: record.provider,
    seatId: record.seatId,
    identity: snapshotIdentity(record.identity, `${what} identity`),
  };
  return Object.freeze(seat) as unknown as JudgeSeat;
}

/** Descriptor-safe trio snapshot: seat and identity getters never run. */
export function snapshotCiteTrio(value: unknown): JudgeTrio {
  const record = closedPlainRecord(value, ["primaryA", "primaryB", "tieBreaker"], [], "trio");
  return Object.freeze({
    primaryA: snapshotSeat(record.primaryA, "trio primaryA"),
    primaryB: snapshotSeat(record.primaryB, "trio primaryB"),
    tieBreaker: snapshotSeat(record.tieBreaker, "trio tieBreaker"),
  });
}
