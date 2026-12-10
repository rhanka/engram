// EM-J2a (SPEC §5.1, §5.4, §9.4, §10): S3 judge-run core over an encapsulated execution port.
// Not production-callable until EM-J2b (review A-M11): the sole value export takes a branded
// budget/custody capability, and no `src/` module imports this file, so the incomplete runner has
// no production entry point. No cache, no budget, no tie-break cap and no manifest here: EM-J2b
// owns those plus the sole public `runJudge`.
import { directProviderCredentialEnv, isDirectLlmProvider } from "../llm-execution.js";
import { judgeKeyOf } from "./judge-key.js";
import { JUDGE_PARTITIONS, PRIMARY_UNRESOLVED_STATUSES, type JudgePartition, type UnresolvedLedgerEntry } from "./judge-manifest.js";
import type { JudgeSubCause, PrimaryDisposition, PrimaryKeyLedgerEntry, TieBreakDisposition, TieBreakKeyLedgerEntry } from "./judge-manifest-ledger.js";
import type { JudgeTrio } from "./judge-trio.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeReasonCode, JudgeSeat, Sha256Hex } from "./judge-types.js";

/** One unit of `N_judge`: a verified `J-CITE` citation flagged residual or diagnostic audit. */
export interface JudgeRunUnit { readonly unitId: string; readonly citation: JudgeCiteUnit; readonly isAudit: boolean; }
/** Fixed `J-CITE` v1 inputs (§5.1): the four inputs plus the judge's own rubric identity, nothing else. */
export interface JudgePromptPayload { readonly judgeType: "J-CITE"; readonly judge: JudgeIdentity; readonly value: string;
  readonly fieldPath: string; readonly quote: string; readonly sourceSha256: Sha256Hex; }
export interface SeatRequest { readonly seat: JudgeSeat; readonly payload: JudgePromptPayload; readonly credential: string | null; }
export type SeatCallOutcome = { readonly kind: "verdict"; readonly acceptable: boolean; readonly reasonCode?: JudgeReasonCode } |
  { readonly kind: "abstained" } | { readonly kind: "failed"; readonly subCause: JudgeSubCause };
/** Encapsulated egress (§10): the only eval component that talks to a provider. */
export interface ExecutionPort {
  /** Pre-dispatch probe (§5.4): reporting `unavailable` means no request is emitted for that unit. */
  availability(request: SeatRequest): "available" | "unavailable"; call(request: SeatRequest): SeatCallOutcome;
}
export type PrimaryStatus = (typeof PRIMARY_UNRESOLVED_STATUSES)[number];
export type TieBreakStatus = "sealed_custody_excluded" | "third_judge_unavailable" | "third_judge_failed" | "third_judge_abstained";
export type UnitResolution = { readonly kind: "unanimous"; readonly acceptable: boolean } | { readonly kind: "tie_broken"; readonly acceptable: boolean } |
  { readonly kind: "primary_unresolved"; readonly status: PrimaryStatus; readonly subCause?: JudgeSubCause } |
  { readonly kind: "tie_unresolved"; readonly status: TieBreakStatus; readonly subCause?: JudgeSubCause };
export interface JudgeUnitOutcome { readonly unitId: string; readonly isAudit: boolean; readonly primaryA: boolean | null;
  readonly primaryB: boolean | null; readonly tieBreaker: boolean | null; readonly resolution: UnitResolution; }
/** `primaryDispatch: "prestage"` emits no primary call, so S3 finalisation records `primary_missing_record` (§5.1). */
export interface JudgeRunCoreInput { readonly partition: JudgePartition; readonly trio: JudgeTrio; readonly units: readonly JudgeRunUnit[];
  readonly port: ExecutionPort; readonly primaryDispatch?: "live" | "prestage"; }
export interface JudgeRunCoreResult {
  readonly judgeableUnitCount: number; readonly residualJudgeUnitCount: number; readonly auditJudgeUnitCount: number;
  readonly primaryCompletedUnits: number; readonly disagreementUnits: number; readonly primaryDisagreementRate: number | null;
  readonly uniqueTieBreakKeys: number; readonly attemptedLiveTieBreakCalls: number; readonly units: readonly JudgeUnitOutcome[];
  readonly keyLedger: { readonly primary: readonly PrimaryKeyLedgerEntry[]; readonly tieBreak: readonly TieBreakKeyLedgerEntry[] };
  readonly unresolvedLedger: Readonly<Record<string, UnresolvedLedgerEntry>>;
}

const CAPABILITY_SEAL: unique symbol = Symbol("engram.eval.budget-custody-capability");
/** EM-J2b (A-M11) capability: the unique-symbol brand is constructible only inside this module. */
export type BudgetCustodyCapability = { readonly [CAPABILITY_SEAL]: "engram.eval.budget-custody/v1" };

