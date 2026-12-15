// L14bf (SPEC §9.1, §9.2, §9.4.3, §9.5, §13.4): adaptation of extension units to the existing
// execution path. An adapter, never a runner: it emits no request, reads no clock, mutates nothing,
// and reuses the path's own governance — the issued budget/custody cache store with its sealed and
// discovery lookup, the registered `computeKMax` over the same headline `N_judge` population, and
// the closed partition vocabulary with the §9.5 third-authority rule. The EM-J2b capability brand
// stays with judge-run/judge-run-input (custody ownership invariant): a planner never re-checks it.
// Keys are the exact extension preimages (L13a), never v1 citation keys: no v1 citation or
// `JudgeRunUnit` is fabricated from extension evidence, so the v1 key domain stays untouched.
// Units are closed `{unitId, population, group, unit}` L14bc records; wiring L14bh, verify L14bg.
import { computeKMax, strictRecord, type TieBreakBudget } from "./judge-budget.js";
import { isOpenCacheStore, lookupOpenCacheEntry, type OpenCacheStore } from "./judge-custody-cache.js";
import { extJudgeKey } from "./judge-ext-key.js";
import type { ExtEvidenceGroup, ExtEvidencePopulation } from "./judge-ext-run-groups.js";
import type { Digest, ExtKeyUnit } from "./judge-ext-types.js";
import { JUDGE_PARTITIONS, OPEN_JUDGE_PARTITIONS, type JudgeClaimLevel, type JudgePartition } from "./judge-manifest.js";

// The per-seat extension keys of one occurrence; `tieBreaker` is `null` when no third is authorized.
export interface ExtSeatJudgeKeys { readonly primaryA: Digest; readonly primaryB: Digest; readonly tieBreaker: Digest | null; }
export interface ExtAdaptedUnit { readonly unitId: string; readonly population: ExtEvidencePopulation; readonly judgeKeys: ExtSeatJudgeKeys; }
export interface ExtRunAdapterPlan { readonly budgetScopeId: string; readonly sealed: boolean; readonly tieBreakEnabled: boolean;
  readonly nJudge: number; readonly K_max: number; readonly units: readonly ExtAdaptedUnit[]; readonly isCachedThird: (judgeKey: Digest) => boolean; }
export type ExtRunAdapterResult = { readonly ok: true; readonly plan: ExtRunAdapterPlan }
  | { readonly ok: false; readonly code: string; readonly reason: string };

const IN_KEYS: readonly string[] = ["partition", "claimLevel", "budgetScopeId", "tieBreakBudget", "tieBreakPartitions", "cacheStore", "units"];
const UNIT_KEYS: readonly string[] = ["unitId", "population", "group", "unit"];
const GROUP_KEYS: readonly string[] = ["budgetScopeId", "primaryJudges", "files", "occurrenceCount"];
const POPULATIONS: readonly ExtEvidencePopulation[] = Object.freeze(["residual", "audit", "diagnostic"]);
const SCHEMA = "INVALID_JUDGE_EXT_SCHEMA", UNIT = "INVALID_JUDGE_EXT_UNIT", ORDER = "INVALID_JUDGE_EXT_ORDER", TEST = "TEST_REQUIRES_EM_T2";
const refuse = (code: string, reason: string): ExtRunAdapterResult => ({ ok: false, code, reason: `eval-judge-ext-run-adapter: ${reason}` });
const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const inClosed = (value: unknown, set: readonly string[]): boolean => typeof value === "string" && set.includes(value);

// The path's own tie-break partition rule: non-empty, open, strictly ascending; `null` never throws.
function openPartitions(value: unknown): readonly JudgePartition[] | null {
  const ok = Array.isArray(value) && value.length > 0 && value.every((entry, i) =>
    inClosed(entry, OPEN_JUDGE_PARTITIONS) && (i === 0 || (value[i - 1] as string) < (entry as string)));
  return ok ? value as readonly JudgePartition[] : null;
}

