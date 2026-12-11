// EM-J2b (SPEC s5.1, s5.4, s9.3, s10): the sole public entry `runJudge`, backed by the shared
// engine in `judge-run-engine.ts`. Every call needs an issued budget/custody capability (A-M11) and
// a closed budget/custody configuration (judge-run-input.ts): `test` is refused
// (TEST_REQUIRES_EM_T2) until L33 and `eval-sealed` is refused until EM-J3c.
// B1: `runJudge` is the only runtime export, so the engine has no other reachable door.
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

/** B3: one accessor-free read of the raw `partition` data property, used only to refuse early. */
function partitionDataOf(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    return null;
  }
  const descriptor = Object.getOwnPropertyDescriptor(input, "partition");
  if (descriptor === undefined || !Object.hasOwn(descriptor, "value")) {
    return null;
  }
  return descriptor.value;
}

/** The two custody refusals, applied to a value that is read once and never re-derived. */
function refusePartition(partition: unknown): void {
  if (partition === "test") {
    failCoded("TEST_REQUIRES_EM_T2", "test partition requires EM-T2 and is refused until L33");
  }
  if (partition === "eval-sealed") {
    failCoded("EVAL_SEALED_REFUSED", "eval-sealed partition is refused until EM-J3c");
  }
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

/** The sole public entry: the refusals run before validation, then again on the canonical
 * partition the engine actually executes, and budget + custody are enforced before dispatch. */
export async function runJudge(capability: BudgetCustodyCapability, input: JudgeRunInput): Promise<JudgeRunResult> {
  requireCapability(capability);
  refusePartition(partitionDataOf(input));
  const validated = validateJudgeRunInput(input);
  const canonicalPartition = validated.coreInput.partition;
  refusePartition(canonicalPartition);
  const engines = await executeJudgeRun(validated.coreInput, {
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
