// L14bf (SPEC §9.4, §9.5, §13.4): execution telemetry, unauthorized third refusal, and sealed custody tests.
import { expect, it } from "vitest";
import { CONFIRM, REROLE, RETYPE, UNAUTH, clsEntry, clsTie, okOutcome, runExec } from "./eval-judge-ext-run-adapter-fixture.js";

it("r1_blocking_telemetry_unauthorized_third_and_sealed_custody", async () => {
  const k1 = clsTie("C1#T1");
  const k2 = clsTie("C2#T1");
  const telRun = await runExec({
    units: [clsEntry("uInc", "C0#T1"), clsEntry("uOk", "C0#T2"), clsEntry("uB1", "C1#T1"), clsEntry("uB2", "C1#T1"), clsEntry("uC1", "C2#T1")],
    primaryVotes: {
      uInc: { primaryA: CONFIRM },
      uOk: { primaryA: CONFIRM, primaryB: CONFIRM },
      uB1: { primaryA: CONFIRM, primaryB: RETYPE },
      uB2: { primaryA: CONFIRM, primaryB: REROLE },
      uC1: { primaryA: RETYPE, primaryB: REROLE },
    },
    live: { [k1]: CONFIRM },
  });
  const telOut = okOutcome(telRun.res);
  expect(telOut.policy.primaryCompletedUnits).toBe(4);
  expect(telOut.policy.booleanDisagreementUnits).toBe(2);
  expect(telOut.policy.categoryOnlyDisagreementUnits).toBe(1);
  expect(telOut.policy.disagreementUnits).toBe(3);
  expect(telOut.policy.booleanKeys).toEqual([k1]);
  expect(telOut.policy.categoryOnlyKeys).toEqual([k2]);
  expect(telOut.policy.categoryOnlyOnlyKeys).toEqual([k2]);
  expect(telOut.policy.unionKeys).toEqual([k1, k2].sort());
  const unauthCases = [
    await runExec({ partition: "eval-sealed", suppliedThird: { u1: RETYPE } }),
    await runExec({ tieBreakPartitions: ["eval-open"], suppliedThird: { u1: RETYPE } }),
    await runExec({ primaryVotes: { u1: { primaryA: CONFIRM, primaryB: CONFIRM } }, suppliedThird: { u1: CONFIRM } }),
    await runExec({ units: [clsEntry("u1", "C1#T1", "diagnostic")] }),
  ];
  for (const item of unauthCases) {
    expect(item.res).toMatchObject({ ok: false, code: UNAUTH });
    expect(item.cacheReads).toEqual([]);
    expect(item.dispatches).toEqual([]);
  }
  const sealedRun = await runExec({
    partition: "eval-sealed",
    units: [clsEntry("uB", "C1#T1"), clsEntry("uC", "C2#T1")],
    primaryVotes: { uB: { primaryA: CONFIRM, primaryB: RETYPE }, uC: { primaryA: RETYPE, primaryB: REROLE } },
    cache: { [k1]: RETYPE, [k2]: RETYPE },
    live: { [k1]: RETYPE },
  });
  const sealedOut = okOutcome(sealedRun.res);
  expect(sealedRun.cacheReads).toEqual([]);
  expect(sealedRun.dispatches).toEqual([]);
  expect(sealedOut.plan.sealed).toBe(true);
  expect(sealedOut.plan.tieBreakEnabled).toBe(false);
  expect(sealedOut.attemptedLiveTieBreakCalls).toBe(0);
  expect(sealedOut.plan.units.every((u) => u.judgeKeys.tieBreaker === null)).toBe(true);
  expect(sealedOut.unresolvedLedger.uB).toEqual({ stage: "tiebreak", status: "sealed_custody_excluded" });
  expect(sealedOut.unresolvedLedger.uC).toEqual({ stage: "tiebreak", status: "action_category_unresolved" });
});
