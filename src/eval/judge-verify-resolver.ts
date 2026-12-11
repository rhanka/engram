// EM-J1b2 resolver (SPEC s5.2 steps 1-4): offline 2-of-2 / 2-of-3 resolution and
// the disabled-partition third-seat rejection. Pure and read-only; no port, no mutation.
import type { JudgeUnitResolution, JudgeVerifyEligibleUnit } from "./judge-verify-types.js";
import type { JudgeVerdictRecord } from "./judge-types.js";
export interface ReconstructedUnresolvedEntry { stage: "primary" | "tiebreak"; status: string; subCause?: string }
export interface ResolvedEligibleUnits { readonly resolutions: readonly JudgeUnitResolution[];
  readonly primaryCompleted: number; readonly unresolvedLedger: Readonly<Record<string, ReconstructedUnresolvedEntry>> }
function fail(code: string, msg: string): never {
  throw Object.assign(new Error(`eval-judge-verify: ${code}: ${msg}`), { code });
}
function need(cond: unknown, code: string, msg: string): void {
  if (!cond) {
    fail(code, msg);
  }
}
const PRIMARY_RANK: Record<string, number> = { missing_record: 0, unavailable: 1, failed: 2, abstained: 3 };
const TIE_STATUS: Record<string, string> = { unavailable: "third_judge_unavailable", budget_cap_stopped: "budget_cap_stopped",
  live_failed: "third_judge_failed", live_abstained: "third_judge_abstained", third_seat_disabled_partition: "third_seat_disabled_partition" };
export function assertNoTieBreakRecordsOnDisabledPartition(enabled: boolean, tieRecords: readonly JudgeVerdictRecord[]): void {
  if (!enabled) need(tieRecords.length === 0, "third_seat_disabled_partition", "third-seat record on disabled partition");
}
export function assertThirdSeatDisposition(enabled: boolean, disposition: string): void {
  if (!enabled) need(disposition === "third_seat_disabled_partition", "third_seat_disabled_partition", "third-seat on disabled partition");
  else if (disposition === "third_seat_disabled_partition") fail("third_seat_disabled_partition", "disabled disposition on enabled partition");
}
interface SlotLike { readonly disposition: string; readonly subCause?: string }
export function resolveEligibleUnits(eligible: readonly JudgeVerifyEligibleUnit[],
  primBySlot: ReadonlyMap<string, SlotLike>,
  byKey: ReadonlyMap<string, JudgeVerdictRecord>, byTieKey: ReadonlyMap<string, JudgeVerdictRecord>,
  tieByKey: ReadonlyMap<string, SlotLike>): ResolvedEligibleUnits {
  const resolutions: JudgeUnitResolution[] = [];
  const unresolvedLedger: Record<string, ReconstructedUnresolvedEntry> = {};
  let primaryCompleted = 0;
  for (const e of eligible) {
    const ra = byKey.get(e.keyPrimaryA);
    const rb = byKey.get(e.keyPrimaryB);
    if (ra === undefined || rb === undefined) {
      const slots = [primBySlot.get(`${e.keyPrimaryA}|primaryA`)!, primBySlot.get(`${e.keyPrimaryB}|primaryB`)!];
      const winner = slots.filter((x) => x.disposition in PRIMARY_RANK)
        .sort((x, y) => PRIMARY_RANK[x.disposition]! - PRIMARY_RANK[y.disposition]!)[0]!;
      const status = `primary_${winner.disposition}`;
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: "unresolved", basis: "unresolved", status });
      const entry: ReconstructedUnresolvedEntry = { stage: "primary", status };
      if (winner.subCause !== undefined) entry.subCause = winner.subCause;
      unresolvedLedger[e.unitId] = entry;
      continue;
    }
    primaryCompleted += 1;
    if (ra.acceptable === rb.acceptable) {
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: ra.acceptable ? "accepted" : "rejected", basis: "unanimous_2of2" });
    } else if (byTieKey.get(e.keyTieBreaker) !== undefined) {
      const tr = byTieKey.get(e.keyTieBreaker)!;
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: tr.acceptable ? "accepted" : "rejected", basis: "majority_2of3" });
    } else {
      const te = tieByKey.get(e.keyTieBreaker)!;
      const status = TIE_STATUS[te.disposition] ?? "third_judge_unavailable";
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: "unresolved", basis: "unresolved", status });
      const entry: ReconstructedUnresolvedEntry = { stage: "tiebreak", status };
      if (te.subCause !== undefined) entry.subCause = te.subCause;
      unresolvedLedger[e.unitId] = entry;
    }
  }
  return { resolutions, primaryCompleted, unresolvedLedger };
}
export interface PrimarySlotEntry { readonly judgeKey: string; readonly seat: string; readonly isAudit: boolean }
export function assertPrimaryLedgerBoundToEligible(eligible: readonly JudgeVerifyEligibleUnit[],
  primLedger: readonly PrimarySlotEntry[]): void {
  const expected = new Map<string, boolean>();
  for (const unit of eligible) {
    expected.set(`${unit.keyPrimaryA}|primaryA`, unit.isAudit);
    expected.set(`${unit.keyPrimaryB}|primaryB`, unit.isAudit);
  }
  need(expected.size === eligible.length * 2, "coverage_mismatch", "eligible primary keys are not unique");
  need(primLedger.length === expected.size, "coverage_mismatch", "primary ledger coverage vs eligible units");
  for (const entry of primLedger) {
    need(expected.get(`${entry.judgeKey}|${entry.seat}`) === entry.isAudit,
      "coverage_mismatch", "primary ledger entry differs from eligible unit");
  }
}
export interface PopulationCounts { readonly judgeableUnitCount: number; readonly residualJudgeUnitCount: number;
  readonly auditJudgeUnitCount: number; readonly primaryCompletedUnits: number; readonly disagreementUnits: number }
