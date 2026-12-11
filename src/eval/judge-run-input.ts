// EM-J2b split (SPEC s5.4, s9.3): the closed runJudge input and its validation — budget,
// tie-break partitions, sealed allowlist shape, issued cache store and sealed recipient
// custody — resolved into engine-ready values before the first dispatch.
import { computeKMax, strictRecord, validateTieBreakBudget, type TieBreakBudget } from "./judge-budget.js";
import {
  assertPrimaryMakersAllowlisted,
  isOpenCacheStore,
  lookupOpenCacheEntry,
  type OpenCacheEntry,
  type OpenCacheStore,
} from "./judge-custody.js";
import {
  JUDGE_CLAIM_LEVELS,
  OPEN_JUDGE_PARTITIONS,
  type JudgeClaimLevel,
  type JudgePartition,
  type UnresolvedLedgerEntry,
} from "./judge-manifest.js";
import {
  assertJudgeRunCoreInput,
  fail,
  type ExecutionPort,
  type JudgeRunCoreInput,
  type JudgeRunUnit,
} from "./judge-run-closed.js";
import type { CacheLookup, CacheVerdict } from "./judge-run-dispatch.js";
import type { JudgeRunKeyLedger } from "./judge-run-ledger.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeUnitOutcome } from "./judge-run-unresolved.js";
import type { Sha256Hex } from "./judge-types.js";

export interface JudgeRunCoreResult {
  readonly judgeableUnitCount: number;
  readonly residualJudgeUnitCount: number;
  readonly auditJudgeUnitCount: number;
  readonly primaryCompletedUnits: number;
  readonly disagreementUnits: number;
  readonly primaryDisagreementRate: number | null;
  readonly uniqueTieBreakKeys: number;
  readonly attemptedLiveTieBreakCalls: number;
  readonly units: readonly JudgeUnitOutcome[];
  readonly keyLedger: JudgeRunKeyLedger;
  readonly unresolvedLedger: Readonly<Record<string, UnresolvedLedgerEntry>>;
}

export interface JudgeRunInput {
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
  readonly trio: JudgeTrio;
  readonly units: readonly JudgeRunUnit[];
  readonly port: ExecutionPort;
  readonly primaryDispatch?: "live" | "prestage";
  readonly tieBreakBudget: TieBreakBudget;
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly sealedMakerAllowlist: readonly string[];
  readonly cacheStore: OpenCacheStore;
}

export interface JudgeRunResult extends JudgeRunCoreResult {
  readonly K_max: number;
  readonly cachedTieBreakHits: number;
  readonly uncalledDisagreements: number;
  readonly tieBreakCapStopped: boolean;
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly sourceManifestDigests: readonly Sha256Hex[];
}

export interface ValidatedJudgeRunInput {
  readonly coreInput: JudgeRunCoreInput;
  readonly kMax: number;
  readonly tieBreakEnabled: boolean;
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly lookup: CacheLookup;
}

const INPUT_REQUIRED: readonly string[] = [
  "partition", "claimLevel", "trio", "units", "port", "tieBreakBudget", "tieBreakPartitions", "sealedMakerAllowlist", "cacheStore",
];
const INPUT_OPTIONAL: readonly string[] = ["primaryDispatch"];
const trimmedText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();

function validateTieBreakPartitions(value: unknown): readonly JudgePartition[] {
  if (!Array.isArray(value) || value.length === 0) {
    fail("tieBreakPartitions must be a non-empty open-partition list");
  }
  const kept: JudgePartition[] = [];
  for (const entry of value as readonly unknown[]) {
    if (typeof entry !== "string" || !(OPEN_JUDGE_PARTITIONS as readonly string[]).includes(entry)) {
      fail("tieBreakPartitions entries must be open partitions");
    }
    if (kept.length > 0 && !(kept[kept.length - 1]! < entry)) {
      fail("tieBreakPartitions must be sorted unique");
    }
    kept.push(entry as JudgePartition);
  }
  return Object.freeze(kept);
}

function validateAllowlistShape(value: unknown): readonly string[] {
  if (!Array.isArray(value) || (value.length !== 0 && value.length !== 2)) {
    fail("sealedMakerAllowlist must be [] or exactly the two primary makers");
  }
  const kept = [...(value as readonly unknown[])];
  for (const entry of kept) {
    if (!trimmedText(entry)) {
      fail("sealedMakerAllowlist entries must be trimmed maker ids");
    }
  }
  if (kept.length === 2 && !(kept[0]! < kept[1]!)) {
    fail("sealedMakerAllowlist must be sorted unique");
  }
  return Object.freeze(kept as string[]);
}

function cacheVerdictOf(entry: OpenCacheEntry | null): CacheVerdict | null {
  if (entry === null) {
    return null;
  }
  if (entry.reasonCode === undefined) {
    return { acceptable: entry.acceptable, sourceManifestDigest: entry.sourceManifestDigest };
  }
  return { acceptable: entry.acceptable, reasonCode: entry.reasonCode, sourceManifestDigest: entry.sourceManifestDigest };
}

/** Closed validation of every runJudge field before any port probe, call or cache custody check. */
export function validateJudgeRunInput(input: JudgeRunInput): ValidatedJudgeRunInput {
  const record = strictRecord(input, INPUT_REQUIRED, INPUT_OPTIONAL, "judge-run input");
  if (typeof record.claimLevel !== "string" || !JUDGE_CLAIM_LEVELS.includes(record.claimLevel as JudgeClaimLevel)) {
    fail("claimLevel must be a closed judge claim level");
  }
  const budget = validateTieBreakBudget(record.tieBreakBudget);
  const partitions = validateTieBreakPartitions(record.tieBreakPartitions);
  const allowlist = validateAllowlistShape(record.sealedMakerAllowlist);
  if (!isOpenCacheStore(record.cacheStore)) {
    fail("cacheStore must be an issued open cache store");
  }
  const claimLevel = record.claimLevel as JudgeClaimLevel;
  const partition = record.partition as JudgePartition;
  const store = record.cacheStore as OpenCacheStore;
  const coreInput: JudgeRunCoreInput = {
    partition,
    trio: record.trio as JudgeTrio,
    units: record.units as readonly JudgeRunUnit[],
    port: record.port as ExecutionPort,
    ...(record.primaryDispatch === undefined ? {} : { primaryDispatch: record.primaryDispatch as "live" | "prestage" }),
  };
  assertJudgeRunCoreInput(coreInput);
  if (allowlist.length > 0) {
    assertPrimaryMakersAllowlisted(coreInput.trio, allowlist);
  }
  const lookup: CacheLookup = (judgeKey: Sha256Hex): CacheVerdict | null =>
    cacheVerdictOf(lookupOpenCacheEntry(store, judgeKey, partition, claimLevel));
  const enabled = partitions.includes(partition);
  return Object.freeze({
    coreInput,
    kMax: computeKMax(budget, coreInput.units.length),
    tieBreakEnabled: enabled,
    tieBreakPartitions: partitions,
    lookup,
  });
}
