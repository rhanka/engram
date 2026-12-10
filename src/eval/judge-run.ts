// EM-J2a (SPEC §5.1, §5.4, §9.4, §10): S3 judge-run core over an encapsulated execution port.
// Not production-callable until EM-J2b (review A-M11): the only construction path takes a
// budget/custody capability that `issueBudgetCustodyCapability` mints and that is verified at
// runtime (module-private symbol + issuance registry + frozen object), and no `src/` module
// imports this file, so the incomplete runner has no production entry point. EM-J2b's
// `judge-custody.ts` supplies the real budget/custody digests. No cache, no budget, no
// tie-break cap and no manifest here: EM-J2b owns those plus the sole public `runJudge`.
// The lot is split by responsibility under this entry, with no behaviour change: `judge-run-closed.ts`
// owns the closed shapes and their runtime closure, `judge-run-unresolved.ts` the 2-of-3 rule and the
// unresolved ledger, `judge-run-ledger.ts` the canonical key ledgers. This module keeps the capability
// boundary, the egress and the core, and re-exports their types only, so the runtime surface of the
// module stays exactly the two functions below.
import { isDigest } from "../ontology-guardian/types.js";
import { directProviderCredentialEnv, isDirectLlmProvider } from "../llm-execution.js";
import { judgeKeyOf } from "./judge-key.js";
import type { UnresolvedLedgerEntry } from "./judge-manifest.js";
import type { PrimaryKeyLedgerEntry } from "./judge-manifest-ledger.js";
import { assertJudgeRunCoreInput, availabilityOf, byString, dispatchOfOutcome, fail } from "./judge-run-closed.js";
import type { Dispatch, ExecutionPort, JudgePromptPayload, JudgeRunCoreInput, JudgeRunUnit, SeatRequest } from "./judge-run-closed.js";
import { primaryEntry, primaryLedgerOf, tieBreakLedgerOf, tieEntry, type JudgeRunKeyLedger } from "./judge-run-ledger.js";
import { draftOf, resolutionOf, unresolvedLedgerOf, type JudgeUnitOutcome, type UnresolvedDraft } from "./judge-run-unresolved.js";
import type { JudgeIdentity, JudgeSeat, Sha256Hex } from "./judge-types.js";

export type { ExecutionPort, JudgePromptPayload, JudgeRunCoreInput, JudgeRunUnit, JudgeUnitOutcome, SeatRequest };
export type { JudgeRunKeyLedger };

const CAPABILITY_SEAL: unique symbol = Symbol("engram.eval.budget-custody-capability");
const CAPABILITY_VALUE = "engram.eval.budget-custody/v1";
const ISSUER_VALUE = "engram.eval.budget-custody-issuer/v1";
const issuedCapabilities = new WeakSet<object>();
/** EM-J2b (A-M11) capability: the seal is a module-private symbol, so only this module mints one. */
export type BudgetCustodyCapability = { readonly [CAPABILITY_SEAL]: typeof CAPABILITY_VALUE };
/** The L06 custody record exchanged for a capability: real budget and custody digests, nothing else. */
export interface BudgetCustodyIssuance {
  readonly issuer: typeof ISSUER_VALUE;
  readonly budgetDigest: Sha256Hex;
  readonly custodyDigest: Sha256Hex;
}

/** B2: the sole issuance path. EM-J2b owns the authority behind these digests. */
export function issueBudgetCustodyCapability(issuance: BudgetCustodyIssuance): BudgetCustodyCapability {
  if (typeof issuance !== "object" || issuance === null) fail("capability issuance must be an object");
  const record = issuance as unknown as Record<string, unknown>;
  if (!Object.keys(record).every((key) => key === "issuer" || key === "budgetDigest" || key === "custodyDigest")) fail("issuance must be closed");
  if (record.issuer !== ISSUER_VALUE) fail("issuance issuer must be the EM-J2b budget/custody issuer");
  if (!isDigest(record.budgetDigest) || !isDigest(record.custodyDigest)) fail("issuance digests must be 64-hex");
  const capability: BudgetCustodyCapability = Object.freeze({ [CAPABILITY_SEAL]: CAPABILITY_VALUE });
  issuedCapabilities.add(capability);
  return capability;
}

/** B2: runtime boundary — a seal copy, a prototype delegation or a plain cast is not an issued capability. */
function isIssuedCapability(value: unknown): value is BudgetCustodyCapability {
  if (typeof value !== "object" || value === null) return false;
  if (!issuedCapabilities.has(value) || !Object.isFrozen(value)) return false;
  return (value as BudgetCustodyCapability)[CAPABILITY_SEAL] === CAPABILITY_VALUE;
}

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

const verdictOf = (dispatch: Dispatch): boolean | null => (dispatch.kind === "verdict" ? dispatch.acceptable : null);

/** SPEC §9.4: credentials come only from the environment, at call time. A mesh seat authenticates
 *  inside its runtime and declares no env key, so it needs none here. */
