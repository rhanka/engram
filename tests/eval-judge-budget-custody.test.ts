// EM-J2b RED->GREEN: budget + custody over the sole public runJudge entry (SPEC s5.2, s5.4, s9.3).
// tieBreakPartitions governs dispatch AND cache reuse (PLAN s0.3 item 3); test is refused
// (TEST_REQUIRES_EM_T2) until L33 and eval-sealed is refused until EM-J3c.
import { describe, expect, it, vi } from "vitest";
import { computeKMax, validateTieBreakBudget } from "../src/eval/judge-budget.js";
import {
  assertPrimaryMakersAllowlisted,
  createOpenCacheStore,
  isIssuedBudgetCustodyCapability,
  issueBudgetCustodyCapability,
  lookupOpenCacheEntry,
  type OpenCacheEntry,
} from "../src/eval/judge-custody.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import { runJudge, type JudgeRunInput, type JudgeRunResult } from "../src/eval/judge-run.js";
import type { ExecutionPort, JudgeRunUnit, SeatCallOutcome, SeatRequest } from "../src/eval/judge-run.js";
import { planTieBreaks } from "../src/eval/judge-run-plan.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const D3 = "c".repeat(64);
const ISSUER = "engram.eval.budget-custody-issuer/v1";
const capability = () =>
  issueBudgetCustodyCapability({ issuer: ISSUER, budgetDigest: D1, custodyDigest: D2 });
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
  excerpt: `Contexte ${n} rue Exemple contexte`,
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
const runOf = (port: ExecutionPort, over: Partial<JudgeRunInput> = {}): Promise<JudgeRunResult> =>
  runJudge(capability(), baseInput(port, over));
const expectRefusedQuiet = async (run: () => Promise<unknown>, port: FixturePort, pattern: RegExp): Promise<void> => {
  await expect(run()).rejects.toThrow(pattern);
  expect(port.probes).toEqual([]);
  expect(port.calls).toEqual([]);
};
const codeOf = async (run: () => Promise<unknown>): Promise<unknown> => {
  try {
    await run();
  } catch (error) {
    return (error as Error & { code?: string }).code;
  }
  return "no refusal";
};
type DescriptorAnswer = (read: number) => unknown;
/** An otherwise closed record whose own descriptors answer differently on every read. */
function unstableRecord<T extends object>(target: T, answers: Readonly<Record<string, DescriptorAnswer>>): T {
  const reads: Record<string, number> = {};
  return new Proxy(target, {
    getOwnPropertyDescriptor: (self, key) => {
      const own = Reflect.getOwnPropertyDescriptor(self, key);
      if (own === undefined || typeof key !== "string") {
        return own;
      }
      const answer = answers[key];
      if (answer === undefined) {
        return own;
      }
      const read = (reads[key] ?? 0) + 1;
      reads[key] = read;
      return { ...own, value: answer(read) };
    },
  });
}

