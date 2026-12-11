// EM-J2b RED->GREEN: budget + custody over the sole public runJudge entry (SPEC s5.2, s5.4, s9.3).
// tieBreakPartitions governs dispatch AND cache reuse (PLAN s0.3 item 3); test is refused
// (TEST_REQUIRES_EM_T2) until L33 and eval-sealed is refused until EM-J3c.
import { describe, expect, it } from "vitest";
import { computeKMax, validateTieBreakBudget } from "../src/eval/judge-budget.js";
import {
  assertPrimaryMakersAllowlisted,
  createOpenCacheStore,
  issueBudgetCustodyCapability,
  type OpenCacheEntry,
} from "../src/eval/judge-custody.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { runJudge, type JudgeRunInput } from "../src/eval/judge-run.js";
import type { ExecutionPort, JudgeRunUnit, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const D3 = "c".repeat(64);
const capability = () =>
  issueBudgetCustodyCapability({ issuer: "engram.eval.budget-custody-issuer/v1", budgetDigest: D1, custodyDigest: D2 });
const id = (model: string, modelVersion: string): JudgeIdentity => ({ model, modelVersion, promptDigest: D1, promptId: "rubric-1" });
const A = id("model-a", "va");
const B = id("model-b", "vb");
const T = id("model-c", "vc");
const seat = (provider: string, seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider, seatId, identity });
const TRIO: JudgeTrio = { primaryA: seat("mesh", "seat-a", A), primaryB: seat("mesh", "seat-b", B), tieBreaker: seat("mesh", "seat-t", T) };
const MAPPED_TRIO: JudgeTrio = {
  primaryA: seat("mesh", "atlas-seat-1", A),
  primaryB: seat("mesh", "boreal-seat-1", B),
  tieBreaker: seat("mesh", "atlas-seat-2", T),
};
const unit = (n: number): JudgeRunUnit => ({
  unitId: `u-${n}`,
  isAudit: false,
  citation: { citationId: `cit-${n}`, quote: `${n} rue Exemple`, sourceSha256: D2, value: `${n} rue Exemple`, fieldPath: "office.street" },
});
const at = (seatId: string, n: number): string => `${seatId}|${n} rue Exemple`;
const keyTOf = (n: number): string => judgeKeyOf(unit(n).citation, T);
const ascUnits = (ns: readonly number[]): readonly number[] => [...ns].sort((x, y) => (keyTOf(x) < keyTOf(y) ? -1 : 1));

type Behaviour = SeatCallOutcome | "unavailable";
type Script = Readonly<Record<string, Behaviour>>;
interface FixturePort extends ExecutionPort {
  readonly calls: SeatRequest[];
  readonly probes: SeatRequest[];
}
function makePort(script: Script = {}, fallback: SeatCallOutcome = { kind: "verdict", acceptable: true }): FixturePort {
  const calls: SeatRequest[] = [];
  const probes: SeatRequest[] = [];
  const planned = (request: SeatRequest): Behaviour | undefined => script[`${request.seat.seatId}|${request.payload.value}`];
  return {
    calls,
    probes,
    availability: (request) => {
      probes.push(request);
      return planned(request) === "unavailable" ? "unavailable" : "available";
    },
    call: (request) => {
      calls.push(request);
      const behaviour = planned(request);
      return behaviour === undefined || behaviour === "unavailable" ? fallback : behaviour;
    },
  };
}
const thirdCalls = (port: FixturePort): SeatRequest[] => port.calls.filter((call) => call.seat.seatId === TRIO.tieBreaker.seatId);
const thirdProbes = (port: FixturePort): SeatRequest[] => port.probes.filter((probe) => probe.seat.seatId === TRIO.tieBreaker.seatId);
const thirdKeyOf = (request: SeatRequest): string => judgeKeyOf(unit(Number(request.payload.value.split(" ")[0])).citation, T);
const splitScript = (ns: readonly number[], extra: Script = {}): Script => {
  const script: Record<string, Behaviour> = { ...extra };
  for (const n of ns) {
    script[at("seat-b", n)] = { kind: "verdict", acceptable: false };
  }
  return script;
};
const entryFor = (identity: JudgeIdentity, n: number, over: Partial<OpenCacheEntry> = {}): OpenCacheEntry => ({
  judgeKey: judgeKeyOf(unit(n).citation, identity),
  acceptable: true,
  runRef: "run-1",
  sourceManifestDigest: D3,
  partition: "dev",
  claimLevel: "selection",
  ...over,
});
const baseInput = (port: ExecutionPort, over: Partial<JudgeRunInput> = {}): JudgeRunInput => ({
  partition: "dev",
  claimLevel: "selection",
  trio: TRIO,
  units: [unit(1)],
  port,
  tieBreakBudget: { maxTieBreakRate: 1 },
  tieBreakPartitions: ["dev"],
  sealedMakerAllowlist: [],
  cacheStore: createOpenCacheStore([]),
  ...over,
});
const runOf = (port: ExecutionPort, over: Partial<JudgeRunInput> = {}) => runJudge(capability(), baseInput(port, over));
const expectRefusedQuiet = (fn: () => unknown, port: FixturePort, pattern: RegExp): void => {
  expect(() => fn()).toThrow(pattern);
  expect(port.probes).toEqual([]);
  expect(port.calls).toEqual([]);
};

