// L14bf (SPEC §9.1, §9.2, §9.4, §9.5, §13.4): execution composition over L14aa/L14ab/L14ba/L14bb/L13ag
// without editing judge-run*.ts (L14bh).
import { strictRecord } from "./judge-budget.js";
import { resolveExtUnit, type ActionVote, type ResolvedExtUnit,
  type ResolveExtUnitResult } from "./judge-action.js";
import { ABSTAIN_ACTION } from "./judge-ext-reasons.js";
import { ADAPTER_CODES, ADAPTER_IN_KEYS, adaptExtUnitsToRunPath, refuseAdapter,
  type ExtAdaptedUnit, type ExtRunAdapterPlan } from "./judge-ext-run-adapter-plan.js";
import { coded, operationalOf, parsePrimaryRows, parseSuppliedThird, parseVote, pickThird,
  type ParsedPrimaryRow } from "./judge-ext-run-adapter-votes.js";
import { projectExtUnresolvedLedger, strictUnresolvedUnitIds, type ExtPrimaryRecords,
  type ExtUnitUnresolvedFacts, type ExtUnresolvedEntry } from "./judge-ext-run-ledger.js";
import { planExtTieBreakPolicy, type ExtBudgetScope, type ExtDisagreementKind,
  type ExtPolicyOccurrence, type ExtTieBreakPolicyPlan } from "./judge-ext-tiebreak-policy.js";
import type { Digest, ExtKeyUnit } from "./judge-ext-types.js";

export interface ExtUnitExecResolution {
  readonly unitId: string;
  readonly disagreement: ExtDisagreementKind;
  readonly strict: ResolvedExtUnit;
  readonly majority: ResolvedExtUnit;
  readonly thirdSource: "none" | "cache" | "live" | "supplied";
}

export interface ExtRunExecOutcome {
  readonly plan: ExtRunAdapterPlan;
  readonly policy: ExtTieBreakPolicyPlan;
  readonly attemptedLiveTieBreakCalls: number;
  readonly units: readonly ExtUnitExecResolution[];
  readonly unresolvedLedger: Readonly<Record<string, ExtUnresolvedEntry>>;
  readonly strictUnresolvedUnitIds: readonly string[];
}

export type ExtRunExecResult =
  | { readonly ok: true; readonly outcome: ExtRunExecOutcome }
  | { readonly ok: false; readonly code: string; readonly reason: string };

const EXEC_KEYS = [...ADAPTER_IN_KEYS, "budgetScope", "primaryVotes", "lookupCategoryCache", "dispatchThird"] as const;

// L14ab/L14bb expose closed results; the outcome carries their unwrapped values and any refusal
// keeps the reviewed code, raised as a value-carrying error through the single boundary below.
type Valued<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string };
const valueOf = <T,>(result: Valued<T>, what: string): T => result.ok ? result.value : coded(result.code, what);
const unitOf = (result: ResolveExtUnitResult): ResolvedExtUnit => result.ok ? result.unit : coded(result.code, "unit resolution refused");

