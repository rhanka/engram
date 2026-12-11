// EM-J2a (SPEC §5.1, §5.4): the 2-of-3 rule, the status each incomplete unit reports and the exact
// unresolved ledger. Internal to `judge-run.ts` and egress-free: it reads only dispatches the port
// already returned, so a split is failed closed here and never repaired by another call.
import { PRIMARY_UNRESOLVED_STATUSES, type UnresolvedLedgerEntry } from "./judge-manifest.js";
import type { JudgeSubCause } from "./judge-manifest-ledger.js";
import type { JudgeReasonCode } from "./judge-types.js";
import { byString, fail, type Dispatch } from "./judge-run-closed.js";

/** S3 primary statuses, read off the closed list so both seats agree on the reported cause (§5.1). */
export type PrimaryStatus = (typeof PRIMARY_UNRESOLVED_STATUSES)[number];
/** The third-judge outcomes finalised here, including the EM-J2b budget and disabled-partition causes. */
export type TieBreakStatus =
  | "sealed_custody_excluded"
  | "budget_cap_stopped"
  | "third_seat_disabled_partition"
  | "third_judge_unavailable"
  | "third_judge_failed"
  | "third_judge_abstained";
export type UnitResolution =
  | { readonly kind: "unanimous"; readonly acceptable: boolean }
  | { readonly kind: "tie_broken"; readonly acceptable: boolean }
  | { readonly kind: "primary_unresolved"; readonly status: PrimaryStatus; readonly subCause?: JudgeSubCause }
  | { readonly kind: "tie_unresolved"; readonly status: TieBreakStatus; readonly subCause?: JudgeSubCause };
export interface UnresolvedDraft {
  readonly unitId: string;
  readonly stage: "primary" | "tiebreak";
  readonly status: PrimaryStatus | TieBreakStatus;
  readonly subCause?: JudgeSubCause;
}
/** One judged unit: three seat verdicts plus each verdict's optional closed `reasonCode` (Minor 2). */
export interface JudgeUnitOutcome {
  readonly unitId: string;
  readonly isAudit: boolean;
  readonly primaryA: boolean | null;
  readonly primaryB: boolean | null;
  readonly tieBreaker: boolean | null;
  readonly primaryAReasonCode?: JudgeReasonCode;
  readonly primaryBReasonCode?: JudgeReasonCode;
  readonly tieBreakerReasonCode?: JudgeReasonCode;
  readonly resolution: UnitResolution;
}

/** One primary status per incomplete unit: `missing_record > unavailable > failed > abstained` (§5.1). */
function primaryStatus(a: Dispatch, b: Dispatch): { readonly status: PrimaryStatus; readonly subCause?: JudgeSubCause } {
  const ranked = [a, b].map(statusOf);
  const status = PRIMARY_UNRESOLVED_STATUSES.find((candidate) => ranked.includes(candidate)) ?? "primary_missing_record";
  const carrier = [a, b].find((dispatch) => dispatch.kind === "failed" && statusOf(dispatch) === status);
  return carrier?.kind === "failed" ? { status, subCause: carrier.subCause } : { status };
}

function statusOf(dispatch: Dispatch): PrimaryStatus | null {
  if (dispatch.kind === "missing") return "primary_missing_record";
  if (dispatch.kind === "unavailable") return "primary_unavailable";
  if (dispatch.kind === "failed") return "primary_failed";
  if (dispatch.kind === "abstained") return "primary_abstained";
  return null;
}

/** §5.1 2-of-3 rule; a split without a boolean third verdict fails closed, never repaired. */
export function resolutionOf(a: Dispatch, b: Dispatch, tie: Dispatch | null, sealed: boolean): UnitResolution {
  if (a.kind !== "verdict" || b.kind !== "verdict") {
    const status = primaryStatus(a, b);
    return status.subCause === undefined ? { kind: "primary_unresolved", status: status.status } : { kind: "primary_unresolved", ...status };
  }
  if (a.acceptable === b.acceptable) return { kind: "unanimous", acceptable: a.acceptable };
  if (sealed) return { kind: "tie_unresolved", status: "sealed_custody_excluded" };
  if (tie === null) fail("an arbitrable split has no third-seat outcome");
  if (tie.kind === "budget_cap_stopped") {
    return { kind: "tie_unresolved", status: "budget_cap_stopped" };
  }
  if (tie.kind === "disabled_partition") {
    return { kind: "tie_unresolved", status: "third_seat_disabled_partition" };
  }
  if (tie.kind === "verdict") return { kind: "tie_broken", acceptable: tie.acceptable };
  const status: TieBreakStatus = tie.kind === "abstained" ? "third_judge_abstained" :
    tie.kind === "failed" ? "third_judge_failed" : "third_judge_unavailable";
  return tie.kind === "failed" ? { kind: "tie_unresolved", status, subCause: tie.subCause } : { kind: "tie_unresolved", status };
}

/** §5.1: only an unresolved unit drafts an entry, and the draft carries the cause of its own stage. */
export function draftOf(outcome: JudgeUnitOutcome): UnresolvedDraft | null {
  const resolution = outcome.resolution;
  if (resolution.kind === "primary_unresolved") {
    return { unitId: outcome.unitId, stage: "primary", status: resolution.status, ...withCause(resolution.subCause) };
  }
  if (resolution.kind === "tie_unresolved") {
    return { unitId: outcome.unitId, stage: "tiebreak", status: resolution.status, ...withCause(resolution.subCause) };
  }
  return null;
}

const withCause = (value: JudgeSubCause | undefined): { readonly subCause?: JudgeSubCause } =>
  (value === undefined ? {} : { subCause: value });

function unresolvedEntryOf(draft: UnresolvedDraft): UnresolvedLedgerEntry {
  const base = { stage: draft.stage, status: draft.status };
  return draft.subCause === undefined ? base : { ...base, subCause: draft.subCause };
}

/** M3: `Object.fromEntries` makes every unit id an ordinary own property, `__proto__` included. */
export function unresolvedLedgerOf(drafts: readonly UnresolvedDraft[]): Readonly<Record<string, UnresolvedLedgerEntry>> {
  const sorted = [...drafts].sort((x, y) => byString(x.unitId, y.unitId));
  return Object.freeze(Object.fromEntries(sorted.map((draft): [string, UnresolvedLedgerEntry] => [draft.unitId, unresolvedEntryOf(draft)])));
}
