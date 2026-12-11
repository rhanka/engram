// EM-J3a (SPEC s5.2): cache-hit record provenance for the J-CITE adapter. A
// cache hit keeps its originating bundle's `runRef`, and the custody entry
// must agree with the ledger disposition, verdict and reasonCode before its
// runRef may enter fresh evidence files.
import { failCite } from "./judge-bundle-write.js";
import type { OpenCacheEntry, OpenCacheStore } from "./judge-custody-cache.js";
import type { JudgeReasonCode, Sha256Hex } from "./judge-types.js";

export interface CacheLedgerEntry {
  readonly disposition: string;
  readonly sourceManifestDigest?: Sha256Hex;
}

function cacheEntryFor(store: OpenCacheStore, judgeKey: Sha256Hex): OpenCacheEntry {
  const entry = store.entries.find((candidate) => candidate.judgeKey === judgeKey);
  if (entry === undefined) {
    failCite("cache_record_mismatch", `cache_hit key ${judgeKey} has no custody entry`);
  }
  return entry;
}

/** The `runRef` a completed verdict record must carry: source run on cache hits. */
export function recordRunRef(args: {
  readonly key: Sha256Hex;
  readonly ledger: CacheLedgerEntry;
  readonly acceptable: boolean;
  readonly reasonCode: JudgeReasonCode | undefined;
  readonly cacheStore: OpenCacheStore;
  readonly liveRunRef: string;
}): string {
  if (args.ledger.disposition !== "cache_hit") {
    return args.liveRunRef;
  }
  const entry = cacheEntryFor(args.cacheStore, args.key);
  if (entry.sourceManifestDigest !== args.ledger.sourceManifestDigest) {
    failCite("cache_record_mismatch", `cache_hit key ${args.key} source digest differs from custody entry`);
  }
  if (entry.acceptable !== args.acceptable) {
    failCite("cache_record_mismatch", `cache_hit key ${args.key} verdict differs from custody entry`);
  }
  if (entry.reasonCode !== args.reasonCode) {
    failCite("cache_record_mismatch", `cache_hit key ${args.key} reasonCode differs from custody entry`);
  }
  return entry.runRef;
}
