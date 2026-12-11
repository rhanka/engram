// EM-J3a (SPEC s5.2): strict closed parsing of input cache provenance and the
// pre-dispatch custody agreement it must satisfy. Entries are parsed through
// the descriptor boundary (unknown keys, accessors, symbols and inherited
// properties refuse; no getter runs), then every supplied digest must name an
// issued cache-store source and cover every primary cache hit the store will
// produce for this run — all before any judge dispatch.
import { isDigest } from "../ontology-guardian/types.js";
import { closedArrayValues, closedPlainRecord } from "./judge-bundle-closed.js";
import { failCite } from "./judge-bundle-write.js";
import { isOpenCacheStore, lookupOpenCacheEntry, type OpenCacheStore } from "./judge-custody-cache.js";
import {
  JUDGE_CLAIM_LEVELS, JUDGE_PARTITIONS,
  type CacheProvenanceEntry, type JudgeClaimLevel, type JudgePartition,
} from "./judge-manifest.js";
import type { JudgeVerifyEligibleUnit } from "./judge-verify-types.js";

const PROVENANCE_KEYS: readonly string[] = [
  "manifestDigest", "primaryJudgeFileSha256", "auditPrimaryJudgeFileSha256",
  "tieBreakFileSha256", "partition", "claimLevel",
];

function digestField(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (!isDigest(value)) {
    failCite("cache_provenance", `cache provenance ${field} must be 64-hex`);
  }
  return value as string;
}

function digestOrNullField(record: Record<string, unknown>, field: string): string | null {
  const value = record[field];
  if (value !== null && !isDigest(value)) {
    failCite("cache_provenance", `cache provenance ${field} must be 64-hex or null`);
  }
  return value as string | null;
}

function parseProvenanceEntry(value: unknown): CacheProvenanceEntry {
  const record = closedPlainRecord(value, PROVENANCE_KEYS, [], "cache provenance entry");
  if (typeof record.partition !== "string" || !(JUDGE_PARTITIONS as readonly string[]).includes(record.partition)) {
    failCite("cache_provenance", "cache provenance partition must be a closed judge partition");
  }
  if (record.partition === "eval-sealed") {
    failCite("cache_provenance", "cache provenance must never reference an eval-sealed bundle");
  }
  if (typeof record.claimLevel !== "string" || !(JUDGE_CLAIM_LEVELS as readonly string[]).includes(record.claimLevel)) {
    failCite("cache_provenance", "cache provenance claimLevel must be a closed judge claim level");
  }
  return Object.freeze({
    manifestDigest: digestField(record, "manifestDigest"),
    primaryJudgeFileSha256: digestField(record, "primaryJudgeFileSha256"),
    auditPrimaryJudgeFileSha256: digestOrNullField(record, "auditPrimaryJudgeFileSha256"),
    tieBreakFileSha256: digestOrNullField(record, "tieBreakFileSha256"),
    partition: record.partition as JudgePartition,
    claimLevel: record.claimLevel as JudgeClaimLevel,
  });
}

/** Strictly parses every provenance entry before any normalisation or sorting. */
export function parseCacheProvenance(value: unknown): readonly CacheProvenanceEntry[] {
  const entries = closedArrayValues(value, "inputCacheProvenance");
  const parsed = entries.map((entry) => parseProvenanceEntry(entry));
  const seen = new Set<string>();
  for (const entry of parsed) {
    if (seen.has(entry.manifestDigest)) {
      failCite("cache_provenance", `duplicate cache provenance manifestDigest ${entry.manifestDigest}`);
    }
    seen.add(entry.manifestDigest);
  }
  return Object.freeze(parsed);
}

/**
 * The pre-dispatch half of provenance agreement: the store must be issued,
 * every supplied digest must be a store source digest, every primary hit the
 * store will serve must be supplied, and discovery material must seed only
 * discovery runs. Equality with the tie-break hits stays result-dependent.
 */
export function assertProvenanceForStore(args: {
  readonly supplied: readonly CacheProvenanceEntry[];
  readonly cacheStore: OpenCacheStore;
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
  readonly eligible: readonly JudgeVerifyEligibleUnit[];
}): void {
  if (!isOpenCacheStore(args.cacheStore)) {
    failCite("cache_store", "cacheStore must be an issued open cache store");
  }
  const storeDigests = new Set(args.cacheStore.entries.map((entry) => entry.sourceManifestDigest));
  for (const entry of args.supplied) {
    if (!storeDigests.has(entry.manifestDigest)) {
      failCite("cache_provenance_mismatch", `cache provenance ${entry.manifestDigest} is not a cache-store source digest`);
    }
  }
  const suppliedDigests = new Set(args.supplied.map((entry) => entry.manifestDigest));
  for (const unit of args.eligible) {
    for (const key of [unit.keyPrimaryA, unit.keyPrimaryB]) {
      const hit = lookupOpenCacheEntry(args.cacheStore, key, args.partition, args.claimLevel);
      if (hit !== null && !suppliedDigests.has(hit.sourceManifestDigest)) {
        failCite("cache_provenance_mismatch", "inputCacheProvenance omits a primary cache-hit source digest");
      }
    }
  }
  const discoveryRun = args.partition === "discovery" && args.claimLevel === "discovery";
  if (!discoveryRun && args.supplied.some((entry) => entry.claimLevel === "discovery" || entry.partition === "discovery")) {
    failCite("cache_provenance_mismatch", "discovery bundles may seed only discovery runs");
  }
}
