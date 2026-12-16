// L14bf (SPEC §9.1, §9.4, §9.5, §13.4): plan adaptation of extension units onto the existing
// execution path (custody, budget scope, open-partition tie-break enablement, frozen seat keys).
import { computeKMax, strictRecord, type TieBreakBudget } from "./judge-budget.js";
import { isOpenCacheStore, lookupOpenCacheEntry, type OpenCacheStore } from "./judge-custody-cache.js";
import { extJudgeKey } from "./judge-ext-key.js";
import type { ExtEvidenceGroup, ExtEvidencePopulation } from "./judge-ext-run-groups.js";
import type { Digest, ExtKeyUnit } from "./judge-ext-types.js";
import { JUDGE_PARTITIONS, OPEN_JUDGE_PARTITIONS, type JudgeClaimLevel, type JudgePartition } from "./judge-manifest.js";

export interface ExtSeatJudgeKeys {
  readonly primaryA: Digest;
  readonly primaryB: Digest;
  readonly tieBreaker: Digest | null;
}

export interface ExtAdaptedUnit {
  readonly unitId: string;
  readonly population: ExtEvidencePopulation;
  readonly judgeKeys: ExtSeatJudgeKeys;
}

export interface ExtRunAdapterPlan {
  readonly budgetScopeId: string;
  readonly sealed: boolean;
  readonly tieBreakEnabled: boolean;
  readonly nJudge: number;
  readonly K_max: number;
  readonly units: readonly ExtAdaptedUnit[];
  readonly isCachedThird: (judgeKey: Digest) => boolean;
}

export type ExtRunAdapterResult =
  | { readonly ok: true; readonly plan: ExtRunAdapterPlan }
  | { readonly ok: false; readonly code: string; readonly reason: string };

export const ADAPTER_IN_KEYS = [
  "partition", "claimLevel", "budgetScopeId", "tieBreakBudget", "tieBreakPartitions", "cacheStore", "units",
] as const;

export const ADAPTER_CODES = Object.freeze({
  schema: "INVALID_JUDGE_EXT_SCHEMA", unit: "INVALID_JUDGE_EXT_UNIT", order: "INVALID_JUDGE_EXT_ORDER",
  verdict: "INVALID_JUDGE_EXT_VERDICT", key: "INVALID_JUDGE_EXT_KEY", unauth: "JUDGE_EXT_UNAUTHORIZED_TIEBREAK",
  test: "TEST_REQUIRES_EM_T2",
});

const POPULATIONS: readonly ExtEvidencePopulation[] = Object.freeze(["residual", "audit", "diagnostic"]);

export const refuseAdapter = (code: string, reason: string) =>
  ({ ok: false as const, code, reason: `eval-judge-ext-run-adapter: ${reason}` });

const trimmed = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();

const inClosed = (value: unknown, set: readonly string[]): boolean =>
  typeof value === "string" && set.includes(value);

function openPartitions(value: unknown): readonly JudgePartition[] | null {
  const ok = Array.isArray(value) && value.length > 0 && value.every((e, i) =>
    inClosed(e, OPEN_JUDGE_PARTITIONS) && (i === 0 || (value[i - 1] as string) < (e as string)));
  return ok ? value as readonly JudgePartition[] : null;
}

function seatKeys(unit: ExtKeyUnit, group: ExtEvidenceGroup, third: boolean): ExtSeatJudgeKeys {
  const [primaryA, primaryB] = group.primaryJudges;
  const tie = third && group.tieBreaker !== undefined ? extJudgeKey(unit, group.tieBreaker) : null;
  return Object.freeze({
    primaryA: extJudgeKey(unit, primaryA),
    primaryB: extJudgeKey(unit, primaryB),
    tieBreaker: tie,
  });
}

