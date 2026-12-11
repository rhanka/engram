// EM-J3a (SPEC s5.2, s10): the J-CITE bundle adapter. A verified bundle is
// enumerated into N_judge units tagged `isAudit`, judged through the sole
// public `runJudge` entry, and written as fresh immutable evidence: the
// audit-free v1 `primaryFile`, the separate diagnostic `auditPrimaryFile`
// when N_audit > 0, the companion tie-break file and the run manifest.
// `test` and `eval-sealed` refuse before any bundle read or port activity.
import { validateTieBreakBudget } from "./judge-budget.js";
import { closedPlainRecord } from "./judge-bundle-closed.js";
import { enumerateCiteJudgeUnits, readVerifiedCiteBundle, type CiteBundleInput, type CiteJudgeUnit } from "./judge-bundle.js";
import { failCite } from "./judge-bundle-write.js";
import type { BudgetCustodyCapability, OpenCacheStore } from "./judge-custody.js";
import { assertSeatMakers, validateCiteBinding, type JudgeCiteBinding } from "./judge-cite-binding.js";
import { eligibleUnitsOf } from "./judge-cite-eligible.js";
import { buildCiteFiles } from "./judge-cite-files.js";
import { buildCiteManifest } from "./judge-cite-manifest.js";
import { writeCiteFiles } from "./judge-cite-output.js";
import { runJudge, type ExecutionPort, type JudgeRunInput, type JudgeRunResult } from "./judge-run.js";
import type { CacheProvenanceEntry, JudgeClaimLevel, JudgePartition, TieBreakBudget } from "./judge-manifest.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeRunUnit } from "./judge-run-closed.js";
import type { JudgeRunEvidenceBundle, JudgeVerifyEligibleUnit, RegisteredJudgeRun } from "./judge-verify-types.js";

export type { CiteSeatMakers, JudgeCiteBinding } from "./judge-cite-binding.js";

export interface JudgeCiteInput {
  readonly bundle: CiteBundleInput;
  readonly capability: BudgetCustodyCapability;
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
  readonly trio: JudgeTrio;
  readonly port: ExecutionPort;
  readonly primaryDispatch?: "live" | "prestage";
  readonly tieBreakBudget: TieBreakBudget;
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly sealedMakerAllowlist: readonly string[];
  readonly cacheStore: OpenCacheStore;
  readonly auditUnitIds?: readonly string[];
  readonly inputCacheProvenance?: readonly CacheProvenanceEntry[];
  readonly runRef: string;
  readonly outDir: string;
  readonly binding: JudgeCiteBinding;
}
export interface JudgeCiteResult {
  readonly primaryFilePath: string;
  readonly auditPrimaryFilePath: string | null;
  readonly tieBreakFilePath: string;
  readonly manifestFilePath: string;
  readonly bundle: JudgeRunEvidenceBundle;
  readonly registered: RegisteredJudgeRun;
  readonly eligibleUnits: readonly JudgeVerifyEligibleUnit[];
  readonly result: JudgeRunResult;
}

const INPUT_REQUIRED: readonly string[] = [
  "bundle", "capability", "partition", "claimLevel", "trio", "port",
  "tieBreakBudget", "tieBreakPartitions", "sealedMakerAllowlist", "cacheStore",
  "runRef", "outDir", "binding",
];
const INPUT_OPTIONAL: readonly string[] = ["primaryDispatch", "auditUnitIds", "inputCacheProvenance"];
const trimmedText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();

function refusePartition(partition: unknown): void {
  if (partition === "test") {
    failCite("TEST_REQUIRES_EM_T2", "test partition requires EM-T2 and is refused until L33");
  }
  if (partition === "eval-sealed") {
    failCite("EVAL_SEALED_REFUSED", "eval-sealed partition is refused until EM-J3c");
  }
}

function runUnitOf(unit: CiteJudgeUnit): JudgeRunUnit {
  return { unitId: unit.unitId, citation: unit.citation, isAudit: unit.isAudit };
}

/** Run one J-CITE evidence pass over a verified bundle and write its files. */
export function runJudgeCite(input: JudgeCiteInput): JudgeCiteResult {
  const record = closedPlainRecord(input, INPUT_REQUIRED, INPUT_OPTIONAL, "judge-cite input");
  refusePartition(record.partition);
  const binding = validateCiteBinding(record.binding);
  if (!trimmedText(record.runRef)) {
    failCite("run_ref", "runRef must be trimmed non-empty");
  }
  if (!trimmedText(record.outDir)) {
    failCite("out_dir", "outDir must be trimmed non-empty");
  }
  const verified = readVerifiedCiteBundle(record.bundle as CiteBundleInput);
  const auditUnitIds = (record.auditUnitIds ?? []) as readonly string[];
  const units = enumerateCiteJudgeUnits(verified, auditUnitIds);
  const trio = record.trio as JudgeTrio;
  const runInput: JudgeRunInput = {
    partition: record.partition as JudgePartition,
    claimLevel: record.claimLevel as JudgeClaimLevel,
    trio,
    units: units.map(runUnitOf),
    port: record.port as ExecutionPort,
    tieBreakBudget: record.tieBreakBudget as TieBreakBudget,
    tieBreakPartitions: record.tieBreakPartitions as readonly JudgePartition[],
    sealedMakerAllowlist: record.sealedMakerAllowlist as readonly string[],
    cacheStore: record.cacheStore as OpenCacheStore,
  };
  const withDispatch: JudgeRunInput = record.primaryDispatch === undefined
    ? runInput
    : { ...runInput, primaryDispatch: record.primaryDispatch as "live" | "prestage" };
  const result = runJudge(record.capability as BudgetCustodyCapability, withDispatch);
  assertSeatMakers(trio, binding.seatMakers);
  const eligible = eligibleUnitsOf(units, trio);
  const cacheStore = record.cacheStore as OpenCacheStore;
  const files = buildCiteFiles({ units, trio, result, runRef: record.runRef, cacheStore });
  const budget = validateTieBreakBudget(record.tieBreakBudget);
  const provenance = (record.inputCacheProvenance ?? []) as readonly CacheProvenanceEntry[];
  const built = buildCiteManifest({
    binding,
    trio,
    partition: record.partition as JudgePartition,
    claimLevel: record.claimLevel as JudgeClaimLevel,
    sourceBundleDigest: verified.sourceBundleDigest,
    result,
    eligible,
    files,
    tieBreakBudget: budget,
    sealedMakerAllowlist: record.sealedMakerAllowlist as readonly string[],
    inputCacheProvenance: provenance,
  });
  const paths = writeCiteFiles(record.outDir, files, built.manifest);
  const bundle: JudgeRunEvidenceBundle = files.auditFile === null
    ? { primaryFile: files.primaryFile, tieBreakFile: files.tieFile, manifest: built.manifest }
    : {
      primaryFile: files.primaryFile,
      auditPrimaryFile: files.auditFile,
      tieBreakFile: files.tieFile,
      manifest: built.manifest,
    };
  return {
    primaryFilePath: paths.primaryFilePath,
    auditPrimaryFilePath: paths.auditPrimaryFilePath,
    tieBreakFilePath: paths.tieBreakFilePath,
    manifestFilePath: paths.manifestFilePath,
    bundle,
    registered: built.registered,
    eligibleUnits: eligible,
    result,
  };
}