// §9.5: a registered third identity may stay in the header, but only a listed open partition consults it.
function seatKeys(unit: ExtKeyUnit, group: ExtEvidenceGroup, third: boolean): ExtSeatJudgeKeys {
  const [primaryA, primaryB] = group.primaryJudges;
  const tie = third && group.tieBreaker !== undefined ? extJudgeKey(unit, group.tieBreaker) : null;
  return { primaryA: extJudgeKey(unit, primaryA), primaryB: extJudgeKey(unit, primaryB), tieBreaker: tie };
}

// Adapts one registered budget scope's extension occurrences onto the existing execution path.
export function adaptExtUnitsToRunPath(input: unknown): ExtRunAdapterResult {
  try {
    const record = strictRecord(input, IN_KEYS, [], "extension run adapter input");
    const partition = record.partition;
    if (!inClosed(partition, JUDGE_PARTITIONS)) { return refuse(SCHEMA, "partition must be a closed judge partition"); }
    if (partition === "test") { return refuse(TEST, "test partition requires EM-T2 and is refused until L33"); }
    if (record.claimLevel !== "selection" && record.claimLevel !== "confirmation") { return refuse(SCHEMA, "claimLevel must be selection or confirmation"); }
    if (!trimmed(record.budgetScopeId)) { return refuse(SCHEMA, "budgetScopeId must be a trimmed non-empty string"); }
    if (!isOpenCacheStore(record.cacheStore)) { return refuse(SCHEMA, "cacheStore must be an issued open cache store"); }
    const sealed = partition === "eval-sealed";
    const partitions = openPartitions(record.tieBreakPartitions);
    if (partitions === null) { return refuse(SCHEMA, "tieBreakPartitions must be a non-empty ascending open-partition list"); }
    const store = record.cacheStore as OpenCacheStore, target = partition as JudgePartition, claim = record.claimLevel as JudgeClaimLevel;
    const tieBreakEnabled = !sealed && partitions.includes(target);
    const isCachedThird = (judgeKey: Digest): boolean => tieBreakEnabled && lookupOpenCacheEntry(store, judgeKey, target, claim) !== null;
    const units: ExtAdaptedUnit[] = [], unitIds = new Set<string>();
    for (const raw of record.units as unknown[]) {
      const entry = strictRecord(raw, UNIT_KEYS, [], "extension adapter unit");
      if (!trimmed(entry.unitId)) { return refuse(SCHEMA, "unit unitId must be a trimmed non-empty string"); }
      if (unitIds.has(entry.unitId)) { return refuse(ORDER, `duplicate extension adapter unitId ${entry.unitId}`); }
      if (!inClosed(entry.population, POPULATIONS)) { return refuse(SCHEMA, "population must be residual, audit or diagnostic"); }
      const group = strictRecord(entry.group, GROUP_KEYS, ["tieBreaker"], "extension adapter group");
      if (!Array.isArray(group.primaryJudges) || group.primaryJudges.length !== 2) {
        return refuse(SCHEMA, "group must bind two primary identities");
      }
      if (group.budgetScopeId !== record.budgetScopeId) { return refuse(SCHEMA, "every group must belong to the adapted budget scope"); }
      let judgeKeys: ExtSeatJudgeKeys;
      try {
        judgeKeys = seatKeys(entry.unit as ExtKeyUnit, group as unknown as ExtEvidenceGroup, tieBreakEnabled);
      } catch {
        return refuse(UNIT, `unit ${entry.unitId} carries no exact closed extension unit`);
      }
      unitIds.add(entry.unitId);
      units.push(Object.freeze({ unitId: entry.unitId, population: entry.population as ExtEvidencePopulation, judgeKeys }));
    }
    const nJudge = units.filter((unit) => unit.population !== "diagnostic").length;
    const K_max = computeKMax(record.tieBreakBudget as TieBreakBudget, nJudge);
    const plan: ExtRunAdapterPlan = Object.freeze({ budgetScopeId: record.budgetScopeId, sealed, tieBreakEnabled, nJudge, K_max,
      units: Object.freeze(units), isCachedThird });
    return { ok: true, plan };
  } catch (error) {
    return refuse(SCHEMA, error instanceof Error ? error.message : String(error));
  }
}