export async function executeExtRunAdapter(input: unknown): Promise<ExtRunExecResult> {
  try {
    const rec = strictRecord(input, EXEC_KEYS, ["suppliedThird"], "extension run execution input");
    const adapted = adaptExtUnitsToRunPath({
      partition: rec.partition, claimLevel: rec.claimLevel, budgetScopeId: rec.budgetScopeId,
      tieBreakBudget: rec.tieBreakBudget, tieBreakPartitions: rec.tieBreakPartitions, cacheStore: rec.cacheStore, units: rec.units,
    });
    if (!adapted.ok) {
      return adapted;
    }
    if (rec.budgetScope !== "headline" && rec.budgetScope !== "diagnostic") {
      return refuseAdapter(ADAPTER_CODES.schema, "budgetScope must be headline or diagnostic");
    }
    if (typeof rec.lookupCategoryCache !== "function" || typeof rec.dispatchThird !== "function") {
      return refuseAdapter(ADAPTER_CODES.schema, "cache/dispatch callbacks required");
    }
    const plan = adapted.plan;
    const rawUnits = rec.units as readonly { readonly unit: ExtKeyUnit }[];
    const rows = parsePrimaryRows(plan, rawUnits, rec.primaryVotes);
    const byId = new Map(rows.map((r) => [r.adapted.unitId, r]));
    const supplied = parseSuppliedThird(plan, rec, byId);
    const byTieKey = new Map<Digest, ParsedPrimaryRow>();
    const occurrences: ExtPolicyOccurrence[] = [];
    for (const r of rows) {
      const scope: ExtBudgetScope = r.adapted.population === "diagnostic" ? "diagnostic" : "headline";
      if (r.disagreement === "boolean" || r.disagreement === "category_only") {
        const tk = plan.tieBreakEnabled ? r.adapted.judgeKeys.tieBreaker : r.adapted.judgeKeys.primaryA;
        if (tk === null) {
          return refuseAdapter(ADAPTER_CODES.key, `unit ${r.adapted.unitId} has no tieBreaker key`);
        }
        if (!byTieKey.has(tk)) {
          byTieKey.set(tk, r);
        }
        occurrences.push({ scope, disagreement: r.disagreement, tieKey: tk });
      } else {
        occurrences.push({ scope, disagreement: r.disagreement });
      }
    }
    const cacheMap = new Map<Digest, ActionVote | null>();
    const lookupCache = rec.lookupCategoryCache as (key: Digest) => ActionVote | null;
    const isCached = (key: Digest): boolean => {
      if (!plan.tieBreakEnabled) {
        return false;
      }
      if (!cacheMap.has(key)) {
        const raw = lookupCache(key);
        cacheMap.set(key, raw === null ? null : parseVote(raw, byTieKey.get(key)!.kind));
      }
      return cacheMap.get(key) !== null;
    };
    const planned = planExtTieBreakPolicy({
      partition: rec.partition, claimLevel: rec.claimLevel, tieBreakPartitions: rec.tieBreakPartitions,
      tieBreakBudget: rec.tieBreakBudget, budgetScope: rec.budgetScope,
      nJudge: rec.budgetScope === "headline" ? plan.nJudge : plan.units.length, occurrences, isCached,
    });
    if (!planned.ok) {
      return refuseAdapter(planned.code, planned.reason);
    }
    const dispatchThird = rec.dispatchThird as (key: Digest, unit: ExtAdaptedUnit) => ActionVote | null | Promise<ActionVote | null>;
    const liveMap = new Map<Digest, ActionVote | null>();
    let attemptedLiveTieBreakCalls = 0;
    for (const key of planned.plan.liveDispatchKeys) {
      attemptedLiveTieBreakCalls += 1;
      const raw = await dispatchThird(key, byTieKey.get(key)!.adapted);
      liveMap.set(key, raw === null ? null : parseVote(raw, byTieKey.get(key)!.kind));
    }
    const ledgerFacts: ExtUnitUnresolvedFacts[] = [];
    const primaryRecords: ExtPrimaryRecords[] = [];
    const units = rows.map((r) => {
      const tk = r.adapted.judgeKeys.tieBreaker;
      const [third, thirdSource] = pickThird(plan.tieBreakEnabled, r.disagreement, tk, r.adapted.unitId, cacheMap, liveMap, supplied);
      const strict = unitOf(resolveExtUnit("unanimous_2of2", r.primaryA, r.primaryB));
      const majority = unitOf(resolveExtUnit("majority_2of3", r.primaryA, r.primaryB, third));
      const op = operationalOf(r.operational, r.disagreement, third, plan, tk, planned.plan, liveMap);
      const abst = r.primaryA?.actionCategory === ABSTAIN_ACTION || r.primaryB?.actionCategory === ABSTAIN_ACTION || third?.actionCategory === ABSTAIN_ACTION;
      ledgerFacts.push({
        unitId: r.adapted.unitId, population: r.disagreement === "boolean" ? "boolean" : "category-only",
        ...(op === undefined ? {} : { operational: op }), consultedAbstention: abst, categoryUnresolved: majority.actionCategory === ABSTAIN_ACTION,
      });
      primaryRecords.push({
        unitId: r.adapted.unitId,
        ...(r.primaryA === undefined ? {} : { primaryA: { actionCategory: r.primaryA.actionCategory } }),
        ...(r.primaryB === undefined ? {} : { primaryB: { actionCategory: r.primaryB.actionCategory } }),
      });
      return Object.freeze({ unitId: r.adapted.unitId, disagreement: r.disagreement, strict, majority, thirdSource });
    });
    const outcome: ExtRunExecOutcome = Object.freeze({
      plan, policy: planned.plan, attemptedLiveTieBreakCalls, units: Object.freeze(units),
      unresolvedLedger: valueOf(projectExtUnresolvedLedger(ledgerFacts), "unresolved ledger projection refused"),
      strictUnresolvedUnitIds: valueOf(strictUnresolvedUnitIds(primaryRecords), "strict unresolved units refused"),
    });
    return { ok: true, outcome };
  } catch (error) {
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : ADAPTER_CODES.schema;
    return refuseAdapter(code, error instanceof Error ? error.message : String(error));
  }
}
