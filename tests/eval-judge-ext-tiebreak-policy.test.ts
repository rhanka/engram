// L14ba (SPEC §0.4, §9.4, §9.5, §13.4): extension tie-break permitted-key classification and budget policy.
import { expect, it } from "vitest";
import { planExtTieBreakPolicy, type ExtTieBreakPolicyPlan } from "../src/eval/judge-ext-tiebreak-policy.js";

const [k1, k2, k3, k4] = ["1", "2", "3", "4"].map((c) => c.repeat(64)) as [string, string, string, string];
const occ = (disagreement: "incomplete" | "none" | "boolean" | "category_only", tieKey?: string, scope: "headline" | "diagnostic" = "headline") =>
  (tieKey === undefined ? { scope, disagreement } : { scope, disagreement, tieKey });
const base = (o: object = {}) => ({ partition: "dev", claimLevel: "selection", budgetScope: "headline", tieBreakPartitions: ["dev", "eval-open"],
  tieBreakBudget: { maxTieBreakRate: 0.5, maxTieBreakCalls: 1 }, nJudge: 4, occurrences: [], isCached: () => false, ...o });
const planOf = (input: unknown): ExtTieBreakPolicyPlan => {
  const res = planExtTieBreakPolicy(input);
  expect(res.ok).toBe(true);
  return (res as { readonly ok: true; readonly plan: ExtTieBreakPolicyPlan }).plan;
};
it("category_only_cache_hit_and_miss", () => {
  const hit = planOf(base({ occurrences: [occ("category_only", k1)], isCached: (k: string) => k === k1 }));
  expect([hit.cachedKeys, hit.liveCandidateKeys, hit.missedCategoryOnlyKeys, hit.tieBreakCapStopped]).toEqual([[k1], [], [], false]);
  const m = planOf(base({ tieBreakBudget: { maxTieBreakRate: 0 }, occurrences: [occ("category_only", k2)] }));
  expect([m.K_max, m.categoryOnlyOnlyKeys, m.missedCategoryOnlyKeys, m.liveCandidateKeys, m.tieBreakCapStopped]).toEqual([0, [k2], [k2], [], false]);
});
it("shared_key_and_budget_invariance", () => {
  const sm = planOf(base({ occurrences: [occ("boolean", k2), occ("category_only", k2), occ("category_only", k1)] }));
  expect([sm.booleanKeys, sm.categoryOnlyKeys, sm.unionKeys, sm.categoryOnlyOnlyKeys, sm.liveDispatchKeys]).toEqual([[k2], [k1, k2], [k1, k2], [k1], [k2]]);
  const sh = planOf(base({ occurrences: [occ("boolean", k2), occ("category_only", k2)], isCached: () => true }));
  expect([sh.cachedKeys, sh.liveCandidateKeys, sh.tieBreakCapStopped]).toEqual([[k2], [], false]);
  const c = planOf(base({ occurrences: [occ("boolean", k1), occ("category_only", k2), occ("category_only", k3), occ("category_only", k4)] }));
  expect([planOf(base({ occurrences: [occ("boolean", k1)] })).tieBreakCapStopped, c.tieBreakCapStopped, c.liveDispatchKeys, c.missedCategoryOnlyKeys])
    .toEqual([false, false, [k1], [k2, k3, k4]]);
  const cap = planOf(base({ tieBreakBudget: { maxTieBreakRate: 0.5 }, nJudge: 3, occurrences: [occ("boolean", k2), occ("boolean", k1)] }));
  expect([cap.K_max, cap.liveCandidateKeys, cap.liveDispatchKeys, cap.tieBreakCapStopped]).toEqual([1, [k1, k2], [k1], true]);
});
it("telemetry_counters_and_dedup", () => {
  const p = planOf(base({ occurrences: [occ("incomplete"), occ("none", k4), occ("boolean", k3), occ("boolean", k3), occ("category_only", k1)] }));
  expect([p.primaryCompletedUnits, p.booleanDisagreementUnits, p.categoryOnlyDisagreementUnits, p.disagreementUnits]).toEqual([4, 2, 1, 3]);
  expect([p.booleanKeys, p.categoryOnlyKeys, p.unionKeys, p.categoryOnlyOnlyKeys]).toEqual([[k3], [k1], [k1, k3], [k1]]);
});
it("sealed_and_disabled_partition_custody", () => {
  let calls = 0;
  for (const partition of ["eval-sealed", "test"] as const) {
    const p = planOf(base({ partition, occurrences: [occ("boolean", k1), occ("category_only", k2)], isCached: () => ++calls > 0 }));
    expect([p.tieBreakEnabled, p.booleanDisagreementUnits, p.categoryOnlyDisagreementUnits, p.unionKeys, p.liveDispatchKeys]).toEqual([false, 1, 1, [], []]);
  }
  expect(calls).toBe(0);
});
it("discovery_scope_and_closed_refusal", () => {
  expect(planOf(base({ budgetScope: "diagnostic", occurrences: [occ("boolean", k1, "diagnostic")] })).booleanKeys).toEqual([k1]);
  expect(planExtTieBreakPolicy(base({ occurrences: [occ("boolean", k1, "diagnostic")] }))).toMatchObject({ code: "JUDGE_EXT_UNAUTHORIZED_TIEBREAK" });
  [null, { ...base(), extra: 1 }, base({ claimLevel: "discovery" }), base({ partition: "discovery" }), base({ tieBreakPartitions: [] }), base({ nJudge: -1 }),
    base({ tieBreakPartitions: ["eval-open", "dev"] }), base({ tieBreakPartitions: ["discovery"] }), base({ tieBreakPartitions: ["eval-sealed"] }),
    base({ occurrences: [occ("boolean", "x")] }), base({ occurrences: [occ("none", "x")] }), base({ isCached: () => 1, occurrences: [occ("boolean", k1)] }),
    Object.defineProperty(base(), "nJudge", { get: () => 1, enumerable: true })].forEach((v) => expect(planExtTieBreakPolicy(v).ok).toBe(false));
});
