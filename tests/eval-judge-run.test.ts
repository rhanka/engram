// EM-J2a RED->GREEN over the EM-J2b sole public entry: S3 judge-run over an encapsulated execution
// port (SPEC §5.1, §5.4, §9.4, §10). B1: `runJudge` is the only runtime export, so the L05 core is
// reachable only through budget, partition and custody validation and the test/sealed refusals.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as judgeRun from "../src/eval/judge-run.js";
import * as judgeCustody from "../src/eval/judge-custody.js";
import { createOpenCacheStore, issueBudgetCustodyCapability, type BudgetCustodyCapability } from "../src/eval/judge-custody.js";
import {
  runJudge,
  type ExecutionPort,
  type JudgeRunInput,
  type JudgeRunResult,
  type JudgeRunUnit,
  type SeatCallOutcome,
  type SeatRequest,
} from "../src/eval/judge-run.js";
import { judgeKeyOf } from "../src/eval/judge-key.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeCiteUnit, JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const ambientKey = process.env.OPENAI_API_KEY;
const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const capability = (): BudgetCustodyCapability => issueBudgetCustodyCapability({
  issuer: "engram.eval.budget-custody-issuer/v1",
  budgetDigest: D1,
  custodyDigest: D2,
});
const id = (model: string, modelVersion: string | null): JudgeIdentity => ({ model, modelVersion, promptDigest: D1, promptId: "rubric-1" });
const A = id("model-a", "va");
const B = id("model-b", "vb");
const T = id("model-c", "vc");
const seat = (provider: string, seatId: string, identity: JudgeIdentity): JudgeSeat => ({ provider, seatId, identity });
const TRIO: JudgeTrio = { primaryA: seat("mesh", "seat-a", A), primaryB: seat("mesh", "seat-b", B), tieBreaker: seat("mesh", "seat-t", T) };
const unit = (n: number, isAudit = false): JudgeRunUnit => ({
  unitId: `u-${n}`,
  isAudit,
  citation: { citationId: `cit-${n}`, quote: `${n} rue Exemple`, sourceSha256: D2, value: `${n} rue Exemple`, fieldPath: "office.street" },
  excerpt: `Contexte ${n} rue Exemple contexte`,
});
const at = (seatId: string, n: number): string => `${seatId}|${n} rue Exemple`;
const citationOf = (value: string): JudgeCiteUnit => unit(Number(value.split(" ")[0])).citation;

type Behaviour = SeatCallOutcome | "unavailable";
type Script = Readonly<Record<string, Behaviour | Behaviour[]>>;
interface FixturePort extends ExecutionPort {
  readonly calls: SeatRequest[];
  readonly probes: SeatRequest[];
}
function makePort(script: Script = {}, fallback: SeatCallOutcome = { kind: "verdict", acceptable: true }): FixturePort {
  const calls: SeatRequest[] = [];
  const probes: SeatRequest[] = [];
  const planned = (request: SeatRequest): Behaviour | Behaviour[] | undefined => script[`${request.seat.seatId}|${request.payload.value}`];
  const first = (request: SeatRequest): Behaviour | undefined => {
    const behaviour = planned(request);
    return Array.isArray(behaviour) ? behaviour[0] : behaviour;
  };
  return {
    calls,
    probes,
    availability: (request) => {
      probes.push(request);
      return first(request) === "unavailable" ? "unavailable" : "available";
    },
    call: (request) => {
      calls.push(request);
      const behaviour = planned(request);
      const next = Array.isArray(behaviour) ? behaviour.shift() : behaviour;
      return next === undefined || next === "unavailable" ? fallback : next;
    },
  };
}
const thirdCalls = (port: FixturePort): SeatRequest[] => port.calls.filter((call) => call.seat.seatId === TRIO.tieBreaker.seatId);
const thirdProbes = (port: FixturePort): SeatRequest[] => port.probes.filter((probe) => probe.seat.seatId === TRIO.tieBreaker.seatId);
const keyTOf = (n: number): string => judgeKeyOf(unit(n).citation, T);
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
const runs = async (units: readonly JudgeRunUnit[], port: ExecutionPort, over: Partial<JudgeRunInput> = {}): Promise<JudgeRunResult> =>
  runJudge(capability(), baseInput(port, { units, ...over }));