describe("eval judge budget + custody (EM-J2b, SPEC s5.2, s5.4, s9.3)", () => {
  it("cache_first_dedup_budget_precedence_and_failure_continuation", async () => {
    expect(computeKMax({ maxTieBreakRate: 0.5 }, 3)).toBe(1);
    expect(computeKMax({ maxTieBreakRate: 1 }, 0)).toBe(0);
    expect(computeKMax({ maxTieBreakRate: 0 }, 9)).toBe(0);
    expect(computeKMax({ maxTieBreakRate: 1, maxTieBreakCalls: 0 }, 9)).toBe(0);
    expect(computeKMax({ maxTieBreakRate: 1, maxTieBreakCalls: 2 }, 9)).toBe(2);
    expect(computeKMax({ maxTieBreakRate: 0.25 }, 4)).toBe(1);
    // The rate ceiling wins whenever the two ceilings disagree: min() takes the smaller one.
    expect(computeKMax({ maxTieBreakRate: 0.5, maxTieBreakCalls: 9 }, 4)).toBe(2);
    expect(computeKMax({ maxTieBreakRate: 0.25, maxTieBreakCalls: 9 }, 4)).toBe(1);
    expect(computeKMax({ maxTieBreakRate: 0, maxTieBreakCalls: 9 }, 4)).toBe(0);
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
    const result = await runOf(port, {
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
    const dup = await runOf(dupPort, { units: [unit(1), { ...unit(1), unitId: "u-1b" }] });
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
    const failed = await runOf(failPort, {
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
    const down = await runOf(downPort, {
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

  it("separate_open_cache_store_exact_active_evidence_and_custody", async () => {
    const cachedA = entryFor(A, 1, { reasonCode: "verbatim-support" });
    const store = createOpenCacheStore([cachedA]);
    expect(Object.isFrozen(store)).toBe(true);
    expect(Object.isFrozen(store.entries)).toBe(true);
    expect(store.entries.every((entry) => Object.isFrozen(entry))).toBe(true);
    expect(store.entries[0]!.runRef).toBe("run-1");
    const port = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } });
    const result = await runOf(port, { units: [unit(1)], cacheStore: store });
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
    const only2 = await runOf(makePort(), { units: [unit(2)], cacheStore: both });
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
    await expectRefusedQuiet(() => runJudge(capability(), handmade as JudgeRunInput), quietPort, /eval-judge-run/);
  });

  it("third_judge_abstention_fails_closed", async () => {
    const port = makePort(splitScript([1], { [at("seat-t", 1)]: { kind: "abstained" } }));
    const result = await runOf(port, { units: [unit(1)] });
    expect(thirdCalls(port)).toHaveLength(1);
    expect(result.attemptedLiveTieBreakCalls).toBe(1);
    expect(result.units[0]!.tieBreaker).toBeNull();
    expect(result.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_abstained" });
    expect(result.unresolvedLedger["u-1"]).toEqual({ stage: "tiebreak", status: "third_judge_abstained" });
    expect(thirdCalls(port)).toHaveLength(1);
  });

  it("sealed_two_maker_egress_refusal_no_fallback", async () => {
    const sealedPort = makePort();
    await expectRefusedQuiet(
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
    await expectRefusedQuiet(
      () => runOf(mismatchPort, { trio: TRIO, sealedMakerAllowlist: ["atlas", "boreal"] }),
      mismatchPort,
      /eval-judge-run/,
    );
    const unsortedPort = makePort();
    await expectRefusedQuiet(
      () => runOf(unsortedPort, { trio: MAPPED_TRIO, sealedMakerAllowlist: ["boreal", "atlas"] }),
      unsortedPort,
      /eval-judge-run/,
    );

    const pinnedPort = makePort();
    const pinned = await runOf(pinnedPort, { trio: MAPPED_TRIO, units: [unit(1), unit(2)] });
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

  it("disabled_partition_never_consumes_third_seat_verdict", async () => {
    const store = createOpenCacheStore([entryFor(T, 1, { acceptable: false })]);
    const port = makePort(splitScript([1]));
    const disabled = await runOf(port, {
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
    const enabled = await runOf(enabledPort, { units: [unit(1)], tieBreakPartitions: ["dev"], cacheStore: store });
    expect(enabled.units[0]!.resolution).toEqual({ kind: "tie_broken", acceptable: false });
    expect(enabled.keyLedger.tieBreak[0]!.disposition).toBe("cache_hit");
    expect(thirdCalls(enabledPort)).toEqual([]);
  });

  it("test_partition_refused_before_any_read_until_em_t2", async () => {
    const port = makePort();
    await expectRefusedQuiet(() => runOf(port, { partition: "test" }), port, /TEST_REQUIRES_EM_T2/);
    // The refusal is a machine-readable code, not only message text.
    expect(await codeOf(() => runOf(makePort(), { partition: "test" }))).toBe("TEST_REQUIRES_EM_T2");
    const barePort = makePort();
    await expect(runJudge(capability(), { partition: "test", port: barePort } as unknown as JudgeRunInput)).rejects.toThrow(/TEST_REQUIRES_EM_T2/);
    expect(barePort.probes).toEqual([]);
    expect(barePort.calls).toEqual([]);
    const sealedPort = makePort();
    await expectRefusedQuiet(() => runOf(sealedPort, { partition: "eval-sealed" }), sealedPort, /EM-J3c/);
    expect(await codeOf(() => runOf(makePort(), { partition: "eval-sealed" }))).toBe("EVAL_SEALED_REFUSED");
  });

  it("discovery_cache_never_reused_in_dev_test_eval", async () => {
    const discoveryEntry = entryFor(A, 1, { partition: "discovery", claimLevel: "discovery" });
    const store = createOpenCacheStore([discoveryEntry]);
    const devPort = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } }, { kind: "verdict", acceptable: true });
    const dev = await runOf(devPort, {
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
    const open = await runOf(openPort, {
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
    const discovery = await runOf(discoveryPort, {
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

  it("closed_runjudge_input_and_capability_refused_before_port", async () => {
    const symbolPort = makePort();
    const symbolInput = { ...baseInput(symbolPort), [Symbol("extra")]: 1 };
    await expectRefusedQuiet(() => runJudge(capability(), symbolInput as JudgeRunInput), symbolPort, /eval-judge-run/);
    const nullPort = makePort();
    const nullProtoInput = Object.assign(Object.create(null), baseInput(nullPort));
    await expectRefusedQuiet(() => runJudge(capability(), nullProtoInput as JudgeRunInput), nullPort, /eval-judge-run/);
    const missingPort = makePort();
    const { tieBreakPartitions: _omit, ...missing } = baseInput(missingPort);
    await expectRefusedQuiet(() => runJudge(capability(), missing as JudgeRunInput), missingPort, /eval-judge-run/);
    for (const badPartitions of [["eval-sealed"], ["eval-open", "dev"], ["dev", "dev"], []] as const) {
      const port = makePort();
      await expectRefusedQuiet(
        () => runOf(port, { tieBreakPartitions: [...badPartitions] }),
        port,
        /eval-judge-run/,
      );
    }
    const budgetPort = makePort();
    await expectRefusedQuiet(
      () => runOf(budgetPort, { tieBreakBudget: { maxTieBreakRate: 2 } }),
      budgetPort,
      /eval-judge-run/,
    );
    const capPort = makePort();
    await expectRefusedQuiet(() => runJudge({} as never, baseInput(capPort)), capPort, /budget\/custody capability/);
    const capNullPort = makePort();
    await expectRefusedQuiet(() => runJudge(null as never, baseInput(capNullPort)), capNullPort, /budget\/custody capability/);
  });

  it("refusals_bind_the_snapshotted_partition_and_reject_accessors", async () => {
    // B3: the partition the guard refuses is the one validation snapshotted and the engine runs.
    // The first read answers "dev" (the peek), every later read answers the refused partition.
    const flipPort = makePort();
    const flip = unstableRecord(baseInput(flipPort), { partition: (read) => (read === 1 ? "dev" : "test") });
    expect(await codeOf(() => runJudge(capability(), flip))).toBe("TEST_REQUIRES_EM_T2");
    expect(flipPort.probes).toEqual([]);
    expect(flipPort.calls).toEqual([]);
    const lateSealedPort = makePort();
    const lateSealed = unstableRecord(baseInput(lateSealedPort), { partition: (read) => (read === 1 ? "dev" : "eval-sealed") });
    expect(await codeOf(() => runJudge(capability(), lateSealed))).toBe("EVAL_SEALED_REFUSED");
    expect(lateSealedPort.probes).toEqual([]);
    expect(lateSealedPort.calls).toEqual([]);

    // B3: an accessor never reaches any parser, on the input record or on a cache entry.
    const accessorPort = makePort();
    const accessorInput = Object.defineProperty(baseInput(accessorPort), "partition", { get: () => "dev", enumerable: true });
    await expectRefusedQuiet(() => runJudge(capability(), accessorInput as JudgeRunInput), accessorPort, /accessor/);
    const storePort = makePort();
    const issued = createOpenCacheStore([entryFor(A, 1)]);
    const accessorStore = Object.defineProperty(baseInput(storePort), "cacheStore", { get: () => issued, enumerable: true });
    await expectRefusedQuiet(() => runJudge(capability(), accessorStore as JudgeRunInput), storePort, /accessor/);
    const accessorEntry = Object.defineProperty(entryFor(A, 1), "judgeKey", { get: () => keyTOf(1), enumerable: true });
    expect(() => createOpenCacheStore([accessorEntry as OpenCacheEntry])).toThrow(/accessor/);

    // B3: own data properties are read once, so no later read can swap the executed unit list.
    // `units` is read twice (presence, then value) before the snapshot holds it for good.
    const stablePort = makePort();
    const stable = baseInput(stablePort);
    const growing = unstableRecord(stable, { units: (read) => (read <= 2 ? stable.units : [unit(1), unit(2)]) });
    expect((await runJudge(capability(), growing)).judgeableUnitCount).toBe(1);
    // Same for a cache entry: the value the consistency check saw is the value frozen into the store.
    const flippingEntry = unstableRecord(entryFor(A, 1, { reasonCode: "verbatim-support" }), { acceptable: (read) => read <= 2 });
    const snapshotted = createOpenCacheStore([flippingEntry as OpenCacheEntry]);
    expect(snapshotted.entries[0]!.acceptable).toBe(true);
    expect(snapshotted.entries[0]!.reasonCode).toBe("verbatim-support");
  });

  it("zero_budget_reuses_cache_and_never_probes_a_capped_key", async () => {
    const ordered = ascUnits([1, 2, 3]);
    const cached = entryFor(T, ordered[2]!, { acceptable: false });
    const store = createOpenCacheStore([cached]);
    const port = makePort(splitScript([1, 2, 3]));
    const zero = await runOf(port, { units: [1, 2, 3].map(unit), tieBreakBudget: { maxTieBreakRate: 0 }, cacheStore: store });
    expect(zero.K_max).toBe(0);
    expect(zero.cachedTieBreakHits).toBe(1);
    expect(zero.tieBreakCapStopped).toBe(true);
    expect(thirdProbes(port)).toEqual([]);
    expect(thirdCalls(port)).toEqual([]);
    expect(zero.units.find((outcome) => outcome.unitId === `u-${ordered[2]!}`)!.resolution)
      .toEqual({ kind: "tie_broken", acceptable: false });
    const byKey = new Map(zero.keyLedger.tieBreak.map((entry) => [entry.judgeKey, entry.disposition]));
    expect(byKey.get(keyTOf(ordered[0]!))).toBe("budget_cap_stopped");
    expect(byKey.get(keyTOf(ordered[1]!))).toBe("budget_cap_stopped");
    expect(byKey.get(keyTOf(ordered[2]!))).toBe("cache_hit");

    // A capped key is never probed: one unavailable key consumes nothing, the next one is live and
    // the third is past the cap, so only the two reached keys are ever probed.
    const cappedPort = makePort(splitScript([1, 2, 3], { [at("seat-t", ordered[0]!)]: "unavailable" }));
    const capped = await runOf(cappedPort, {
      units: [1, 2, 3].map(unit),
      tieBreakBudget: { maxTieBreakRate: 1, maxTieBreakCalls: 1 },
    });
    expect(capped.attemptedLiveTieBreakCalls).toBe(1);
    expect(capped.tieBreakCapStopped).toBe(true);
    expect(thirdProbes(cappedPort).map(thirdKeyOf)).toEqual([keyTOf(ordered[0]!), keyTOf(ordered[1]!)]);
    expect(thirdCalls(cappedPort)).toHaveLength(1);
    expect(capped.keyLedger.tieBreak.find((entry) => entry.judgeKey === keyTOf(ordered[2]!))!.disposition)
      .toBe("budget_cap_stopped");
  });

  it("open_cache_entry_fields_are_closed_and_consistent", () => {
    const good = entryFor(A, 1);
    expect(createOpenCacheStore([good]).entries).toHaveLength(1);
    const refuting = createOpenCacheStore([{ ...good, acceptable: false, reasonCode: "no-support" }]);
    expect(refuting.entries[0]!.acceptable).toBe(false);
    const bad: readonly OpenCacheEntry[] = [
      { ...good, judgeKey: "z".repeat(64) },
      { ...good, sourceManifestDigest: "z".repeat(64) },
      { ...good, judgeKey: "not-a-digest" },
      { ...good, acceptable: "yes" as unknown as boolean },
      { ...good, runRef: "" },
      { ...good, runRef: " run-1" },
      { ...good, partition: "staging" as OpenCacheEntry["partition"] },
      { ...good, partition: "eval-sealed" },
      { ...good, claimLevel: "staging" as OpenCacheEntry["claimLevel"] },
      { ...good, reasonCode: "bogus" as OpenCacheEntry["reasonCode"] },
      { ...good, reasonCode: "no-support" },
      { ...good, acceptable: false, reasonCode: "verbatim-support" },
      { ...good, extra: 1 } as unknown as OpenCacheEntry,
      { ...good, [Symbol("extra")]: 1 } as unknown as OpenCacheEntry,
      Object.assign(Object.create(null), good) as OpenCacheEntry,
      Object.assign(Object.create({ polluted: 1 }), good) as OpenCacheEntry,
    ];
    for (const entry of bad) {
      expect(() => createOpenCacheStore([entry])).toThrow(/eval-judge-run/);
    }
  });

  it("conflicting_cache_entries_differ_in_one_field_are_refused", () => {
    const base = entryFor(A, 1);
    const different: readonly OpenCacheEntry[] = [
      { ...base, acceptable: false },
      { ...base, runRef: "run-2" },
      { ...base, sourceManifestDigest: D1 },
      { ...base, partition: "eval-open" },
      { ...base, claimLevel: "confirmation" },
      { ...base, reasonCode: "verbatim-support" },
    ];
    for (const other of different) {
      expect(() => createOpenCacheStore([base, other])).toThrow(/conflicting/);
    }
    const identical = createOpenCacheStore([base, { ...base }, { ...base }]);
    expect(identical.entries).toHaveLength(1);
    expect(identical.entries[0]!.judgeKey).toBe(base.judgeKey);
  });

  it("discovery_material_needs_discovery_partition_and_discovery_claim_level", async () => {
    const discoveryEntry = entryFor(A, 1, { partition: "discovery", claimLevel: "discovery" });
    const store = createOpenCacheStore([discoveryEntry]);
    const key = discoveryEntry.judgeKey;
    expect(lookupOpenCacheEntry(store, key, "discovery", "discovery")!.judgeKey).toBe(key);
    // The partition restriction alone: a discovery entry never seeds a non-discovery partition.
    expect(lookupOpenCacheEntry(store, key, "dev", "discovery")).toBeNull();
    // The claim-level restriction alone: a discovery entry never seeds a higher claim level.
    expect(lookupOpenCacheEntry(store, key, "discovery", "selection")).toBeNull();
    expect(lookupOpenCacheEntry(store, key, "eval-open", "confirmation")).toBeNull();
    // A discovery claim level inside an open partition is discovery material too.
    const openPartitionEntry = entryFor(A, 1, { partition: "dev", claimLevel: "discovery" });
    const second = createOpenCacheStore([openPartitionEntry]);
    expect(lookupOpenCacheEntry(second, openPartitionEntry.judgeKey, "dev", "selection")).toBeNull();
    expect(lookupOpenCacheEntry(second, openPartitionEntry.judgeKey, "dev", "discovery")).toBeNull();
    // The discovery partition restriction alone: a discovery-partition entry with a selection claim
    // level is discovery material too, so it never seeds `dev` at selection.
    const partitionOnlyEntry = entryFor(A, 1, { partition: "discovery", claimLevel: "selection" });
    const third = createOpenCacheStore([partitionOnlyEntry]);
    expect(lookupOpenCacheEntry(third, partitionOnlyEntry.judgeKey, "dev", "selection")).toBeNull();

    // End to end: a discovery-claim-level destination in `dev` runs live, it does not reuse.
    const port = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: false } });
    const run = await runOf(port, { units: [unit(1)], partition: "dev", claimLevel: "discovery", cacheStore: store });
    expect(port.calls.some((call) => call.seat.seatId === "seat-a")).toBe(true);
    expect(run.units[0]!.primaryA).toBe(false);
    expect(run.keyLedger.primary.find((entry) => entry.judgeKey === key)!.disposition).toBe("live_resolved");
  });

  it("disabled_partition_consults_no_tie_seat_cache", async () => {
    const keyT = keyTOf(1);
    const looked: string[] = [];
    const port = makePort(splitScript([1]));
    const plan = await planTieBreaks(
      { partition: "dev", trio: TRIO, units: [unit(1)], port },
      {
        tieBreakEnabled: false,
        kMax: 4,
        tieCacheLookup: (key: string) => {
          looked.push(key);
          return { acceptable: false, sourceManifestDigest: D3 };
        },
      },
      [keyT],
      new Map([[keyT, unit(1)]]),
    );
    expect(looked).toEqual([]);
    expect(plan.byKey.get(keyT)).toEqual({ kind: "disabled_partition" });
    expect(plan.sourceByKey.size).toBe(0);
    expect(plan.capStopped).toBe(false);
    expect(port.probes).toEqual([]);
    expect(port.calls).toEqual([]);
  });

  it("capability_issuance_is_a_strict_closed_record", () => {
    const issued = capability();
    expect(isIssuedBudgetCustodyCapability(issued)).toBe(true);
    const inherited = Object.assign(Object.create({ issuer: ISSUER }), { budgetDigest: D1, custodyDigest: D2 });
    const accessor = Object.defineProperty({ budgetDigest: D1, custodyDigest: D2 }, "issuer", {
      get: () => ISSUER,
      enumerable: true,
    });
    const malformed: readonly unknown[] = [
      undefined, null, "issuance", [],
      {},
      { issuer: ISSUER },
      { issuer: ISSUER, budgetDigest: D1 },
      { issuer: ISSUER, custodyDigest: D2 },
      { issuer: "other", budgetDigest: D1, custodyDigest: D2 },
      { issuer: ISSUER, budgetDigest: "z".repeat(64), custodyDigest: D2 },
      { issuer: ISSUER, budgetDigest: D1, custodyDigest: "z".repeat(64) },
      { issuer: ISSUER, budgetDigest: D1, custodyDigest: D2, extra: 1 },
      { issuer: ISSUER, budgetDigest: D1, custodyDigest: D2, [Symbol("extra")]: 1 },
      inherited,
      accessor,
    ];
    for (const issuance of malformed) {
      expect(() => issueBudgetCustodyCapability(issuance as never)).toThrow(/eval-judge-run/);
    }
  });

  it("sealed_allowlist_is_exactly_the_two_primary_makers", async () => {
    // The production registry holds two makers, so every mapped trio's third seat is a primary maker
    // and the exact-equality check is never reached. Only a controlled three-maker map can
    // discriminate it from the third-maker exclusion.
    const threeMaker = (maker: string): JudgeSeat => seat("mesh", maker, A);
    const controlled: JudgeTrio = { primaryA: threeMaker("alpha"), primaryB: threeMaker("beta"), tieBreaker: threeMaker("gamma") };
    vi.resetModules();
    vi.doMock("../src/eval/maker-map.js", () => ({
      makerOfSeat: (probe: JudgeSeat) => ({ maker: probe.seatId, family: probe.seatId }),
    }));
    try {
      const custody = await import("../src/eval/judge-custody.js");
      expect(() => custody.assertPrimaryMakersAllowlisted(controlled, ["alpha", "beta"])).not.toThrow();
      expect(() => custody.assertPrimaryMakersAllowlisted(controlled, ["alpha", "beta-x"]))
        .toThrow(/exactly the two primary makers/);
      expect(() => custody.assertPrimaryMakersAllowlisted(controlled, ["alpha", "gamma"]))
        .toThrow(/exactly the two primary makers/);
      expect(() => custody.assertPrimaryMakersAllowlisted(controlled, ["beta", "alpha"])).toThrow(/sorted unique/);
      expect(() => custody.assertPrimaryMakersAllowlisted({ ...controlled, tieBreaker: threeMaker("alpha") }, ["alpha", "beta"]))
        .toThrow(/tie-breaker maker must not be a sealed recipient/);
      expect(() => custody.assertPrimaryMakersAllowlisted({ ...controlled, tieBreaker: threeMaker("beta") }, ["alpha", "beta"]))
        .toThrow(/tie-breaker maker must not be a sealed recipient/);
    } finally {
      vi.doUnmock("../src/eval/maker-map.js");
      vi.resetModules();
    }
  });
});
