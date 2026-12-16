// L14bf (SPEC §9.1, §9.2, §9.4, §13.4): execution cache, dedup, budget invariance, and resolution tests.
import { expect, it } from "vitest";
import {
  ABSTAIN,
  CONFIRM,
  EXCLUDE,
  REROLE,
  RETYPE,
  clsEntry,
  clsTie,
  okOutcome,
  runExec,
} from "./eval-judge-ext-run-adapter-fixture.js";

it("r1_blocking_category_cache_hit_and_miss_no_dispatch_no_capstop", async () => {
  const k1 = clsTie("C1#T1");
  const hitRun = await runExec({ cache: { [k1]: RETYPE } });
  const hitOut = okOutcome(hitRun.res);
  expect(hitRun.dispatches).toEqual([]);
  expect(hitOut.attemptedLiveTieBreakCalls).toBe(0);
  expect(hitOut.policy.tieBreakCapStopped).toBe(false);
  expect(hitOut.policy.cachedKeys).toEqual([k1]);
  expect(hitOut.units[0]?.majority.actionCategory).toBe("ACTION_CLASS_RETYPE");
  expect(hitOut.units[0]?.strict.actionCategory).toBe("ACTION_ABSTAIN_UNRESOLVED");
  expect(hitOut.units[0]?.thirdSource).toBe("cache");
  expect(hitOut.unresolvedLedger).toEqual({});
  expect(hitOut.strictUnresolvedUnitIds).toEqual(["u1"]);
  const missRun = await runExec({ tieBreakBudget: { maxTieBreakRate: 0 } });
  const missOut = okOutcome(missRun.res);
  expect(missRun.dispatches).toEqual([]);
  expect(missOut.attemptedLiveTieBreakCalls).toBe(0);
  expect(missOut.policy.K_max).toBe(0);
  expect(missOut.policy.tieBreakCapStopped).toBe(false);
  expect(missOut.policy.missedCategoryOnlyKeys).toEqual([k1]);
  expect(missOut.units[0]?.majority.actionCategory).toBe("ACTION_ABSTAIN_UNRESOLVED");
  expect(missOut.unresolvedLedger.u1).toEqual({ stage: "tiebreak", status: "action_category_unresolved" });
});

it("r1_blocking_shared_key_dedup_and_budget_invariance", async () => {
  const k1 = clsTie("C1#T1");
  const shared = await runExec({
    units: [clsEntry("uBool", "C1#T1"), clsEntry("uCat", "C1#T1")],
    primaryVotes: { uBool: { primaryA: CONFIRM, primaryB: RETYPE }, uCat: { primaryA: RETYPE, primaryB: REROLE } },
    live: { [k1]: RETYPE },
  });
  const sharedOut = okOutcome(shared.res);
  expect(shared.dispatches).toEqual([k1]);
  expect(sharedOut.attemptedLiveTieBreakCalls).toBe(1);
  expect(sharedOut.units.map((u) => [u.unitId, u.majority.actionCategory, u.thirdSource]))
    .toEqual([["uBool", "ACTION_CLASS_RETYPE", "live"], ["uCat", "ACTION_CLASS_RETYPE", "live"]]);
  expect(sharedOut.policy.booleanKeys).toEqual([k1]);
  expect(sharedOut.policy.categoryOnlyKeys).toEqual([k1]);
  expect(sharedOut.policy.categoryOnlyOnlyKeys).toEqual([]);
  const budget = { maxTieBreakRate: 1, maxTieBreakCalls: 1 };
  const baseRun = await runExec({
    tieBreakBudget: budget,
    units: [clsEntry("u0", "C0#T1"), clsEntry("u1", "C1#T1")],
    primaryVotes: { u0: { primaryA: CONFIRM, primaryB: CONFIRM }, u1: { primaryA: CONFIRM, primaryB: RETYPE } },
    live: { [k1]: CONFIRM },
  });
  const baseOut = okOutcome(baseRun.res);
  const augRun = await runExec({
    tieBreakBudget: budget,
    units: [clsEntry("u0", "C0#T1"), clsEntry("u1", "C1#T1"), clsEntry("u2", "C2#T1"), clsEntry("u3", "C3#T1")],
    primaryVotes: {
      u0: { primaryA: CONFIRM, primaryB: CONFIRM },
      u1: { primaryA: CONFIRM, primaryB: RETYPE },
      u2: { primaryA: RETYPE, primaryB: REROLE },
      u3: { primaryA: REROLE, primaryB: EXCLUDE },
    },
    live: { [k1]: CONFIRM },
  });
  const augOut = okOutcome(augRun.res);
  expect(baseOut.policy.tieBreakCapStopped).toBe(false);
  expect(augOut.policy.tieBreakCapStopped).toBe(false);
  expect(augOut.policy.K_max).toBe(baseOut.policy.K_max);
  expect(augOut.attemptedLiveTieBreakCalls).toBe(baseOut.attemptedLiveTieBreakCalls);
  expect(augOut.policy.liveDispatchKeys).toEqual(baseOut.policy.liveDispatchKeys);
  expect(augOut.policy.missedCategoryOnlyKeys.length).toBe(2);
  const capRun = await runExec({
    tieBreakBudget: budget,
    units: [clsEntry("u1", "C1#T1"), clsEntry("u2", "C2#T1")],
    primaryVotes: { u1: { primaryA: CONFIRM, primaryB: RETYPE }, u2: { primaryA: CONFIRM, primaryB: REROLE } },
    live: { [k1]: CONFIRM, [clsTie("C2#T1")]: CONFIRM },
  });
  const capOut = okOutcome(capRun.res);
  expect(capOut.policy.tieBreakCapStopped).toBe(true);
  expect(capOut.attemptedLiveTieBreakCalls).toBe(1);
  expect(Object.values(capOut.unresolvedLedger)).toContainEqual({ stage: "tiebreak", status: "budget_cap_stopped" });
});

it("r1_major_adapter_executes_category_resolution_and_ledger", async () => {
  const k1 = clsTie("C1#T1");
  const k2 = clsTie("C2#T1");
  const k3 = clsTie("C3#T1");
  const run = await runExec({
    units: [clsEntry("uAbst", "C1#T1"), clsEntry("uSplit", "C2#T1"), clsEntry("uFailB", "C3#T1"), clsEntry("uFailC", "C3#T1")],
    primaryVotes: {
      uAbst: { primaryA: CONFIRM, primaryB: ABSTAIN },
      uSplit: { primaryA: RETYPE, primaryB: REROLE },
      uFailB: { primaryA: CONFIRM, primaryB: RETYPE },
      uFailC: { primaryA: RETYPE, primaryB: REROLE },
    },
    cache: { [k1]: CONFIRM, [k2]: EXCLUDE },
    live: { [k3]: null },
  });
  const out = okOutcome(run.res);
  const byId = Object.fromEntries(out.units.map((u) => [u.unitId, u]));
  expect(byId.uAbst?.majority).toEqual({ booleanAccepted: true, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" });
  expect(byId.uSplit?.majority).toEqual({ booleanAccepted: false, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" });
  expect(out.unresolvedLedger.uAbst).toEqual({ stage: "tiebreak", status: "action_abstained" });
  expect(out.unresolvedLedger.uSplit).toEqual({ stage: "tiebreak", status: "action_category_unresolved" });
  expect(out.unresolvedLedger.uFailB).toEqual({ stage: "tiebreak", status: "third_judge_failed" });
  expect(out.unresolvedLedger.uFailC).toEqual({ stage: "tiebreak", status: "action_category_unresolved" });
  expect(out.attemptedLiveTieBreakCalls).toBe(1);
});