const refusalOf = async (input: unknown, port: FixturePort): Promise<string> => {
  try {
    await runJudge(capability(), input as JudgeRunInput);
  } catch (error) {
    expect(port.probes).toEqual([]);
    expect(port.calls).toEqual([]);
    return (error as Error).message;
  }
  return "no refusal";
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("eval judge-run core (EM-J2a, SPEC §5.1, §5.4)", () => {
  it("unanimous_and_primary_failure_skip_third_judge", async () => {
    const port = makePort({
      [at("seat-a", 3)]: { kind: "verdict", acceptable: false },
      [at("seat-b", 3)]: { kind: "verdict", acceptable: false },
      [at("seat-a", 4)]: { kind: "abstained" },
      [at("seat-a", 5)]: { kind: "failed", subCause: "timeout" },
      [at("seat-a", 6)]: "unavailable",
    });
    const result = await runs([unit(1), unit(2), unit(3), unit(4), unit(5), unit(6)], port);
    expect(thirdCalls(port)).toEqual([]);
    expect(thirdProbes(port)).toEqual([]);
    expect(result.keyLedger.tieBreak).toEqual([]);
    expect(result.units.map((outcome) => outcome.resolution.kind)).toEqual([
      "unanimous", "unanimous", "unanimous", "primary_unresolved", "primary_unresolved", "primary_unresolved"]);
    expect(result.units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
    expect(result.units[2]!.resolution).toEqual({ kind: "unanimous", acceptable: false });
    expect(result.units[3]!.resolution).toEqual({ kind: "primary_unresolved", status: "primary_abstained" });
    expect(result.units[4]!.resolution).toEqual({ kind: "primary_unresolved", status: "primary_failed", subCause: "timeout" });
    expect(result.units[5]!.resolution).toEqual({ kind: "primary_unresolved", status: "primary_unavailable" });
    expect(port.probes.filter((probe) => probe.seat.seatId === "seat-a" && probe.payload.value === "6 rue Exemple")).toHaveLength(1);
  });

  it("failure_and_abstention_are_distinct_closed_statuses", async () => {
    const port = makePort({
      [at("seat-a", 1)]: { kind: "failed", subCause: "timeout" },
      [at("seat-b", 1)]: { kind: "failed", subCause: "transport_error" },
      [at("seat-a", 2)]: { kind: "abstained" },
      [at("seat-b", 2)]: { kind: "abstained" },
      [at("seat-a", 3)]: "unavailable",
      [at("seat-b", 3)]: { kind: "failed", subCause: "malformed_output" },
      [at("seat-a", 4)]: { kind: "failed", subCause: "malformed_output" },
      [at("seat-b", 4)]: { kind: "abstained" },
    });
    const live = await runs([unit(1), unit(2), unit(3), unit(4)], port);
    expect(live.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "primary_unresolved", status: "primary_failed", subCause: "timeout" },
      { kind: "primary_unresolved", status: "primary_abstained" },
      { kind: "primary_unresolved", status: "primary_unavailable" },
      { kind: "primary_unresolved", status: "primary_failed", subCause: "malformed_output" },
    ]);
    // maxAttempts = 1: a failed key is dispatched once and never retried.
    expect(port.calls.filter((call) => call.seat.seatId === "seat-a" && call.payload.value === "1 rue Exemple")).toHaveLength(1);
    expect(port.calls.some((call) => call.seat.seatId === "seat-a" && call.payload.value === "3 rue Exemple")).toBe(false);
    const dispositions = live.keyLedger.primary.map((entry) => entry.disposition);
    expect(dispositions.filter((entry) => entry === "failed")).toHaveLength(4);
    expect(dispositions.filter((entry) => entry === "abstained")).toHaveLength(3);
    expect(dispositions.filter((entry) => entry === "unavailable")).toHaveLength(1);
    const ledgerOrder = live.keyLedger.primary.map((entry) => `${entry.judgeKey}|${entry.seat}`);
    expect(ledgerOrder).toEqual([...ledgerOrder].sort());

    const broken = makePort();
    const prestage = await runs([unit(1), unit(2)], broken, { primaryDispatch: "prestage" });
    expect(broken.probes).toEqual([]);
    expect(broken.calls).toEqual([]);
    expect(prestage.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "primary_unresolved", status: "primary_missing_record" },
      { kind: "primary_unresolved", status: "primary_missing_record" }]);
    expect(prestage.keyLedger.primary.every((entry) => entry.disposition === "missing_record")).toBe(true);

    const thirdFailed = await runs([unit(1)], makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-t", 1)]: { kind: "failed", subCause: "timeout" } }));
    const thirdAbstained = await runs([unit(1)], makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-t", 1)]: { kind: "abstained" } }));
    const thirdDown = await runs([unit(1)], makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-t", 1)]: "unavailable" }));
    expect(thirdFailed.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_failed", subCause: "timeout" });
    expect(thirdAbstained.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_abstained" });
    expect(thirdDown.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_unavailable" });
    expect(thirdDown.attemptedLiveTieBreakCalls).toBe(0);
    expect(thirdFailed.attemptedLiveTieBreakCalls).toBe(1);
    expect(thirdAbstained.attemptedLiveTieBreakCalls).toBe(1);
    const liveSet = ["live_resolved", "live_abstained", "live_failed"];
    for (const run of [thirdDown, thirdFailed, thirdAbstained]) {
      expect(run.attemptedLiveTieBreakCalls).toBe(run.keyLedger.tieBreak.filter((entry) => liveSet.includes(entry.disposition)).length);
    }

    // §9.4: a direct provider's credential comes from the environment only, at call time.
    const direct: JudgeTrio = { primaryA: seat("openai", "o-a", A), primaryB: seat("mesh", "seat-b", B), tieBreaker: seat("mesh", "seat-t", T) };
    vi.stubEnv("OPENAI_API_KEY", "");
    const bare = makePort();
    const refused = await runs([unit(1)], bare, { trio: direct });
    expect(refused.units[0]!.resolution).toEqual({ kind: "primary_unresolved", status: "primary_unavailable" });
    expect(bare.calls.some((call) => call.seat.seatId === "o-a")).toBe(false);
    vi.stubEnv("OPENAI_API_KEY", "fake-openai-key");
    const fake = makePort();
    const seen = await runs([unit(1)], fake, { trio: direct });
    expect(fake.calls.find((call) => call.seat.seatId === "o-a")!.credential).toBe("fake-openai-key");
    expect(fake.probes.find((probe) => probe.seat.seatId === "o-a")!.credential).toBeNull();
    expect(seen.units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
  });

  it("third_judge_payload_is_verdict_blind", async () => {
    const port = makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } });
    const result = await runs([unit(1), unit(2)], port);
    expect(result.units[0]!.resolution).toEqual({ kind: "tie_broken", acceptable: true });
    const third = port.calls.find((call) => call.seat.seatId === "seat-t")!;
    const primary = port.calls.find((call) => call.seat.seatId === "seat-a" && call.payload.value === "1 rue Exemple")!;
    expect(Object.keys(third.payload).sort()).toEqual(["excerpt", "fieldPath", "judge", "judgeType", "quote", "sourceSha256", "value"]);
    expect(third.payload.judge).toEqual(T);
    expect(third.payload.judge).not.toEqual(A);
    expect(third.payload.judge).not.toEqual(B);
    expect(Object.keys(third.payload.judge).sort()).toEqual(["model", "modelVersion", "promptDigest", "promptId"]);
    for (const field of ["judgeType", "value", "fieldPath", "quote", "sourceSha256", "excerpt"] as const) {
      expect(third.payload[field]).toBe(primary.payload[field]);
    }
    const bytes = JSON.stringify(third.payload);
    for (const banned of ["acceptable", "reasonCode", "verdict", "primaryA", "primaryB", "maker", "model-a", "model-b", "split"]) {
      expect(bytes).not.toContain(banned);
    }
    expect(JSON.stringify(port.calls.find((call) => call.seat.seatId === "seat-b" && call.payload.value === "1 rue Exemple")!.payload))
      .not.toContain("seat-a");
  });

  it("open_split_resolves_2of3_and_1of3", async () => {
    const port = makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false },
      [at("seat-t", 1)]: { kind: "verdict", acceptable: true },
      [at("seat-b", 2)]: { kind: "verdict", acceptable: false },
      [at("seat-t", 2)]: { kind: "verdict", acceptable: false },
    });
    const open = await runs([unit(1), unit(2)], port);
    expect(open.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "tie_broken", acceptable: true }, { kind: "tie_broken", acceptable: false }]);
    expect(open.uniqueTieBreakKeys).toBe(2);
    expect(open.attemptedLiveTieBreakCalls).toBe(2);
    expect(open.keyLedger.tieBreak.map((entry) => entry.disposition)).toEqual(["live_resolved", "live_resolved"]);
    expect(open.keyLedger.tieBreak.every((entry) => Object.isFrozen(entry))).toBe(true);
    const tieOrder = open.keyLedger.tieBreak.map((entry) => entry.judgeKey);
    expect(tieOrder).toEqual([...tieOrder].sort());

    // Identical keyed preimages are one unique third-judge key and one live call (§5.4 U_tb).
    const duplicatePort = makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } });
    const duplicate = await runs([unit(1), { ...unit(1), unitId: "u-1b" }], duplicatePort);
    expect(thirdCalls(duplicatePort)).toHaveLength(1);
    expect(duplicate.uniqueTieBreakKeys).toBe(1);
    expect(duplicate.attemptedLiveTieBreakCalls).toBe(1);
    expect(duplicate.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "tie_broken", acceptable: true }, { kind: "tie_broken", acceptable: true }]);

    const sealedPort = makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } });
    expect(await refusalOf(baseInput(sealedPort, { units: [unit(1), unit(2)], partition: "eval-sealed" }), sealedPort))
      .toMatch(/EVAL_SEALED_REFUSED/);
    expect(thirdProbes(sealedPort)).toEqual([]);
    expect(thirdCalls(sealedPort)).toEqual([]);
  });

  it("arbitration_dispatches_ascending_unique_third_keys", async () => {
    const split: Script = { [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-b", 2)]: { kind: "verdict", acceptable: false },
      [at("seat-b", 3)]: { kind: "verdict", acceptable: false } };
    const port = makePort(split);
    // The input order is chosen from the keys themselves, descending, so ascending dispatch is the
    // only way the two third-seat calls can come out in the other order.
    const [highKeyUnit, lowKeyUnit] = keyTOf(1) < keyTOf(3) ? [3, 1] : [1, 3];
    expect(keyTOf(highKeyUnit) > keyTOf(lowKeyUnit)).toBe(true);
    const result = await runs([unit(highKeyUnit), unit(lowKeyUnit)], port);
    const thirdKeys = thirdCalls(port).map((call) => judgeKeyOf(citationOf(call.payload.value), T));
    expect(thirdKeys).toEqual([keyTOf(lowKeyUnit), keyTOf(highKeyUnit)]);
    expect(thirdKeys).toHaveLength(2);
    expect(new Set(thirdKeys).size).toBe(2);
    expect(result.units.every((outcome) => outcome.resolution.kind === "tie_broken")).toBe(true);
    // The third seat is probed once per dispatched key and never pre-probed in bulk.
    expect(thirdProbes(port)).toHaveLength(2);

    const unanimous = makePort();
    await runs([unit(1), unit(2)], unanimous);
    expect(thirdProbes(unanimous)).toEqual([]);
    expect(thirdCalls(unanimous)).toEqual([]);

    const incomplete = makePort({ [at("seat-a", 1)]: { kind: "failed", subCause: "timeout" } });
    await runs([unit(1), unit(2)], incomplete);
    expect(thirdProbes(incomplete)).toEqual([]);
    expect(thirdCalls(incomplete)).toEqual([]);

    const sealed = makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } });
    expect(await refusalOf(baseInput(sealed, { units: [unit(1)], partition: "eval-sealed" }), sealed)).toMatch(/EVAL_SEALED_REFUSED/);
    expect(thirdProbes(sealed)).toEqual([]);
    expect(thirdCalls(sealed)).toEqual([]);
  });

  it("malformed_port_outcomes_are_refused", async () => {
    const malformed: readonly unknown[] = [
      null, "verdict", [], { kind: "timeout" }, { kind: "verdict" }, { kind: "verdict", acceptable: "yes" },
      { kind: "verdict", acceptable: true, reasonCode: "no-support" },
      { kind: "verdict", acceptable: false, reasonCode: "verbatim-support" },
      { kind: "verdict", acceptable: true, reasonCode: "bogus" },
      { kind: "verdict", acceptable: true, extra: 1 },
      { kind: "abstained", acceptable: true },
      { kind: "failed" }, { kind: "failed", subCause: "boom" }, { kind: "failed", subCause: "timeout", extra: true },
    ];
    for (const outcome of malformed) {
      const calls: SeatRequest[] = [];
      const probes: SeatRequest[] = [];
      const port: ExecutionPort = {
        availability: (request) => {
          probes.push(request);
          return "available";
        },
        call: (request) => {
          calls.push(request);
          return outcome as SeatCallOutcome;
        },
      };
      await expect(runs([unit(1)], port)).rejects.toThrow(/eval-judge-run/);
      expect(probes.filter((probe) => probe.seat.seatId === "seat-t")).toEqual([]);
      expect(calls.filter((call) => call.seat.seatId === "seat-t")).toEqual([]);
    }
    const open = makePort({ [at("seat-a", 1)]: { kind: "verdict", acceptable: true, reasonCode: "verbatim-support" } });
    const openRun = await runs([unit(1)], open);
    expect(openRun.units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
    expect(openRun.units[0]!.primaryAReasonCode).toBe("verbatim-support");
    expect(openRun.units[0]!.primaryBReasonCode).toBeUndefined();
    expect(Object.hasOwn(openRun.units[0]!, "primaryBReasonCode")).toBe(false);
    const splitPort = makePort({
      [at("seat-a", 1)]: { kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" },
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false, reasonCode: "contradicted" },
      [at("seat-t", 1)]: { kind: "verdict", acceptable: false, reasonCode: "no-support" },
    });
    const splitRun = await runs([unit(1)], splitPort);
    expect(splitRun.units[0]!.primaryAReasonCode).toBe("paraphrase-support");
    expect(splitRun.units[0]!.primaryBReasonCode).toBe("contradicted");
    expect(splitRun.units[0]!.tieBreakerReasonCode).toBe("no-support");
    const probeGarbage: ExecutionPort = {
      availability: () => "maybe" as unknown as "available",
      call: () => { throw new Error("call must not be emitted after a malformed probe"); },
    };
    await expect(runs([unit(1)], probeGarbage)).rejects.toThrow(/eval-judge-run/);
  });

  it("closed_inputs_are_refused_before_any_port_activity", async () => {
    const cases: readonly ((base: JudgeRunInput) => unknown)[] = [
      (base) => ({ ...base, extra: 1 }),
      (base) => ({ ...base, partition: "staging" }),
      (base) => ({ ...base, claimLevel: "staging" }),
      (base) => ({ ...base, primaryDispatch: null }),
      (base) => ({ ...base, primaryDispatch: "cached" }),
      (base) => ({ ...base, units: [{ ...unit(1), isAudit: "yes" }] }),
      (base) => ({ ...base, units: [{ ...unit(1), extra: true }] }),
      (base) => ({ ...base, units: [{ ...unit(1), citation: { ...unit(1).citation, extra: true } }] }),
      (base) => ({ ...base, units: [unit(1), { ...unit(2), unitId: "u-1" }] }),
      (base) => ({ ...base, units: [{ ...unit(1), unitId: " u-1 " }] }),
      (base) => ({ ...base, port: { availability: () => "available" } }),
      (base) => ({ ...base, trio: { ...TRIO, primaryB: { ...TRIO.primaryB, extra: "x" } } }),
      (base) => ({ ...base, trio: { ...TRIO, tieBreaker: { ...TRIO.tieBreaker, identity: { ...T, model: "model-a" } } } }),
      (base) => ({ ...base, trio: { ...TRIO, primaryA: { ...TRIO.primaryA, identity: null } } }),
      (base) => ({ ...base, trio: { ...TRIO, primaryB: { ...TRIO.primaryB, identity: { ...B, modelVersion: undefined } } } }),
      (base) => ({ ...base, cacheStore: { entries: [] } }),
      (base) => ({ ...base, tieBreakBudget: { maxTieBreakRate: 2 } }),
      (base) => ({ ...base, tieBreakPartitions: [] }),
    ];
    for (const build of cases) {
      const port = makePort();
      expect(await refusalOf(build(baseInput(port)), port)).toMatch(/eval-judge-run/);
    }
    const symbolPort = makePort();
    expect(await refusalOf({ ...baseInput(symbolPort), [Symbol("extra")]: 1 }, symbolPort)).toMatch(/eval-judge-run/);
    const nullPort = makePort();
    expect(await refusalOf(Object.assign(Object.create(null), baseInput(nullPort)), nullPort)).toMatch(/eval-judge-run/);
  });

  it("primary_ledger_entries_are_canonical_unique", async () => {
    const port = makePort();
    const keyA = judgeKeyOf(unit(3).citation, A);
    const keyB = judgeKeyOf(unit(3).citation, B);
    expect(keyB < keyA).toBe(true);
    const result = await runs([unit(3), { ...unit(3), unitId: "u-3b" }], port);
    expect(result.keyLedger.primary).toHaveLength(2);
    expect(result.keyLedger.primary.map((entry) => entry.seat)).toEqual(["primaryB", "primaryA"]);
    expect(result.keyLedger.primary.map((entry) => `${entry.judgeKey}|${entry.seat}|${entry.disposition}`)).toEqual([
      `${keyB}|primaryB|live_resolved`, `${keyA}|primaryA|live_resolved`]);
    expect(result.judgeableUnitCount).toBe(2);
    expect(Object.isFrozen(result.keyLedger)).toBe(true);
    expect(Object.isFrozen(result.keyLedger.primary)).toBe(true);
    expect(Object.isFrozen(result.keyLedger.tieBreak)).toBe(true);
    expect(result.keyLedger.primary.every((entry) => Object.isFrozen(entry))).toBe(true);

    // One canonical key with two different dispositions cannot be a canonical ledger.
    const conflicting = makePort({
      [at("seat-a", 1)]: [{ kind: "verdict", acceptable: true }, { kind: "abstained" }],
    });
    await expect(runs([unit(1), { ...unit(1), unitId: "u-1b" }], conflicting)).rejects.toThrow(/conflicting/);
  });

  it("unresolved_ledger_keeps_own_keys_for_prototype_names", async () => {
    const names = ["__proto__", "constructor", "hasOwnProperty"];
    const units = names.map((name, index): JudgeRunUnit => ({ ...unit(index + 1), unitId: name }));
    const port = makePort({
      [at("seat-a", 1)]: { kind: "failed", subCause: "timeout" },
      [at("seat-a", 2)]: { kind: "abstained" },
      [at("seat-b", 3)]: "unavailable",
    });
    const result = await runs(units, port);
    expect(Object.getPrototypeOf(result.unresolvedLedger)).toBe(Object.prototype);
    expect(Object.keys(result.unresolvedLedger)).toEqual(names);
    for (const name of names) expect(Object.hasOwn(result.unresolvedLedger, name)).toBe(true);
    expect(result.unresolvedLedger["__proto__"]).toEqual({ stage: "primary", status: "primary_failed", subCause: "timeout" });
    expect(result.unresolvedLedger["constructor"]).toEqual({ stage: "primary", status: "primary_abstained" });
    expect(result.unresolvedLedger["hasOwnProperty"]).toEqual({ stage: "primary", status: "primary_unavailable" });
    expect(JSON.parse(JSON.stringify(result.unresolvedLedger))["__proto__"]).toEqual(
      { stage: "primary", status: "primary_failed", subCause: "timeout" });
    expect(Object.keys(JSON.parse(JSON.stringify(result.unresolvedLedger)))).toEqual(names);
    expect(JSON.stringify(result.unresolvedLedger)).toContain("\"__proto__\"");
  });

  it("s3_counts_and_audit_classification_are_preserved", async () => {
    const port = makePort({
      [at("seat-b", 2)]: { kind: "verdict", acceptable: false },
      [at("seat-a", 3)]: { kind: "failed", subCause: "timeout" },
    });
    const result = await runs([unit(1), unit(2), unit(3, true)], port);
    expect(result.judgeableUnitCount).toBe(3);
    expect(result.residualJudgeUnitCount).toBe(2);
    expect(result.auditJudgeUnitCount).toBe(1);
    expect(result.primaryCompletedUnits).toBe(2);
    expect(result.disagreementUnits).toBe(1);
    expect(result.primaryDisagreementRate).toBe(0.5);
    expect(result.uniqueTieBreakKeys).toBe(1);
    expect(result.attemptedLiveTieBreakCalls).toBe(1);
    expect(result.units.map((outcome) => outcome.isAudit)).toEqual([false, false, true]);
    expect(result.unresolvedLedger).toEqual({ "u-3": { stage: "primary", status: "primary_failed", subCause: "timeout" } });
    expect(Object.keys(result.unresolvedLedger)).toHaveLength(1);
    expect(result.keyLedger.primary.filter((entry) => entry.isAudit)).toHaveLength(2);

    const allAudit = await runs([unit(1, true), unit(2, true)], makePort());
    expect(allAudit.residualJudgeUnitCount).toBe(0);
    expect(allAudit.auditJudgeUnitCount).toBe(2);
  });

  it("n_prim_zero_sets_d_null", async () => {
    const dead = makePort({
      [at("seat-a", 1)]: { kind: "failed", subCause: "transport_error" },
      [at("seat-b", 1)]: { kind: "failed", subCause: "timeout" },
      [at("seat-a", 2)]: { kind: "abstained" },
      [at("seat-b", 2)]: { kind: "failed", subCause: "malformed_output" },
    });
    const none = await runs([unit(1), unit(2)], dead);
    expect(none.primaryCompletedUnits).toBe(0);
    expect(none.disagreementUnits).toBe(0);
    expect(none.primaryDisagreementRate).toBeNull();
    expect(thirdCalls(dead)).toEqual([]);
    const quietPort = makePort();
    const prestage = await runs([unit(1)], quietPort, { primaryDispatch: "prestage" });
    expect(quietPort.probes).toEqual([]);
    expect(quietPort.calls).toEqual([]);
    expect(prestage.primaryCompletedUnits).toBe(0);
    expect(prestage.primaryDisagreementRate).toBeNull();
    const quiet = await runs([unit(1), unit(2)], makePort());
    expect(quiet.primaryCompletedUnits).toBe(2);
    expect(quiet.disagreementUnits).toBe(0);
    expect(quiet.primaryDisagreementRate).toBe(0);
    const split = await runs([unit(1), unit(2)], makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } }));
    expect(split.primaryCompletedUnits).toBe(2);
    expect(split.disagreementUnits).toBe(1);
    expect(split.primaryDisagreementRate).toBe(0.5);
  });

  it("capability_is_refused_at_runtime_and_issuance_is_closed", async () => {
    const real = capability();
    const quiet = makePort();
    await expect(runJudge({} as unknown as BudgetCustodyCapability, baseInput(quiet))).rejects.toThrow(/budget\/custody capability/);
    await expect(runJudge(null as unknown as BudgetCustodyCapability, baseInput(quiet))).rejects.toThrow(/budget\/custody capability/);
    await expect(runJudge({ ...real }, baseInput(quiet))).rejects.toThrow(/budget\/custody capability/);
    await expect(runJudge(Object.create(real) as BudgetCustodyCapability, baseInput(quiet))).rejects.toThrow(/budget\/custody capability/);
    await expect(runJudge(Object.freeze(Object.create(real)) as BudgetCustodyCapability, baseInput(quiet))).rejects.toThrow(/budget\/custody capability/);
    expect(quiet.probes).toEqual([]);
    expect(quiet.calls).toEqual([]);
    expect(Object.isFrozen(real)).toBe(true);
    expect((await runJudge(real, baseInput(makePort()))).units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
    const inherited = Object.assign(Object.create({ issuer: "engram.eval.budget-custody-issuer/v1" }), {
      budgetDigest: D1,
      custodyDigest: D2,
    });
    const accessor = Object.defineProperty({ budgetDigest: D1, custodyDigest: D2 }, "issuer", {
      get: () => "engram.eval.budget-custody-issuer/v1",
      enumerable: true,
    });
    const malformed: readonly unknown[] = [
      {},
      { issuer: "engram.eval.budget-custody-issuer/v1", budgetDigest: D1 },
      { issuer: "engram.eval.budget-custody-issuer/v1", custodyDigest: D2 },
      { issuer: "other", budgetDigest: D1, custodyDigest: D2 },
      { issuer: "engram.eval.budget-custody-issuer/v1", budgetDigest: "z".repeat(64), custodyDigest: D2 },
      { issuer: "engram.eval.budget-custody-issuer/v1", budgetDigest: D1, custodyDigest: D2, extra: 1 },
      { issuer: "engram.eval.budget-custody-issuer/v1", budgetDigest: D1, custodyDigest: D2, [Symbol("extra")]: 1 },
      Object.assign(Object.create(null), { issuer: "engram.eval.budget-custody-issuer/v1", budgetDigest: D1, custodyDigest: D2 }),
      inherited,
      accessor,
      null,
      [],
    ];
    for (const issuance of malformed) expect(() => issueBudgetCustodyCapability(issuance as never)).toThrow(/eval-judge-run/);
  });

  it("core_requires_budget_custody_capability_and_no_src_imports_it", async () => {
    // L06 surface: runJudge is the ONLY runtime export, so the engine has no second door.
    expect(Object.keys(judgeRun)).toEqual(["runJudge"]);
    expect(judgeRun.runJudge).toBeTypeOf("function");
    expect(Object.keys(judgeCustody).sort()).toEqual([
      "assertPrimaryMakersAllowlisted", "createOpenCacheStore", "isIssuedBudgetCustodyCapability",
      "isOpenCacheStore", "issueBudgetCustodyCapability", "lookupOpenCacheEntry",
    ]);
    if (false) {
      // @ts-expect-error a plain object is not a branded BudgetCustodyCapability
      runJudge({}, baseInput(makePort()));
      // @ts-expect-error the capability argument is required
      runJudge();
    }
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const specifier = /["'][^"']*judge-run\.js["']/;
    // L07 deviation: judge-cite.ts is the sanctioned EM-J3a consumer of runJudge.
    const offenders = sourceFiles(root).filter((file) =>
      !file.endsWith("judge-run.ts") && !file.endsWith("judge-cite.ts") && specifier.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
    expect(specifier.test(readFileSync(join(root, "cli.ts"), "utf8"))).toBe(false);
    expect(specifier.test(readFileSync(join(root, "index.ts"), "utf8"))).toBe(false);
    // The engine is reachable only from the validated entry: no other `src/` module imports it.
    const engineSpecifier = /["'][^"']*judge-run-engine\.js["']/;
    expect(engineSpecifier.test(readFileSync(join(root, "eval", "judge-run.ts"), "utf8"))).toBe(true);
    const engineOwners = sourceFiles(root).filter((file) =>
      !file.endsWith("judge-run.ts") && engineSpecifier.test(readFileSync(file, "utf8")));
    expect(engineOwners).toEqual([]);
    const ledgerSpecifier = /["'][^"']*judge-run-ledger\.js["']/;
    const ledgerOwners = sourceFiles(root).filter((file) => !/judge-run(-ledger|-engine|-input)?\.ts$/.test(file));
    expect(ledgerOwners.filter((file) => ledgerSpecifier.test(readFileSync(file, "utf8")))).toEqual([]);
    const custodySpecifier = /["'][^"']*judge-custody\.js["']/;
    // L08 deviation: judge-cite-cli.ts is the sanctioned EM-J3b consumer of custody issuance.
    const custodyOwners = sourceFiles(root).filter((file) =>
      !file.endsWith("judge-run.ts") && !file.endsWith("judge-custody.ts") && !file.endsWith("judge-run-input.ts") && !file.endsWith("judge-cite.ts") && !file.endsWith("judge-cite-cli.ts"));
    expect(custodyOwners.filter((file) => custodySpecifier.test(readFileSync(file, "utf8")))).toEqual([]);
    expect((await runs([unit(1)], makePort())).units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
  });

  it("engine_dispatch_order_is_sequential", async () => {
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;
    const enter = async (label: string): Promise<void> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push(`start ${label}`);
      await Promise.resolve();
      events.push(`end ${label}`);
      active -= 1;
    };
    const port: ExecutionPort = {
      availability: async (request) => {
        await enter(`avail ${request.seat.seatId} ${request.payload.value}`);
        return "available" as const;
      },
      call: async (request) => {
        await enter(`call ${request.seat.seatId} ${request.payload.value}`);
        if (request.seat.seatId === "seat-b" && request.payload.value === "2 rue Exemple") {
          return { kind: "verdict", acceptable: false };
        }
        return { kind: "verdict", acceptable: true };
      },
    };
    const result = await runJudge(capability(), baseInput(port, { units: [unit(1), unit(2), unit(3)] }));
    const labels = [
      "avail seat-a 1 rue Exemple", "call seat-a 1 rue Exemple",
      "avail seat-b 1 rue Exemple", "call seat-b 1 rue Exemple",
      "avail seat-a 2 rue Exemple", "call seat-a 2 rue Exemple",
      "avail seat-b 2 rue Exemple", "call seat-b 2 rue Exemple",
      "avail seat-a 3 rue Exemple", "call seat-a 3 rue Exemple",
      "avail seat-b 3 rue Exemple", "call seat-b 3 rue Exemple",
      "avail seat-t 2 rue Exemple", "call seat-t 2 rue Exemple",
    ];
    expect(events).toEqual(labels.flatMap((label) => [`start ${label}`, `end ${label}`]));
    expect(maxActive).toBe(1);
    expect(result.units[1]!.resolution).toEqual({ kind: "tie_broken", acceptable: true });
    expect(result.keyLedger.tieBreak.map((entry) => entry.disposition)).toEqual(["live_resolved"]);
  });

  it("engine_tie_breaks_run_one_at_a_time_in_ascending_key_order_with_out_of_order_promises", async () => {
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;
    const ascending = [1, 2, 3].sort((x, y) => (keyTOf(x) < keyTOf(y) ? -1 : 1));
    // Earlier keys settle LATER: a parallel dispatcher would see later calls finish first.
    const delayOf = (value: string): number => (ascending.length - ascending.indexOf(Number(value.split(" ")[0]))) * 15;
    const enter = async (label: string, value: string): Promise<void> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push(`start ${label}`);
      await new Promise<void>((resolve) => setTimeout(resolve, delayOf(value)));
      events.push(`end ${label}`);
      active -= 1;
    };
    const port: ExecutionPort = {
      availability: async (request) => {
        if (request.seat.seatId === "seat-t") await enter(`avail ${request.payload.value}`, request.payload.value);
        return "available" as const;
      },
      call: async (request) => {
        if (request.seat.seatId !== "seat-t") {
          return { kind: "verdict", acceptable: request.seat.seatId === "seat-a" };
        }
        await enter(`call ${request.payload.value}`, request.payload.value);
        return { kind: "verdict", acceptable: true };
      },
    };
    const result = await runJudge(capability(), baseInput(port, { units: [unit(1), unit(2), unit(3)] }));
    const expected = ascending.flatMap((n) => {
      const value = `${n} rue Exemple`;
      return [`start avail ${value}`, `end avail ${value}`, `start call ${value}`, `end call ${value}`];
    });
    expect(events).toEqual(expected);
    expect(maxActive).toBe(1);
    expect(result.keyLedger.tieBreak.map((entry) => entry.disposition)).toEqual(["live_resolved", "live_resolved", "live_resolved"]);
  });

  it("async_port_rejections_propagate_and_stop_all_further_dispatch", async () => {
    const boom = new Error("port-boom");
    const make = (failAvailability: boolean) => {
      const seen: string[] = [];
      const port: ExecutionPort = {
        availability: async (request) => {
          seen.push(`avail ${request.seat.seatId} ${request.payload.value}`);
          if (failAvailability) throw boom;
          return "available" as const;
        },
        call: async (request) => {
          seen.push(`call ${request.seat.seatId} ${request.payload.value}`);
          throw boom;
        },
      };
      return { seen, port };
    };
    for (const failAvailability of [true, false]) {
      const { seen, port } = make(failAvailability);
      await expect(runJudge(capability(), baseInput(port, { units: [unit(1), unit(2)] }))).rejects.toBe(boom);
      expect(seen).toEqual(failAvailability
        ? ["avail seat-a 1 rue Exemple"]
        : ["avail seat-a 1 rue Exemple", "call seat-a 1 rue Exemple"]);
    }
    // A rejection in the tie-break phase also stops the remaining tie-breaks.
    const seen: string[] = [];
    const tiePort: ExecutionPort = {
      availability: async () => "available" as const,
      call: async (request) => {
        seen.push(`call ${request.seat.seatId} ${request.payload.value}`);
        if (request.seat.seatId === "seat-t") throw boom;
        return { kind: "verdict", acceptable: request.seat.seatId === "seat-a" };
      },
    };
    await expect(runJudge(capability(), baseInput(tiePort, { units: [unit(1), unit(2)] }))).rejects.toBe(boom);
    expect(seen.filter((entry) => entry.startsWith("call seat-t"))).toHaveLength(1);
  });

  it("early_refusals_settle_before_the_next_microtask", async () => {
    const cases: readonly (() => Promise<JudgeRunResult>)[] = [
      () => runJudge(capability(), baseInput(makePort(), { partition: "test" })),
      () => runJudge(capability(), baseInput(makePort(), { partition: "eval-sealed" })),
      () => runJudge({} as never, baseInput(makePort())),
    ];
    for (const start of cases) {
      const order: string[] = [];
      const pending = start();
      // Reactions run in queue order: an already-rejected promise queues its handler now, ahead of the tick.
      const settled = pending.then(() => order.push("resolved"), () => order.push("rejected"));
      void Promise.resolve().then(() => order.push("tick"));
      await settled;
      await Promise.resolve();
      expect(order).toEqual(["rejected", "tick"]);
    }
  });

  it("async_port_refusals_precede_any_port_activity", async () => {
    const countingPort = () => {
      const seen: string[] = [];
      const port: ExecutionPort = {
        availability: async (request) => {
          seen.push(`avail ${request.seat.seatId}`);
          return "available" as const;
        },
        call: async (request) => {
          seen.push(`call ${request.seat.seatId}`);
          return { kind: "verdict", acceptable: true };
        },
      };
      return { seen, port };
    };
    const testCase = countingPort();
    const refused = runJudge(capability(), baseInput(testCase.port, { partition: "test" }));
    expect(testCase.seen).toEqual([]);
    await expect(refused).rejects.toThrow(/TEST_REQUIRES_EM_T2/);
    expect(testCase.seen).toEqual([]);
    const sealedCase = countingPort();
    await expect(runJudge(capability(), baseInput(sealedCase.port, { partition: "eval-sealed" }))).rejects.toThrow(/EVAL_SEALED_REFUSED/);
    expect(sealedCase.seen).toEqual([]);
    const capabilityCase = countingPort();
    await expect(runJudge({} as never, baseInput(capabilityCase.port))).rejects.toThrow(/budget\/custody capability/);
    expect(capabilityCase.seen).toEqual([]);
    const closedCase = countingPort();
    const extra = { ...baseInput(closedCase.port), surprise: 1 };
    await expect(runJudge(capability(), extra as JudgeRunInput)).rejects.toThrow(/eval-judge-run/);
    expect(closedCase.seen).toEqual([]);
  });

  // One test owns seed, stub and cleanup: a failure cannot leave "ambient-fixture" behind,
  // and `ambientKey` is restored last so a blind delete cannot lose the prior state.
  it("environment_cleanup_restores_the_prior_credential", () => {
    process.env.OPENAI_API_KEY = "ambient-fixture";
    try {
      vi.stubEnv("OPENAI_API_KEY", "");
      expect(process.env.OPENAI_API_KEY).toBe("");
      vi.unstubAllEnvs();
      expect(process.env.OPENAI_API_KEY).toBe("ambient-fixture");
    } finally {
      vi.unstubAllEnvs();
      if (ambientKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = ambientKey;
    }
  });
});

function sourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}
