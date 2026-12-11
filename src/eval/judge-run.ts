// EM-J2b (SPEC s5.1, s5.4, s9.3, s10): the sole public production entry `runJudge`, backed by
// the shared engine in `judge-run-engine.ts`. Every call needs an issued budget/custody
// capability (A-M11) and a closed budget/custody configuration (judge-run-input.ts): `test` is
// refused (TEST_REQUIRES_EM_T2) until L33 and `eval-sealed` is refused until EM-J3c.
// `createJudgeRunCore` remains as the capability-gated EM-J2a core over the same engine.
import { isIssuedBudgetCustodyCapability, type BudgetCustodyCapability } from "./judge-custody.js";
import {
  fail,
  type ExecutionPort,
  type JudgePromptPayload,
  type JudgeRunCoreInput,
  type JudgeRunUnit,
  type SeatCallOutcome,
  type SeatRequest,
} from "./judge-run-closed.js";
import { executeJudgeRun, type JudgeRunEngineResult } from "./judge-run-engine.js";
import {
  validateJudgeRunInput,
  type JudgeRunCoreResult,
  type JudgeRunInput,
  type JudgeRunResult,
} from "./judge-run-input.js";
import type { JudgeRunKeyLedger } from "./judge-run-ledger.js";
import type { JudgeUnitOutcome } from "./judge-run-unresolved.js";

export type {
  ExecutionPort,
  JudgePromptPayload,
  JudgeRunCoreInput,
  JudgeRunCoreResult,
  JudgeRunInput,
  JudgeRunResult,
  JudgeRunUnit,
  JudgeUnitOutcome,
  SeatCallOutcome,
  SeatRequest,
};
export type { JudgeRunKeyLedger };

function failCoded(code: string, message: string): never {
  const error = new Error(`eval-judge-run: ${code}: ${message}`) as Error & { code: string };
  error.code = code;
  throw error;
}

/** Partition refusal peek: test/sealed are refused before any other validation or source activity. */
function refusedPartitionOf(input: unknown): string | null {
  if (typeof input !== "object" || input === null) {
    return null;
  }
  const partition = (input as { readonly partition?: unknown }).partition;
  if (partition === "test" || partition === "eval-sealed") {
    return partition;
  }
  return null;
}

function coreResultOf(result: JudgeRunEngineResult): JudgeRunCoreResult {
  return {
    judgeableUnitCount: result.judgeableUnitCount,
    residualJudgeUnitCount: result.residualJudgeUnitCount,
    auditJudgeUnitCount: result.auditJudgeUnitCount,
    primaryCompletedUnits: result.primaryCompletedUnits,
    disagreementUnits: result.disagreementUnits,
    primaryDisagreementRate: result.primaryDisagreementRate,
    uniqueTieBreakKeys: result.uniqueTieBreakKeys,
    attemptedLiveTieBreakCalls: result.attemptedLiveTieBreakCalls,
    units: result.units,
    keyLedger: result.keyLedger,
    unresolvedLedger: result.unresolvedLedger,
  };
}

function requireCapability(capability: BudgetCustodyCapability): void {
  if (!isIssuedBudgetCustodyCapability(capability)) {
    fail("budget/custody capability is not an issued EM-J2b capability");
  }
}

/** The EM-J2a core over the shared engine: no budget cap, no cache, sealed splits excluded. */
export function createJudgeRunCore(capability: BudgetCustodyCapability): (input: JudgeRunCoreInput) => JudgeRunCoreResult {
  requireCapability(capability);
  return (input) =>
    coreResultOf(
      executeJudgeRun(input, {
        tieBreakEnabled: true,
        kMax: Number.POSITIVE_INFINITY,
        primaryCacheLookup: null,
        tieCacheLookup: null,
      }),
    );
}

/** The sole public production entry: budget + custody enforced before the first dispatch. */
export function runJudge(capability: BudgetCustodyCapability, input: JudgeRunInput): JudgeRunResult {
  requireCapability(capability);
  const refused = refusedPartitionOf(input);
  if (refused === "test") {
    failCoded("TEST_REQUIRES_EM_T2", "test partition requires EM-T2 and is refused until L33");
  }
  if (refused === "eval-sealed") {
    failCoded("EVAL_SEALED_REFUSED", "eval-sealed partition is refused until EM-J3c");
  }
  const validated = validateJudgeRunInput(input);
  const engines = executeJudgeRun(validated.coreInput, {
    tieBreakEnabled: validated.tieBreakEnabled,
    kMax: validated.kMax,
    primaryCacheLookup: validated.lookup,
    tieCacheLookup: validated.tieBreakEnabled ? validated.lookup : null,
  });
  return {
    ...coreResultOf(engines),
    K_max: engines.K_max,
    cachedTieBreakHits: engines.cachedTieBreakHits,
    uncalledDisagreements: engines.uncalledDisagreements,
    tieBreakCapStopped: engines.tieBreakCapStopped,
    tieBreakPartitions: validated.tieBreakPartitions,
    sourceManifestDigests: engines.sourceManifestDigests,
  };
}