type Dispatch = { readonly kind: "verdict"; readonly acceptable: boolean } | { readonly kind: "abstained" } |
  { readonly kind: "failed"; readonly subCause: JudgeSubCause } | { readonly kind: "unavailable" } | { readonly kind: "missing" };
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const fail = (message: string): never => { throw new Error(`eval-judge-run: ${message}`); };
const byString = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
const verdictOf = (dispatch: Dispatch): boolean | null => (dispatch.kind === "verdict" ? dispatch.acceptable : null);
const subCauseOf = (dispatch: Dispatch): { readonly subCause?: JudgeSubCause } => (dispatch.kind === "failed" ? { subCause: dispatch.subCause } : {});

/** SPEC §9.4: credentials come only from the environment, at call time. A mesh seat authenticates
 *  inside its runtime and declares no env key, so it needs none here. */
function credentialOf(seat: JudgeSeat): { readonly required: boolean; readonly value: string | null } {
  if (!isDirectLlmProvider(seat.provider)) return { required: false, value: null };
  const names = directProviderCredentialEnv(seat.provider);
  return { required: names.length > 0, value: names.map((name) => process.env[name]?.trim() ?? "").find((candidate) => candidate.length > 0) ?? null };
}

/** One payload builder for all three seats: the third tie-break judge is verdict-blind by construction. */
const payloadFor = (unit: JudgeRunUnit, judge: JudgeIdentity): JudgePromptPayload => Object.freeze({ judgeType: "J-CITE" as const, judge,
  value: unit.citation.value, fieldPath: unit.citation.fieldPath, quote: unit.citation.quote, sourceSha256: unit.citation.sourceSha256 });

function dispatch(port: ExecutionPort, seat: JudgeSeat, unit: JudgeRunUnit): Dispatch {
  const credential = credentialOf(seat);
  const request: SeatRequest = { seat, payload: payloadFor(unit, seat.identity), credential: credential.value };
  if (credential.required && credential.value === null) return { kind: "unavailable" };
  if (port.availability(request) !== "available") return { kind: "unavailable" };
  const outcome = port.call(request);
  if (outcome.kind === "verdict") return { kind: "verdict", acceptable: outcome.acceptable };
  return outcome.kind === "abstained" ? { kind: "abstained" } : { kind: "failed", subCause: outcome.subCause };
}

const dispositions = (dispatch: Dispatch): { readonly primary: PrimaryDisposition; readonly tieBreak: TieBreakDisposition } =>
  dispatch.kind === "verdict" ? { primary: "live_resolved", tieBreak: "live_resolved" } :
    dispatch.kind === "abstained" ? { primary: "abstained", tieBreak: "live_abstained" } :
      dispatch.kind === "failed" ? { primary: "failed", tieBreak: "live_failed" } :
        dispatch.kind === "unavailable" ? { primary: "unavailable", tieBreak: "unavailable" } :
          { primary: "missing_record", tieBreak: "unavailable" };
const statusOf = (dispatch: Dispatch): PrimaryStatus | null =>
  dispatch.kind === "missing" ? "primary_missing_record" : dispatch.kind === "unavailable" ? "primary_unavailable" :
    dispatch.kind === "failed" ? "primary_failed" : dispatch.kind === "abstained" ? "primary_abstained" : null;

/** §5.1 precedence `primary_missing_record > primary_unavailable > primary_failed > primary_abstained`,
 *  read off the closed status-list order so the two seats never disagree on the reported cause. */
function primaryStatus(a: Dispatch, b: Dispatch): { readonly status: PrimaryStatus; readonly subCause?: JudgeSubCause } {
  const ranked = [a, b].map(statusOf);
  const status = PRIMARY_UNRESOLVED_STATUSES.find((candidate) => ranked.includes(candidate)) ?? "primary_missing_record";
  const carrier = [a, b].find((dispatch) => dispatch.kind === "failed" && statusOf(dispatch) === status);
  return carrier?.kind === "failed" ? { status, subCause: carrier.subCause } : { status };
}

function resolutionOf(a: Dispatch, b: Dispatch, tie: Dispatch | null, sealed: boolean): UnitResolution {
  if (a.kind !== "verdict" || b.kind !== "verdict") {
    const status = primaryStatus(a, b);
    return status.subCause === undefined ? { kind: "primary_unresolved", status: status.status } : { kind: "primary_unresolved", ...status };
  }
  if (a.acceptable === b.acceptable) return { kind: "unanimous", acceptable: a.acceptable };
  if (sealed) return { kind: "tie_unresolved", status: "sealed_custody_excluded" };
  if (tie === null) throw new Error("eval-judge-run: an arbitrable split has no third-seat outcome");
  if (tie.kind === "verdict") return { kind: "tie_broken", acceptable: tie.acceptable };
  const status: TieBreakStatus = tie.kind === "abstained" ? "third_judge_abstained" :
    tie.kind === "failed" ? "third_judge_failed" : "third_judge_unavailable";
  return tie.kind === "failed" ? { kind: "tie_unresolved", status, subCause: tie.subCause } : { kind: "tie_unresolved", status };
}

