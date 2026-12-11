// EM-J2b split (SPEC s5.2): the separate open-partition cache store. Immutable verified-bundle
// hits only: an entry keeps its originating runRef and sourceManifestDigest, discovery entries
// seed discovery runs only, and sealed material never enters the open store.
import { isDigest } from "../ontology-guardian/types.js";
import { strictRecord } from "./judge-budget.js";
import { JUDGE_CLAIM_LEVELS, JUDGE_PARTITIONS, type JudgeClaimLevel, type JudgePartition } from "./judge-manifest.js";
import { byString, fail } from "./judge-run-closed.js";
import type { JudgeReasonCode, Sha256Hex } from "./judge-types.js";

const SUPPORT_CODES: readonly JudgeReasonCode[] = ["verbatim-support", "paraphrase-support", "normalized-support"];
const REFUTE_CODES: readonly JudgeReasonCode[] = ["no-support", "contradicted", "wrong-source", "insufficient-context"];
const ENTRY_REQUIRED: readonly string[] = ["judgeKey", "acceptable", "runRef", "sourceManifestDigest", "partition", "claimLevel"];
export interface OpenCacheEntry {
  readonly judgeKey: Sha256Hex;
  readonly acceptable: boolean;
  readonly reasonCode?: JudgeReasonCode;
  readonly runRef: string;
  readonly sourceManifestDigest: Sha256Hex;
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
}
export interface OpenCacheStore { readonly entries: readonly OpenCacheEntry[] }
const issuedStores = new WeakSet<object>();
const trimmedText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const oneOf = (value: unknown, set: readonly string[]): boolean => typeof value === "string" && set.includes(value);

function validateCacheEntry(value: unknown): OpenCacheEntry {
  const record = strictRecord(value, ENTRY_REQUIRED, ["reasonCode"], "open cache entry");
  if (!isDigest(record.judgeKey) || !isDigest(record.sourceManifestDigest)) {
    fail("open cache entry digests must be 64-hex");
  }
  if (typeof record.acceptable !== "boolean") {
    fail("open cache entry acceptable must be boolean");
  }
  if (!trimmedText(record.runRef)) {
    fail("open cache entry runRef must be trimmed non-empty");
  }
  if (!oneOf(record.partition, JUDGE_PARTITIONS)) {
    fail("open cache entry partition must be a closed judge partition");
  }
  if (record.partition === "eval-sealed") {
    fail("open cache store refuses eval-sealed entries");
  }
  if (!oneOf(record.claimLevel, JUDGE_CLAIM_LEVELS)) {
    fail("open cache entry claimLevel must be a closed judge claim level");
  }
  const acceptable = record.acceptable as boolean;
  if (Object.hasOwn(record, "reasonCode")) {
    const codes = acceptable ? SUPPORT_CODES : REFUTE_CODES;
    if (!oneOf(record.reasonCode, codes)) {
      fail("open cache entry reasonCode must be closed and consistent with the verdict");
    }
  }
  const base = {
    judgeKey: record.judgeKey as Sha256Hex,
    acceptable,
    runRef: record.runRef as string,
    sourceManifestDigest: record.sourceManifestDigest as Sha256Hex,
    partition: record.partition as JudgePartition,
    claimLevel: record.claimLevel as JudgeClaimLevel,
  };
  if (!Object.hasOwn(record, "reasonCode")) {
    return Object.freeze(base);
  }
  return Object.freeze({ ...base, reasonCode: record.reasonCode as JudgeReasonCode });
}

function sameCacheEntry(a: OpenCacheEntry, b: OpenCacheEntry): boolean {
  if (a.acceptable !== b.acceptable || a.runRef !== b.runRef || a.partition !== b.partition) {
    return false;
  }
  if (a.claimLevel !== b.claimLevel || a.sourceManifestDigest !== b.sourceManifestDigest) {
    return false;
  }
  return a.reasonCode === b.reasonCode;
}

/** The sole construction path for an open cache store: closed entries, one immutable entry per key. */
export function createOpenCacheStore(entries: readonly OpenCacheEntry[]): OpenCacheStore {
  if (!Array.isArray(entries)) {
    fail("open cache entries must be an array");
  }
  const byKey = new Map<Sha256Hex, OpenCacheEntry>();
  for (const raw of entries) {
    const entry = validateCacheEntry(raw);
    const seen = byKey.get(entry.judgeKey);
    if (seen === undefined) {
      byKey.set(entry.judgeKey, entry);
    } else if (!sameCacheEntry(seen, entry)) {
      fail("one judgeKey carries conflicting open cache entries");
    }
  }
  const sorted = [...byKey.values()].sort((x, y) => byString(x.judgeKey, y.judgeKey));
  const store: OpenCacheStore = Object.freeze({ entries: Object.freeze(sorted) });
  issuedStores.add(store);
  return store;
}

/** Runtime brand: a hand-built {entries} object is not an issued open cache store. */
export function isOpenCacheStore(value: unknown): value is OpenCacheStore {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return issuedStores.has(value) && Object.isFrozen(value);
}

/** Custody lookup: sealed runs see nothing; discovery material seeds discovery runs only, so a
 * discovery entry needs BOTH a discovery destination partition and a discovery claim level (B2). */
export function lookupOpenCacheEntry(
  store: OpenCacheStore,
  judgeKey: Sha256Hex,
  partition: JudgePartition,
  claimLevel: JudgeClaimLevel,
): OpenCacheEntry | null {
  if (!isOpenCacheStore(store)) {
    fail("open cache store is not an issued store");
  }
  if (partition === "eval-sealed") {
    return null;
  }
  const entry = store.entries.find((candidate) => candidate.judgeKey === judgeKey) ?? null;
  if (entry === null || entry.partition === "eval-sealed") {
    return null;
  }
  const discoveryMaterial = entry.claimLevel === "discovery" || entry.partition === "discovery";
  const discoveryDestination = partition === "discovery" && claimLevel === "discovery";
  if (discoveryMaterial && !discoveryDestination) {
    return null;
  }
  return entry;
}
