// L14bf (SPEC §9.1, §9.4, §9.5, §13.4): extension units adapted onto the existing execution path.
import { expect, it } from "vitest";
import { adaptExtUnitsToRunPath } from "../src/eval/judge-ext-run-adapter.js";
import { createOpenCacheStore } from "../src/eval/judge-custody.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
const D = "a".repeat(64), S = "INVALID_JUDGE_EXT_SCHEMA", T = "TEST_REQUIRES_EM_T2", O = "INVALID_JUDGE_EXT_ORDER";
const id = (model: string) => ({ model, modelVersion: "1", promptDigest: D, rubricVersion: "r1" });
const group = { budgetScopeId: "scope-a", primaryJudges: [id("A"), id("B")] as const, tieBreaker: id("C"), files: [], occurrenceCount: 0 };
const unit = { sourceSha256: D, cardDigest: D, kind: "absence" as const, token: "t", scope: "verified-region" as const, regionDigest: D };
const tieKey = extJudgeKey(unit, group.tieBreaker);
const hit = createOpenCacheStore([{ judgeKey: tieKey, acceptable: true, runRef: "r", sourceManifestDigest: D, partition: "dev", claimLevel: "selection" }]);
const entry = (unitId: string, population = "residual") => ({ unitId, population, group, unit });
const raw = (extra: Record<string, unknown> = {}) => adaptExtUnitsToRunPath({ partition: "dev", claimLevel: "selection",
  budgetScopeId: "scope-a", tieBreakBudget: { maxTieBreakRate: 0.5 }, tieBreakPartitions: ["dev"], cacheStore: hit, units: [entry("u1")], ...extra });
const planOf = (extra: Record<string, unknown> = {}) => { const r = raw(extra); if (!r.ok) { throw new Error(r.reason); } return r.plan; };
const codeOf = (extra: Record<string, unknown>) => { const r = raw(extra); return r.ok ? "ok" : r.code; };
it("v1_1_units_share_budget_and_custody_path", () => {
  const dense = planOf({ units: [entry("u1"), entry("u2", "audit"), entry("u3", "diagnostic")] });
  const sealed = planOf({ partition: "eval-sealed" });
  expect([dense.nJudge, dense.K_max, dense.tieBreakEnabled, sealed.sealed, sealed.tieBreakEnabled]).toEqual([2, 1, true, true, false]);
  expect([planOf().isCachedThird(tieKey), planOf({ cacheStore: createOpenCacheStore([]) }).isCachedThird(tieKey)]).toEqual([true, false]);
  expect([planOf({ tieBreakPartitions: ["eval-open"] }).isCachedThird(tieKey), sealed.isCachedThird(tieKey)]).toEqual([false, false]);
  expect([sealed.units[0]?.judgeKeys.tieBreaker, dense.units.map((u) => u.population)]).toEqual([null, ["residual", "audit", "diagnostic"]]);
  const refused = [{ cacheStore: { entries: [] } }, { partition: "test" }, { units: [entry("u1"), entry("u1")] },
    { claimLevel: "discovery" }, { budgetScopeId: "scope-b" }];
  expect(refused.map((extra) => codeOf(extra))).toEqual([S, T, O, S, S]);
  const keys = planOf().units[0]?.judgeKeys;
  expect(keys).toEqual({ primaryA: extJudgeKey(unit, group.primaryJudges[0]), primaryB: extJudgeKey(unit, group.primaryJudges[1]), tieBreaker: tieKey });
  expect(codeOf({ units: [{ ...entry("u1"), extra: 1 }] })).toBe(S);
});
