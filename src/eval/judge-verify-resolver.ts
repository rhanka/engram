// EM-J1b2 resolver (SPEC s5.2 steps 1-4): offline 2-of-2 / 2-of-3 resolution and
// the disabled-partition third-seat rejection. Pure and read-only; no port, no mutation.
import type { JudgeUnitResolution, JudgeVerifyEligibleUnit } from "./judge-verify.js";
import type { JudgeVerdictRecord } from "./judge-types.js";
export interface ResolvedEligibleUnits { readonly resolutions: readonly JudgeUnitResolution[];
  readonly primaryCompleted: number }
const fail = (code: string, msg: string): never => { throw Object.assign(new Error(`eval-judge-verify: ${code}: ${msg}`), { code }); };
const need = (cond: unknown, code: string, msg: string): void => { if (!cond) fail(code, msg); };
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
export function resolveEligibleUnits(eligible: readonly JudgeVerifyEligibleUnit[],
  primBySlot: ReadonlyMap<string, { readonly disposition: string }>,
  byKey: ReadonlyMap<string, JudgeVerdictRecord>, byTieKey: ReadonlyMap<string, JudgeVerdictRecord>,
  tieByKey: ReadonlyMap<string, { readonly disposition: string }>): ResolvedEligibleUnits {
  const resolutions: JudgeUnitResolution[] = [];
  let primaryCompleted = 0;
  for (const e of eligible) {
    const ra = byKey.get(e.keyPrimaryA), rb = byKey.get(e.keyPrimaryB);
    if (ra === undefined || rb === undefined) {
      const slots = [primBySlot.get(`${e.keyPrimaryA}|primaryA`)!, primBySlot.get(`${e.keyPrimaryB}|primaryB`)!];
      const winner = slots.filter((x) => x.disposition in PRIMARY_RANK)
        .sort((x, y) => PRIMARY_RANK[x.disposition]! - PRIMARY_RANK[y.disposition]!)[0]!;
      const status = `primary_${winner.disposition}`;
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: "unresolved", basis: "unresolved", status });
      continue;
    }
    primaryCompleted += 1;
    if (ra.acceptable === rb.acceptable) {
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: ra.acceptable ? "accepted" : "rejected", basis: "unanimous_2of2" });
    } else if (byTieKey.get(e.keyTieBreaker) !== undefined) {
      const tr = byTieKey.get(e.keyTieBreaker)!;
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: tr.acceptable ? "accepted" : "rejected", basis: "majority_2of3" });
    } else {
      const te = tieByKey.get(e.keyTieBreaker)!, status = TIE_STATUS[te.disposition] ?? "third_judge_unavailable";
      resolutions.push({ unitId: e.unitId, isAudit: e.isAudit, outcome: "unresolved", basis: "unresolved", status });
    }
  }
  return { resolutions, primaryCompleted };
}