export function adaptExtUnitsToRunPath(input: unknown): ExtRunAdapterResult {
  try {
    const rec = strictRecord(input, ADAPTER_IN_KEYS, [], "extension run adapter input");
    if (!inClosed(rec.partition, JUDGE_PARTITIONS)) {
      return refuseAdapter(ADAPTER_CODES.schema, "partition must be a closed judge partition");
    }
    if (rec.partition === "test") {
      return refuseAdapter(ADAPTER_CODES.test, "test partition requires EM-T2 and is refused until L33");
    }
    if (rec.claimLevel !== "selection" && rec.claimLevel !== "confirmation") {
      return refuseAdapter(ADAPTER_CODES.schema, "claimLevel must be selection or confirmation");
    }
    if (!trimmed(rec.budgetScopeId)) {
      return refuseAdapter(ADAPTER_CODES.schema, "budgetScopeId must be a trimmed non-empty string");
    }
    if (!isOpenCacheStore(rec.cacheStore)) {
      return refuseAdapter(ADAPTER_CODES.schema, "cacheStore must be an issued open cache store");
    }
    const sealed = rec.partition === "eval-sealed";
    const parts = openPartitions(rec.tieBreakPartitions);
    if (parts === null) {
      return refuseAdapter(ADAPTER_CODES.schema, "tieBreakPartitions must be a non-empty ascending open-partition list");
    }
    const store = rec.cacheStore as OpenCacheStore;
    const target = rec.partition as JudgePartition;
    const claim = rec.claimLevel as JudgeClaimLevel;
    const tieBreakEnabled = !sealed && parts.includes(target);
    const isCachedThird = (k: Digest): boolean =>
      tieBreakEnabled && lookupOpenCacheEntry(store, k, target, claim) !== null;
    if (!Array.isArray(rec.units)) {
      return refuseAdapter(ADAPTER_CODES.schema, "units must be an array");
    }
    const units: ExtAdaptedUnit[] = [];
    const seen = new Set<string>();
    for (const raw of rec.units) {
      const e = strictRecord(raw, ["unitId", "population", "group", "unit"], [], "extension adapter unit");
      if (!trimmed(e.unitId)) {
        return refuseAdapter(ADAPTER_CODES.schema, "unitId must be trimmed non-empty");
      }
      if (seen.has(e.unitId)) {
        return refuseAdapter(ADAPTER_CODES.order, `duplicate unitId ${e.unitId}`);
      }
      if (!inClosed(e.population, POPULATIONS)) {
        return refuseAdapter(ADAPTER_CODES.schema, "population must be residual, audit or diagnostic");
      }
      const g = strictRecord(e.group, ["budgetScopeId", "primaryJudges", "files", "occurrenceCount"], ["tieBreaker"], "extension adapter group");
      if (!Array.isArray(g.primaryJudges) || g.primaryJudges.length !== 2 || g.budgetScopeId !== rec.budgetScopeId) {
        return refuseAdapter(ADAPTER_CODES.schema, "invalid group binding");
      }
      let judgeKeys: ExtSeatJudgeKeys;
      try {
        judgeKeys = seatKeys(e.unit as ExtKeyUnit, g as unknown as ExtEvidenceGroup, tieBreakEnabled);
      } catch {
        return refuseAdapter(ADAPTER_CODES.unit, `unit ${e.unitId} carries no closed extension unit`);
      }
      seen.add(e.unitId);
      units.push(Object.freeze({ unitId: e.unitId, population: e.population as ExtEvidencePopulation, judgeKeys }));
    }
    const nJudge = units.filter((u) => u.population !== "diagnostic").length;
    const K_max = computeKMax(rec.tieBreakBudget as TieBreakBudget, nJudge);
    const plan: ExtRunAdapterPlan = Object.freeze({
      budgetScopeId: rec.budgetScopeId, sealed, tieBreakEnabled, nJudge, K_max, units: Object.freeze(units), isCachedThird,
    });
    return { ok: true, plan };
  } catch (error) {
    return refuseAdapter(ADAPTER_CODES.schema, error instanceof Error ? error.message : String(error));
  }
}
