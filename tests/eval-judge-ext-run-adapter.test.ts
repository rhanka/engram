// L14bf (SPEC §9.1, §9.4, §9.5, §13.4): extension units adapted onto the existing execution path.
import { expect, it } from "vitest";
import { createOpenCacheStore } from "../src/eval/judge-custody.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { O, S, T, codeOf, entry, group, planOf, tieKey, unit } from "./eval-judge-ext-run-adapter-fixture.js";

it("v1_1_units_share_budget_and_custody_path", () => {
  const dense = planOf({ units: [entry("u1"), entry("u2", "audit"), entry("u3", "diagnostic")] });
  const sealed = planOf({ partition: "eval-sealed" });
  expect([dense.nJudge, dense.K_max, dense.tieBreakEnabled, sealed.sealed, sealed.tieBreakEnabled]).toEqual([2, 1, true, true, false]);
  expect([planOf().isCachedThird(tieKey), planOf({ cacheStore: createOpenCacheStore([]) }).isCachedThird(tieKey)]).toEqual([true, false]);
  expect([planOf({ tieBreakPartitions: ["eval-open"] }).isCachedThird(tieKey), sealed.isCachedThird(tieKey)]).toEqual([false, false]);
  expect([sealed.units[0]?.judgeKeys.tieBreaker, dense.units.map((u) => u.population)]).toEqual([null, ["residual", "audit", "diagnostic"]]);
  const refused = [
    { cacheStore: { entries: [] } },
    { partition: "test" },
    { units: [entry("u1"), entry("u1")] },
    { claimLevel: "discovery" },
    { budgetScopeId: "scope-b" },
  ];
  expect(refused.map((extra) => codeOf(extra))).toEqual([S, T, O, S, S]);
  const keys = planOf().units[0]?.judgeKeys;
  expect(keys).toEqual({
    primaryA: extJudgeKey(unit, group.primaryJudges[0]),
    primaryB: extJudgeKey(unit, group.primaryJudges[1]),
    tieBreaker: tieKey,
  });
  expect(codeOf({ units: [{ ...entry("u1"), extra: 1 }] })).toBe(S);
});

it("r1_minor_judge_keys_frozen", () => {
  const openKeys = planOf().units[0]?.judgeKeys;
  const sealedKeys = planOf({ partition: "eval-sealed" }).units[0]?.judgeKeys;
  expect(Object.isFrozen(openKeys)).toBe(true);
  expect(Object.isFrozen(sealedKeys)).toBe(true);
  expect(() => {
    (openKeys as { primaryA: string }).primaryA = "0".repeat(64);
  }).toThrow(TypeError);
});