function credentialOf(seat: JudgeSeat): { readonly required: boolean; readonly value: string | null } {
  if (!isDirectLlmProvider(seat.provider)) return { required: false, value: null };
  const names = directProviderCredentialEnv(seat.provider);
  const candidates = names.map((name) => process.env[name]?.trim() ?? "");
  return { required: names.length > 0, value: candidates.find((candidate) => candidate.length > 0) ?? null };
}

/** One payload builder for all three seats: the third tie-break judge is verdict-blind by construction. */
const payloadFor = (unit: JudgeRunUnit, judge: JudgeIdentity): JudgePromptPayload => Object.freeze({
  judgeType: "J-CITE" as const,
  judge,
  value: unit.citation.value,
  fieldPath: unit.citation.fieldPath,
  quote: unit.citation.quote,
  sourceSha256: unit.citation.sourceSha256,
});

function dispatch(port: ExecutionPort, seat: JudgeSeat, unit: JudgeRunUnit): Dispatch {
  const credential = credentialOf(seat);
  const request: SeatRequest = { seat, payload: payloadFor(unit, seat.identity), credential: credential.value };
  if (credential.required && credential.value === null) return { kind: "unavailable" };
  if (availabilityOf(port.availability(request)) !== "available") return { kind: "unavailable" };
  return dispatchOfOutcome(port.call(request));
}

/** The core. `capability` is the EM-J2b budget/custody brand (A-M11), verified at runtime. */
export function createJudgeRunCore(capability: BudgetCustodyCapability): (input: JudgeRunCoreInput) => JudgeRunCoreResult {
  if (!isIssuedCapability(capability)) fail("budget/custody capability is not an issued EM-J2b capability");
  return (input) => {
    assertJudgeRunCoreInput(input);
    const { partition, trio, port, units } = input;
    const sealed = partition === "eval-sealed";
    const live = (input.primaryDispatch ?? "live") === "live";
    const rows = units.map((unit) => {
      const keyA = judgeKeyOf(unit.citation, trio.primaryA.identity);
      const keyB = judgeKeyOf(unit.citation, trio.primaryB.identity);
      const a: Dispatch = live ? dispatch(port, trio.primaryA, unit) : { kind: "missing" };
      const b: Dispatch = live ? dispatch(port, trio.primaryB, unit) : { kind: "missing" };
      const split = a.kind === "verdict" && b.kind === "verdict" && a.acceptable !== b.acceptable;
      // §5.2: the third seat is keyed in the same v1 domain as the primary pair (tieBreakKeyOf delegates here).
      const keyT = split ? judgeKeyOf(unit.citation, trio.tieBreaker.identity) : null;
      return { unit, keyA, keyB, a, b, keyT };
    });
    const tieUnits = new Map<Sha256Hex, JudgeRunUnit>();
    for (const row of rows) if (row.keyT !== null && !sealed) tieUnits.set(row.keyT, row.unit);
    const tieCalls = new Map<Sha256Hex, Dispatch>();
    for (const key of [...tieUnits.keys()].sort(byString)) tieCalls.set(key, dispatch(port, trio.tieBreaker, tieUnits.get(key)!));
    const outcomes = rows.map((row): JudgeUnitOutcome => {
      const tie = row.keyT === null ? null : tieCalls.get(row.keyT) ?? null;
      return {
        unitId: row.unit.unitId,
        isAudit: row.unit.isAudit,
        primaryA: verdictOf(row.a),
        primaryB: verdictOf(row.b),
        tieBreaker: tie === null ? null : verdictOf(tie),
        resolution: resolutionOf(row.a, row.b, tie, sealed),
      };
    });
    const primaryLedger = primaryLedgerOf(rows.flatMap((row): PrimaryKeyLedgerEntry[] => [
      primaryEntry("primaryA", row.keyA, row.unit.isAudit, row.a),
      primaryEntry("primaryB", row.keyB, row.unit.isAudit, row.b),
    ]));
    const tieLedger = tieBreakLedgerOf([...tieCalls].map(([judgeKey, call]) => tieEntry(judgeKey, call)));
    const drafts = outcomes.map(draftOf).filter((draft): draft is UnresolvedDraft => draft !== null);
    const completed = outcomes.filter((outcome) => outcome.primaryA !== null && outcome.primaryB !== null);
    const disagreements = completed.filter((outcome) => outcome.primaryA !== outcome.primaryB);
    const residual = outcomes.filter((outcome) => !outcome.isAudit).length;
    return {
      judgeableUnitCount: outcomes.length,
      residualJudgeUnitCount: residual,
      auditJudgeUnitCount: outcomes.length - residual,
      primaryCompletedUnits: completed.length,
      disagreementUnits: disagreements.length,
      primaryDisagreementRate: completed.length === 0 ? null : disagreements.length / completed.length,
      uniqueTieBreakKeys: tieLedger.length,
      attemptedLiveTieBreakCalls: tieLedger.filter((entry) => entry.disposition !== "unavailable").length,
      units: outcomes,
      keyLedger: { primary: primaryLedger, tieBreak: tieLedger },
      unresolvedLedger: unresolvedLedgerOf(drafts),
    };
  };
}