export function assertPopulationCounters(counts: PopulationCounts, eligible: readonly JudgeVerifyEligibleUnit[],
  primaryCompleted: number, disagreementUnits: number): void {
  need(counts.judgeableUnitCount === eligible.length, "population_counter_mismatch",
    "judgeableUnitCount differs from eligible units");
  need(counts.residualJudgeUnitCount === eligible.filter((e) => !e.isAudit).length, "population_counter_mismatch",
    "residualJudgeUnitCount differs from eligible units");
  need(counts.auditJudgeUnitCount === eligible.filter((e) => e.isAudit).length, "population_counter_mismatch",
    "auditJudgeUnitCount differs from eligible units");
  need(counts.primaryCompletedUnits === primaryCompleted, "population_counter_mismatch",
    "primaryCompletedUnits differs from resolutions");
  need(counts.disagreementUnits === disagreementUnits, "population_counter_mismatch",
    "disagreementUnits differs from split units");
}
export interface TieBreakReplay { readonly cachedTieBreakHits: number; readonly attemptedLiveTieBreakCalls: number;
  readonly uncalledDisagreements: number; readonly tieBreakCapStopped: boolean }
export function replayTieBreakBudget(tieLedger: readonly SlotLike[], enabled: boolean, K_max: number): TieBreakReplay {
  let attempted = 0;
  let capStopped = false;
  let hits = 0;
  let uncalled = 0;
  for (const entry of tieLedger) {
    if (["unavailable", "budget_cap_stopped", "third_seat_disabled_partition"].includes(entry.disposition)) {
      uncalled += 1;
    }
    if (entry.disposition === "cache_hit") hits += 1;
    else if (!enabled || entry.disposition === "third_seat_disabled_partition") assertThirdSeatDisposition(enabled, entry.disposition);
    else if (attempted === K_max) {
      need(entry.disposition === "budget_cap_stopped", "budget_replay_mismatch", "expected cap stopped");
      capStopped = true;
    } else {
      need(entry.disposition !== "budget_cap_stopped", "budget_replay_mismatch", "budget_cap_stopped before cap");
      if (["live_resolved", "live_abstained", "live_failed"].includes(entry.disposition)) attempted += 1;
    }
  }
  return { cachedTieBreakHits: hits, attemptedLiveTieBreakCalls: attempted, uncalledDisagreements: uncalled,
    tieBreakCapStopped: capStopped };
}
