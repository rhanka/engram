// EM-J3a (SPEC s5.2): eligible units, cache provenance and the verifier
// registration derived from one validated J-CITE run. Eligible units carry
// the three shared-domain v1 keys per unit, sorted by unitId exactly as the
// verifier recomputes `eligibleUnitsDigest`.
import type { CiteJudgeUnit } from "./judge-bundle.js";
import { failCite } from "./judge-bundle-write.js";
import type { JudgeCiteBinding } from "./judge-cite-binding.js";
import { judgeKeyOf } from "./judge-key.js";
import type {
  CacheProvenanceEntry, JudgeClaimLevel, JudgePartition, JudgeRunManifest,
} from "./judge-manifest.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeRunResult } from "./judge-run-input.js";
import type { Sha256Hex } from "./judge-types.js";
import type { JudgeVerifyEligibleUnit, RegisteredJudgeRun } from "./judge-verify-types.js";

/** Eligible units for the verifier: three v1 keys per unit, sorted by unitId. */
export function eligibleUnitsOf(
  units: readonly CiteJudgeUnit[],
  trio: JudgeTrio,
): readonly JudgeVerifyEligibleUnit[] {
  const eligible: JudgeVerifyEligibleUnit[] = [];
  const primaryKeys = new Set<string>();
  for (const unit of units) {
    const entry: JudgeVerifyEligibleUnit = {
      unitId: unit.unitId,
      isAudit: unit.isAudit,
      keyPrimaryA: judgeKeyOf(unit.citation, trio.primaryA.identity),
      keyPrimaryB: judgeKeyOf(unit.citation, trio.primaryB.identity),
      keyTieBreaker: judgeKeyOf(unit.citation, trio.tieBreaker.identity),
    };
    primaryKeys.add(entry.keyPrimaryA);
    primaryKeys.add(entry.keyPrimaryB);
    eligible.push(Object.freeze(entry));
  }
  if (primaryKeys.size !== eligible.length * 2) {
    failCite("eligible_keys_not_unique", "enumerated units share a primary judge key");
  }
  eligible.sort((x, y) => {
    if (x.unitId < y.unitId) {
      return -1;
    }
    if (x.unitId > y.unitId) {
      return 1;
    }
    return 0;
  });
  return Object.freeze(eligible);
}

function plainProvenance(entry: CacheProvenanceEntry): CacheProvenanceEntry {
  return {
    manifestDigest: entry.manifestDigest,
    primaryJudgeFileSha256: entry.primaryJudgeFileSha256,
    auditPrimaryJudgeFileSha256: entry.auditPrimaryJudgeFileSha256,
    tieBreakFileSha256: entry.tieBreakFileSha256,
    partition: entry.partition,
    claimLevel: entry.claimLevel,
  };
}

/** Provenance must equal exactly the cache_hit source digests the ledger cites. */
export function provenanceOf(
  supplied: readonly CacheProvenanceEntry[],
  result: JudgeRunResult,
): readonly CacheProvenanceEntry[] {
  const referenced = new Set<string>();
  for (const entry of result.keyLedger.primary) {
    if (entry.disposition === "cache_hit") {
      referenced.add(entry.sourceManifestDigest!);
    }
  }
  for (const entry of result.keyLedger.tieBreak) {
    if (entry.disposition === "cache_hit") {
      referenced.add(entry.sourceManifestDigest!);
    }
  }
  const suppliedDigests = new Set(supplied.map((entry) => entry.manifestDigest));
  const sameSet = suppliedDigests.size === referenced.size
    && [...referenced].every((digest) => suppliedDigests.has(digest));
  if (!sameSet) {
    failCite("cache_provenance_mismatch", "inputCacheProvenance must equal the cache_hit source digests");
  }
  const plain = supplied.map(plainProvenance);
  plain.sort((x, y) => {
    if (x.manifestDigest < y.manifestDigest) {
      return -1;
    }
    if (x.manifestDigest > y.manifestDigest) {
      return 1;
    }
    return 0;
  });
  return Object.freeze(plain);
}

/** The independently registered view of this run for `verifyJudgeRunEvidence`. */
export function registeredOf(args: {
  readonly binding: JudgeCiteBinding;
  readonly manifest: JudgeRunManifest;
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
  readonly sourceBundleDigest: Sha256Hex;
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly provenance: readonly CacheProvenanceEntry[];
  readonly eligible: readonly JudgeVerifyEligibleUnit[];
}): RegisteredJudgeRun {
  const record: Record<string, unknown> = {
    schema: "engram.eval.judge-run-manifest/v1",
    cardDigest: args.binding.cardDigest,
    stubDigest: args.binding.stubDigest,
    datasetDigest: args.binding.datasetDigest,
    extractionRunDigest: args.binding.extractionRunDigest,
    sourceBundleDigest: args.sourceBundleDigest,
    partition: args.partition,
    claimLevel: args.claimLevel,
    judgeConfigId: args.binding.judgeConfigId,
    judgeConfigDigest: args.binding.judgeConfigDigest,
    tieBreakPartitions: [...args.tieBreakPartitions],
    makerMapVersion: args.manifest.makerMapVersion,
    makerMapDigest: args.manifest.makerMapDigest,
    primarySeats: args.manifest.primarySeats,
    tieBreakerSeat: args.manifest.tieBreakerSeat,
    primaryJudges: args.manifest.primaryJudges,
    tieBreaker: args.manifest.tieBreaker,
    sealedMakerAllowlist: args.manifest.sealedMakerAllowlist,
    tieBreakBudget: args.manifest.tieBreakBudget,
    inputCacheProvenance: [...args.provenance],
    eligibleUnits: args.eligible,
    bundleOnlyDiscovery: args.claimLevel === "discovery" && args.binding.extractionRunDigest === null,
  };
  return record as unknown as RegisteredJudgeRun;
}