describe("eval judge budget + custody (EM-J2b, SPEC s5.2, s5.4, s9.3)", () => {
  it("cache_first_dedup_budget_precedence_and_failure_continuation", () => {
    expect(computeKMax({ maxTieBreakRate: 0.5 }, 3)).toBe(1);
    expect(computeKMax({ maxTieBreakRate: 1 }, 0)).toBe(0);
    expect(computeKMax({ maxTieBreakRate: 0 }, 9)).toBe(0);
    expect(computeKMax({ maxTieBreakRate: 1, maxTieBreakCalls: 0 }, 9)).toBe(0);
    expect(computeKMax({ maxTieBreakRate: 1, maxTieBreakCalls: 2 }, 9)).toBe(2);
    expect(computeKMax({ maxTieBreakRate: 0.25 }, 4)).toBe(1);
    for (const bad of [
      { maxTieBreakRate: 1.5 },
      { maxTieBreakRate: -0.1 },
      { maxTieBreakRate: Number.NaN },
      { maxTieBreakRate: 0.5, maxTieBreakCalls: -1 },
      { maxTieBreakRate: 0.5, maxTieBreakCalls: 1.5 },
    ]) {
      expect(() => computeKMax(bad, 4)).toThrow(/eval-judge-run/);
      expect(() => validateTieBreakBudget(bad)).toThrow(/eval-judge-run/);
    }
    expect(() => computeKMax({ maxTieBreakRate: 0.5 }, -1)).toThrow(/eval-judge-run/);
    expect(() => validateTieBreakBudget({ maxTieBreakRate: 0.5, extra: 1 })).toThrow(/eval-judge-run/);

    const ordered = ascUnits([1, 2, 3, 4]);
    const last = ordered[3]!;
    const store = createOpenCacheStore([entryFor(T, last, { acceptable: false })]);
    const port = makePort(splitScript([1, 2, 3, 4]));
    const result = runOf(port, {
      units: [1, 2, 3, 4].map(unit),
      tieBreakBudget: { maxTieBreakRate: 0.25 },
      cacheStore: store,
    });
    expect(result.K_max).toBe(1);
    expect(result.cachedTieBreakHits).toBe(1);
    expect(result.attemptedLiveTieBreakCalls).toBe(1);
    expect(result.tieBreakCapStopped).toBe(true);
    expect(thirdCalls(port)).toHaveLength(1);
    expect(thirdProbes(port)).toHaveLength(1);
    expect(thirdKeyOf(thirdCalls(port)[0]!)).toBe(keyTOf(ordered[0]!));
    const byKey = new Map(result.keyLedger.tieBreak.map((entry) => [entry.judgeKey, entry.disposition]));
    expect(byKey.get(keyTOf(ordered[0]!))).toBe("live_resolved");
    expect(byKey.get(keyTOf(ordered[1]!))).toBe("budget_cap_stopped");
    expect(byKey.get(keyTOf(ordered[2]!))).toBe("budget_cap_stopped");
    expect(byKey.get(keyTOf(last))).toBe("cache_hit");
    expect(result.keyLedger.tieBreak.find((entry) => entry.judgeKey === keyTOf(last))?.sourceManifestDigest).toBe(D3);
    const unitOf = (n: number) => result.units.find((outcome) => outcome.unitId === `u-${n}`)!;
    expect(unitOf(ordered[0]!).resolution).toEqual({ kind: "tie_broken", acceptable: true });
    expect(unitOf(last).resolution).toEqual({ kind: "tie_broken", acceptable: false });
    expect(unitOf(last).tieBreaker).toBe(false);
    expect(unitOf(ordered[1]!).resolution).toEqual({ kind: "tie_unresolved", status: "budget_cap_stopped" });
    expect(result.unresolvedLedger[`u-${ordered[1]!}`]).toEqual({ stage: "tiebreak", status: "budget_cap_stopped" });
    expect(result.uncalledDisagreements).toBe(2);
    expect(result.sourceManifestDigests).toEqual([D3]);

    const dupPort = makePort(splitScript([1]));
    const dup = runOf(dupPort, { units: [unit(1), { ...unit(1), unitId: "u-1b" }] });
    expect(thirdCalls(dupPort)).toHaveLength(1);
    expect(dup.uniqueTieBreakKeys).toBe(1);
    expect(dup.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "tie_broken", acceptable: true },
      { kind: "tie_broken", acceptable: true },
    ]);

    const failOrdered = ascUnits([1, 2, 3]);
    const failPort = makePort(splitScript([1, 2, 3], {
      [at("seat-t", failOrdered[0]!)]: { kind: "failed", subCause: "timeout" },
      [at("seat-t", failOrdered[1]!)]: { kind: "abstained" },
      [at("seat-t", failOrdered[2]!)]: { kind: "verdict", acceptable: true },
    }));
    const failed = runOf(failPort, {
      units: [1, 2, 3].map(unit),
      tieBreakBudget: { maxTieBreakRate: 1, maxTieBreakCalls: 2 },
    });
    expect(failed.attemptedLiveTieBreakCalls).toBe(2);
    expect(failed.tieBreakCapStopped).toBe(true);
    expect(thirdCalls(failPort)).toHaveLength(2);
    expect(thirdProbes(failPort).map(thirdKeyOf)).toEqual([keyTOf(failOrdered[0]!), keyTOf(failOrdered[1]!)]);
    expect(failed.units.find((outcome) => outcome.unitId === `u-${failOrdered[0]!}`)!.resolution)
      .toEqual({ kind: "tie_unresolved", status: "third_judge_failed", subCause: "timeout" });
    expect(failed.units.find((outcome) => outcome.unitId === `u-${failOrdered[1]!}`)!.resolution)
      .toEqual({ kind: "tie_unresolved", status: "third_judge_abstained" });
    expect(failed.units.find((outcome) => outcome.unitId === `u-${failOrdered[2]!}`)!.resolution)
      .toEqual({ kind: "tie_unresolved", status: "budget_cap_stopped" });

    const downOrdered = ascUnits([1, 2, 3]);
    const downPort = makePort(splitScript([1, 2, 3], { [at("seat-t", downOrdered[0]!)]: "unavailable" }));
    const down = runOf(downPort, {
      units: [1, 2, 3].map(unit),
      tieBreakBudget: { maxTieBreakRate: 1, maxTieBreakCalls: 1 },
    });
    expect(down.attemptedLiveTieBreakCalls).toBe(1);
    expect(down.tieBreakCapStopped).toBe(true);
    expect(thirdCalls(downPort)).toHaveLength(1);
    expect(thirdKeyOf(thirdCalls(downPort)[0]!)).toBe(keyTOf(downOrdered[1]!));
    const downByKey = new Map(down.keyLedger.tieBreak.map((entry) => [entry.judgeKey, entry.disposition]));
    expect(downByKey.get(keyTOf(downOrdered[0]!))).toBe("unavailable");
    expect(downByKey.get(keyTOf(downOrdered[1]!))).toBe("live_resolved");
    expect(downByKey.get(keyTOf(downOrdered[2]!))).toBe("budget_cap_stopped");
  });

  it("separate_open_cache_store_exact_active_evidence_and_custody", () => {
    const cachedA = entryFor(A, 1, { reasonCode: "verbatim-support" });
    const store = createOpenCacheStore([cachedA]);
    expect(Object.isFrozen(store)).toBe(true);
    expect(Object.isFrozen(store.entries)).toBe(true);
    expect(store.entries.every((entry) => Object.isFrozen(entry))).toBe(true);
    expect(store.entries[0]!.runRef).toBe("run-1");
    const port = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } });
    const result = runOf(port, { units: [unit(1)], cacheStore: store });
    expect(port.calls.some((call) => call.seat.seatId === "seat-a")).toBe(false);
    expect(result.units[0]!.primaryA).toBe(true);
    expect(result.units[0]!.primaryAReasonCode).toBe("verbatim-support");
    expect(result.units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
    const hit = result.keyLedger.primary.find((entry) => entry.judgeKey === cachedA.judgeKey)!;
    expect(hit.disposition).toBe("cache_hit");
    expect(hit.sourceManifestDigest).toBe(D3);
    expect(result.sourceManifestDigests).toEqual([D3]);
    expect(store.entries).toHaveLength(1);
    expect(store.entries[0]).toBe(store.entries[0]);

    const both = createOpenCacheStore([entryFor(A, 1), entryFor(A, 2), entryFor(B, 2)]);
    const only2 = runOf(makePort(), { units: [unit(2)], cacheStore: both });
    const wanted = new Set([judgeKeyOf(unit(2).citation, A), judgeKeyOf(unit(2).citation, B)]);
    expect(only2.keyLedger.primary.every((entry) => wanted.has(entry.judgeKey))).toBe(true);
    expect(only2.keyLedger.primary.filter((entry) => entry.disposition === "cache_hit")).toHaveLength(2);

    expect(() => createOpenCacheStore([entryFor(A, 1, { partition: "eval-sealed" })])).toThrow(/eval-judge-run/);
    expect(() => createOpenCacheStore([entryFor(A, 1), entryFor(A, 1, { acceptable: false })])).toThrow(/eval-judge-run/);
    expect(() => createOpenCacheStore([{ ...entryFor(A, 1), extra: 1 } as OpenCacheEntry])).toThrow(/eval-judge-run/);
    const symbolEntry = { ...entryFor(A, 1), [Symbol("extra")]: 1 };
    expect(() => createOpenCacheStore([symbolEntry as OpenCacheEntry])).toThrow(/eval-judge-run/);
    const nullProto = Object.assign(Object.create(null), entryFor(A, 1));
    expect(() => createOpenCacheStore([nullProto as OpenCacheEntry])).toThrow(/eval-judge-run/);
    const inherited = Object.assign(Object.create({ polluted: 1 }), entryFor(A, 1));
    expect(() => createOpenCacheStore([inherited as OpenCacheEntry])).toThrow(/eval-judge-run/);

    const { port: quietPort, input } = { port: makePort(), input: baseInput(makePort()) };
    const handmade = { ...input, port: quietPort, cacheStore: { entries: [cachedA] } };
    expectRefusedQuiet(() => runJudge(capability(), handmade as JudgeRunInput), quietPort, /eval-judge-run/);
  });

  it("third_judge_abstention_fails_closed", () => {
    const port = makePort(splitScript([1], { [at("seat-t", 1)]: { kind: "abstained" } }));
    const result = runOf(port, { units: [unit(1)] });
    expect(thirdCalls(port)).toHaveLength(1);
    expect(result.attemptedLiveTieBreakCalls).toBe(1);
    expect(result.units[0]!.tieBreaker).toBeNull();
    expect(result.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_abstained" });
    expect(result.unresolvedLedger["u-1"]).toEqual({ stage: "tiebreak", status: "third_judge_abstained" });
    expect(thirdCalls(port)).toHaveLength(1);
  });

  it("sealed_two_maker_egress_refusal_no_fallback", () => {
    const sealedPort = makePort();
    expectRefusedQuiet(
      () => runOf(sealedPort, { partition: "eval-sealed", trio: MAPPED_TRIO, sealedMakerAllowlist: ["atlas", "boreal"] }),
      sealedPort,
      /eval-sealed/,
    );
    expect(() => assertPrimaryMakersAllowlisted(MAPPED_TRIO, ["atlas", "boreal"])).toThrow(/eval-judge-run/);
    expect(() => assertPrimaryMakersAllowlisted(MAPPED_TRIO, [])).toThrow(/eval-judge-run/);
    expect(() => assertPrimaryMakersAllowlisted(MAPPED_TRIO, ["atlas"])).toThrow(/eval-judge-run/);
    expect(() => assertPrimaryMakersAllowlisted(MAPPED_TRIO, ["atlas", "other"])).toThrow(/eval-judge-run/);
    expect(() => assertPrimaryMakersAllowlisted(TRIO, ["atlas", "boreal"])).toThrow(/eval-judge-run/);

    const mismatchPort = makePort();
    expectRefusedQuiet(
      () => runOf(mismatchPort, { trio: TRIO, sealedMakerAllowlist: ["atlas", "boreal"] }),
      mismatchPort,
      /eval-judge-run/,
    );
    const unsortedPort = makePort();
    expectRefusedQuiet(
      () => runOf(unsortedPort, { trio: MAPPED_TRIO, sealedMakerAllowlist: ["boreal", "atlas"] }),
      unsortedPort,
      /eval-judge-run/,
    );

    const pinnedPort = makePort();
    const pinned = runOf(pinnedPort, { trio: MAPPED_TRIO, units: [unit(1), unit(2)] });
    expect(pinned.units.every((outcome) => outcome.resolution.kind === "unanimous")).toBe(true);
    for (const call of pinnedPort.calls) {
      const expected = call.payload.judge.model === "model-a" ? MAPPED_TRIO.primaryA
        : call.payload.judge.model === "model-b" ? MAPPED_TRIO.primaryB : MAPPED_TRIO.tieBreaker;
      expect(call.seat.provider).toBe(expected.provider);
      expect(call.seat.seatId).toBe(expected.seatId);
      expect(call.seat.identity.model).toBe(expected.identity.model);
    }
    for (const probe of pinnedPort.probes) {
      expect(probe.credential).toBeNull();
    }
  });

  it("disabled_partition_never_consumes_third_seat_verdict", () => {
    const store = createOpenCacheStore([entryFor(T, 1, { acceptable: false })]);
    const port = makePort(splitScript([1]));
    const disabled = runOf(port, {
      units: [unit(1)],
      tieBreakPartitions: ["eval-open"],
      cacheStore: store,
    });
    expect(thirdProbes(port)).toEqual([]);
    expect(thirdCalls(port)).toEqual([]);
    expect(disabled.units[0]!.tieBreaker).toBeNull();
    expect(disabled.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_seat_disabled_partition" });
    expect(disabled.keyLedger.tieBreak).toEqual([{ judgeKey: keyTOf(1), disposition: "third_seat_disabled_partition" }]);
    expect(disabled.unresolvedLedger["u-1"]).toEqual({ stage: "tiebreak", status: "third_seat_disabled_partition" });
    expect(disabled.attemptedLiveTieBreakCalls).toBe(0);
    expect(disabled.cachedTieBreakHits).toBe(0);
    expect(disabled.uncalledDisagreements).toBe(1);
    expect(disabled.tieBreakCapStopped).toBe(false);
    expect(disabled.tieBreakPartitions).toEqual(["eval-open"]);
    expect(disabled.sourceManifestDigests).toEqual([]);

    const enabledPort = makePort(splitScript([1]));
    const enabled = runOf(enabledPort, { units: [unit(1)], tieBreakPartitions: ["dev"], cacheStore: store });
    expect(enabled.units[0]!.resolution).toEqual({ kind: "tie_broken", acceptable: false });
    expect(enabled.keyLedger.tieBreak[0]!.disposition).toBe("cache_hit");
    expect(thirdCalls(enabledPort)).toEqual([]);
  });

  it("test_partition_refused_before_any_read_until_em_t2", () => {
    const port = makePort();
    expectRefusedQuiet(() => runOf(port, { partition: "test" }), port, /TEST_REQUIRES_EM_T2/);
    const barePort = makePort();
    expect(() => runJudge(capability(), { partition: "test", port: barePort } as unknown as JudgeRunInput)).toThrow(/TEST_REQUIRES_EM_T2/);
    expect(barePort.probes).toEqual([]);
    expect(barePort.calls).toEqual([]);
    const sealedPort = makePort();
    expectRefusedQuiet(() => runOf(sealedPort, { partition: "eval-sealed" }), sealedPort, /EM-J3c/);
  });

  it("discovery_cache_never_reused_in_dev_test_eval", () => {
    const discoveryEntry = entryFor(A, 1, { partition: "discovery", claimLevel: "discovery" });
    const store = createOpenCacheStore([discoveryEntry]);
    const devPort = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } }, { kind: "verdict", acceptable: true });
    const dev = runOf(devPort, {
      units: [unit(1)],
      partition: "dev",
      claimLevel: "selection",
      cacheStore: store,
    });
    expect(devPort.calls.some((call) => call.seat.seatId === "seat-a")).toBe(true);
    expect(dev.units[0]!.primaryA).toBe(false);
    const liveA = dev.keyLedger.primary.find((entry) => entry.judgeKey === discoveryEntry.judgeKey)!;
    expect(liveA.disposition).toBe("live_resolved");
    expect(Object.hasOwn(liveA, "sourceManifestDigest")).toBe(false);

    const openPort = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } });
    const open = runOf(openPort, {
      units: [unit(1)],
      partition: "eval-open",
      claimLevel: "confirmation",
      tieBreakPartitions: ["eval-open"],
      cacheStore: store,
    });
    expect(open.units[0]!.primaryA).toBe(false);
    expect(open.keyLedger.primary.find((entry) => entry.judgeKey === discoveryEntry.judgeKey)!.disposition)
      .toBe("live_resolved");

    const discoveryPort = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } });
    const discovery = runOf(discoveryPort, {
      units: [unit(1)],
      partition: "discovery",
      claimLevel: "discovery",
      tieBreakPartitions: ["discovery"],
      cacheStore: store,
    });
    expect(discoveryPort.calls.some((call) => call.seat.seatId === "seat-a")).toBe(false);
    expect(discovery.units[0]!.primaryA).toBe(true);
    expect(discovery.keyLedger.primary.find((entry) => entry.judgeKey === discoveryEntry.judgeKey)!.disposition)
      .toBe("cache_hit");
  });

  it("closed_runjudge_input_and_capability_refused_before_port", () => {
    const symbolPort = makePort();
    const symbolInput = { ...baseInput(symbolPort), [Symbol("extra")]: 1 };
    expectRefusedQuiet(() => runJudge(capability(), symbolInput as JudgeRunInput), symbolPort, /eval-judge-run/);
    const nullPort = makePort();
    const nullProtoInput = Object.assign(Object.create(null), baseInput(nullPort));
    expectRefusedQuiet(() => runJudge(capability(), nullProtoInput as JudgeRunInput), nullPort, /eval-judge-run/);
    const missingPort = makePort();
    const { tieBreakPartitions: _omit, ...missing } = baseInput(missingPort);
    expectRefusedQuiet(() => runJudge(capability(), missing as JudgeRunInput), missingPort, /eval-judge-run/);
    for (const badPartitions of [["eval-sealed"], ["eval-open", "dev"], ["dev", "dev"], []] as const) {
      const port = makePort();
      expectRefusedQuiet(
        () => runOf(port, { tieBreakPartitions: [...badPartitions] }),
        port,
        /eval-judge-run/,
      );
    }
    const budgetPort = makePort();
    expectRefusedQuiet(
      () => runOf(budgetPort, { tieBreakBudget: { maxTieBreakRate: 2 } }),
      budgetPort,
      /eval-judge-run/,
    );
    const capPort = makePort();
    expectRefusedQuiet(() => runJudge({} as never, baseInput(capPort)), capPort, /budget\/custody capability/);
    const capNullPort = makePort();
    expectRefusedQuiet(() => runJudge(null as never, baseInput(capNullPort)), capNullPort, /budget\/custody capability/);
  });
});
