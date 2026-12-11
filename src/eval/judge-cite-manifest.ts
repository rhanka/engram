// EM-J3a (SPEC s5.2): the per-key run manifest for a J-CITE bundle run. The
// payload binds registered digests, seat bindings, population and file
// digests, budget telemetry and both ledgers; it round-trips the closed
// manifest parser before any file is written.
import { digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import { canonicalFileBytes, failCite } from "./judge-bundle-write.js";
import type { JudgeCiteBinding } from "./judge-cite-binding.js";
import { provenanceOf, registeredOf } from "./judge-cite-eligible.js";
import type { CiteFiles } from "./judge-cite-records.js";
import { sortedJudgePair } from "./judge-cite-records.js";
import {
  judgeRunManifestDigest, parseJudgeRunManifest,
  type CacheProvenanceEntry, type JudgeClaimLevel, type JudgePartition,
  type JudgeRunManifest, type JudgeSeatBinding, type TieBreakBudget,
} from "./judge-manifest.js";
import { makerMapDigest, makerMapVersion } from "./maker-map.js";
import type { JudgeSeat, Sha256Hex } from "./judge-types.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeRunResult } from "./judge-run-input.js";
import type { JudgeVerifyEligibleUnit, RegisteredJudgeRun } from "./judge-verify-types.js";

export interface CiteManifestBuild {
  readonly manifest: JudgeRunManifest;
  readonly registered: RegisteredJudgeRun;
}

function seatBindingOf(seat: JudgeSeat, maker: string): JudgeSeatBinding {
  return { provider: seat.provider, seatId: seat.seatId, maker, identity: seat.identity };
}

/** Assemble the manifest and the verifier registration from one validated run. */
export function buildCiteManifest(args: {
  readonly binding: JudgeCiteBinding;
  readonly trio: JudgeTrio;
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
  readonly sourceBundleDigest: Sha256Hex;
  readonly result: JudgeRunResult;
  readonly eligible: readonly JudgeVerifyEligibleUnit[];
  readonly files: CiteFiles;
  readonly tieBreakBudget: TieBreakBudget;
  readonly sealedMakerAllowlist: readonly string[];
  readonly inputCacheProvenance: readonly CacheProvenanceEntry[];
}): CiteManifestBuild {
  const { binding, trio, result, eligible, files } = args;
  const judges = sortedJudgePair(trio);
  const provenance = provenanceOf(args.inputCacheProvenance, result);
  const payload: Record<string, unknown> = {
    schema: "engram.eval.judge-run-manifest/v1",
    cardDigest: binding.cardDigest,
    stubDigest: binding.stubDigest,
    datasetDigest: binding.datasetDigest,
    extractionRunDigest: binding.extractionRunDigest,
    sourceBundleDigest: args.sourceBundleDigest,
    partition: args.partition,
    claimLevel: args.claimLevel,
    judgeConfigId: binding.judgeConfigId,
    judgeConfigDigest: binding.judgeConfigDigest,
    tieBreakPartitions: [...result.tieBreakPartitions],
    makerMapVersion,
    makerMapDigest: makerMapDigest(),
    tuningRecordDigest: binding.tuningRecordDigest,
    testSelectionDigest: binding.testSelectionDigest,
    slateId: null,
    slateDigest: null,
    receiptDigest: null,
    runAttemptId: null,
    primarySeats: [
      seatBindingOf(trio.primaryA, binding.seatMakers.primaryA),
      seatBindingOf(trio.primaryB, binding.seatMakers.primaryB),
    ],
    tieBreakerSeat: seatBindingOf(trio.tieBreaker, binding.seatMakers.tieBreaker),
    primaryJudges: [...judges],
    tieBreaker: trio.tieBreaker.identity,
    sealedMakerAllowlist: [...args.sealedMakerAllowlist],
    eligibleUnitsDigest: digestOfPreimage(eligible),
    judgeableUnitCount: result.judgeableUnitCount,
    residualJudgeUnitCount: result.residualJudgeUnitCount,
    auditJudgeUnitCount: result.auditJudgeUnitCount,
    primaryJudgeFileDigest: files.primaryFile.judgeDigest,
    primaryJudgeFileSha256: sha256Hex(canonicalFileBytes(files.primaryFile)),
    auditPrimaryJudgeFileDigest: files.auditFile === null ? null : files.auditFile.judgeDigest,
    auditPrimaryJudgeFileSha256: files.auditFile === null ? null : sha256Hex(canonicalFileBytes(files.auditFile)),
    tieBreakFileDigest: files.tieFile.judgeDigest,
    tieBreakFileSha256: sha256Hex(canonicalFileBytes(files.tieFile)),
    inputCacheProvenance: [...provenance],
    tieBreakBudget: { ...args.tieBreakBudget },
    primaryCompletedUnits: result.primaryCompletedUnits,
    disagreementUnits: result.disagreementUnits,
    uniqueTieBreakKeys: result.uniqueTieBreakKeys,
    K_max: result.K_max,
    cachedTieBreakHits: result.cachedTieBreakHits,
    attemptedLiveTieBreakCalls: result.attemptedLiveTieBreakCalls,
    uncalledDisagreements: result.uncalledDisagreements,
    tieBreakCapStopped: result.tieBreakCapStopped,
    keyLedger: {
      primary: [...result.keyLedger.primary],
      tieBreak: [...result.keyLedger.tieBreak],
    },
    unresolvedLedger: result.unresolvedLedger,
  };
  const manifestDigest = judgeRunManifestDigest(payload as never);
  const manifestObject: Record<string, unknown> = { ...payload, manifestDigest };
  let manifest: JudgeRunManifest;
  try {
    manifest = parseJudgeRunManifest(manifestObject);
  } catch (error) {
    failCite("manifest_invalid", (error as Error).message);
  }
  const registered = registeredOf({
    binding,
    manifest,
    partition: args.partition,
    claimLevel: args.claimLevel,
    sourceBundleDigest: args.sourceBundleDigest,
    tieBreakPartitions: result.tieBreakPartitions,
    provenance,
    eligible,
  });
  return { manifest, registered };
}