const unresolvedEntry = (stage: "primary" | "tiebreak", status: PrimaryStatus | TieBreakStatus,
  subCause?: JudgeSubCause): UnresolvedLedgerEntry => (subCause === undefined ? { stage, status } : { stage, status, subCause });

/** The core. `capability` is the EM-J2b budget/custody brand (A-M11); EM-J2a only requires it. */
export function createJudgeRunCore(capability: BudgetCustodyCapability): (input: JudgeRunCoreInput) => JudgeRunCoreResult {
  return (input) => {
    const { partition, trio, port, units } = input;
    if (!(JUDGE_PARTITIONS as readonly string[]).includes(partition)) fail("partition must be a closed judge partition");
    const ids = units.map((unit) => unit.unitId);
    if (new Set(ids).size !== ids.length || ids.some((id) => !trimmed(id))) fail("unitIds must be distinct and trimmed");
    const sealed = partition === "eval-sealed";
    const live = (input.primaryDispatch ?? "live") === "live";
    const rows = units.map((unit) => {
      const keyA = judgeKeyOf(unit.citation, trio.primaryA.identity), keyB = judgeKeyOf(unit.citation, trio.primaryB.identity);
      const a: Dispatch = live ? dispatch(port, trio.primaryA, unit) : { kind: "missing" };
      const b: Dispatch = live ? dispatch(port, trio.primaryB, unit) : { kind: "missing" };
      const split = a.kind === "verdict" && b.kind === "verdict" && a.acceptable !== b.acceptable;
      // §5.2: the third seat is keyed in the same v1 domain as the primary pair (tieBreakKeyOf delegates here).
      return { unit, keyA, keyB, a, b, keyT: split ? judgeKeyOf(unit.citation, trio.tieBreaker.identity) : null };
    });
    const tieUnits = new Map<Sha256Hex, JudgeRunUnit>();
    for (const row of rows) if (row.keyT !== null && !sealed) tieUnits.set(row.keyT, row.unit);
    const tieCalls = new Map<Sha256Hex, Dispatch>();
    for (const key of [...tieUnits.keys()].sort(byString)) tieCalls.set(key, dispatch(port, trio.tieBreaker, tieUnits.get(key)!));
    const outcomes = rows.map((row): JudgeUnitOutcome => {
      const tie = row.keyT === null ? null : tieCalls.get(row.keyT) ?? null;
      return { unitId: row.unit.unitId, isAudit: row.unit.isAudit, primaryA: verdictOf(row.a), primaryB: verdictOf(row.b),
        tieBreaker: tie === null ? null : verdictOf(tie), resolution: resolutionOf(row.a, row.b, tie, sealed) };
    });
    const primaryLedger = rows.flatMap((row): PrimaryKeyLedgerEntry[] => [
      { seat: "primaryA", judgeKey: row.keyA, isAudit: row.unit.isAudit, disposition: dispositions(row.a).primary, ...subCauseOf(row.a) },
      { seat: "primaryB", judgeKey: row.keyB, isAudit: row.unit.isAudit, disposition: dispositions(row.b).primary, ...subCauseOf(row.b) },
    ]).sort((x, y) => byString(x.judgeKey, y.judgeKey) || byString(x.seat, y.seat));
    const tieLedger = [...tieCalls.keys()].sort(byString).map((judgeKey): TieBreakKeyLedgerEntry => {
      const call = tieCalls.get(judgeKey)!;
      return { judgeKey, disposition: dispositions(call).tieBreak, ...subCauseOf(call) };
    });
    const unresolvedLedger: Record<string, UnresolvedLedgerEntry> = {};
    for (const outcome of [...outcomes].sort((x, y) => byString(x.unitId, y.unitId))) {
      const resolution = outcome.resolution;
      if (resolution.kind === "primary_unresolved") unresolvedLedger[outcome.unitId] = unresolvedEntry("primary", resolution.status, resolution.subCause);
      if (resolution.kind === "tie_unresolved") unresolvedLedger[outcome.unitId] = unresolvedEntry("tiebreak", resolution.status, resolution.subCause);
    }
    const completed = outcomes.filter((outcome) => outcome.primaryA !== null && outcome.primaryB !== null);
    const disagreements = completed.filter((outcome) => outcome.primaryA !== outcome.primaryB);
    const residual = outcomes.filter((outcome) => !outcome.isAudit).length;
    return {
      judgeableUnitCount: outcomes.length, residualJudgeUnitCount: residual, auditJudgeUnitCount: outcomes.length - residual,
      primaryCompletedUnits: completed.length, disagreementUnits: disagreements.length,
      primaryDisagreementRate: completed.length === 0 ? null : disagreements.length / completed.length,
      uniqueTieBreakKeys: tieLedger.length, attemptedLiveTieBreakCalls: tieLedger.filter((entry) => entry.disposition !== "unavailable").length,
      units: outcomes, keyLedger: { primary: primaryLedger, tieBreak: tieLedger }, unresolvedLedger,
    };
  };
}
