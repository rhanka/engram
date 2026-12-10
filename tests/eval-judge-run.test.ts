// EM-J2a RED->GREEN: S3 judge-run core over an encapsulated execution port (SPEC §5.1, §5.4, §9.4, §10).
// The core is non-production-callable (review A-M11): the sole value export takes a branded
// budget/custody capability that only EM-J2b can construct, so this fixture builds one through a
// test-only cast helper and asserts no `src/` module imports the core.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import * as judgeRun from "../src/eval/judge-run.js";
import {
  createJudgeRunCore,
  type BudgetCustodyCapability,
  type ExecutionPort,
  type JudgeRunCoreInput,
  type JudgeRunCoreResult,
  type JudgeRunUnit,
  type SeatCallOutcome,
  type SeatRequest,
} from "../src/eval/judge-run.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeIdentity, JudgeSeat } from "../src/eval/judge-types.js";

const capability = (): BudgetCustodyCapability => ({}) as unknown as BudgetCustodyCapability;
const core = createJudgeRunCore(capability());

const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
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
});
const at = (seatId: string, n: number): string => `${seatId}|${n} rue Exemple`;

type Behaviour = SeatCallOutcome | "unavailable";
interface FixturePort extends ExecutionPort {
  readonly calls: SeatRequest[];
  readonly probes: SeatRequest[];
}
function makePort(script: Readonly<Record<string, Behaviour>> = {}, fallback: SeatCallOutcome = { kind: "verdict", acceptable: true }): FixturePort {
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
const runs = (units: readonly JudgeRunUnit[], port: ExecutionPort, over: Partial<JudgeRunCoreInput> = {}): JudgeRunCoreResult =>
  core({ partition: "dev", trio: TRIO, units, port, ...over });

afterEach(() => {
  delete process.env.OPENAI_API_KEY;
});

describe("eval judge-run core (EM-J2a, SPEC §5.1, §5.4)", () => {
  it("unanimous_and_primary_failure_skip_third_judge", () => {
    const port = makePort({
      [at("seat-a", 3)]: { kind: "verdict", acceptable: false },
      [at("seat-b", 3)]: { kind: "verdict", acceptable: false },
      [at("seat-a", 4)]: { kind: "abstained" },
      [at("seat-a", 5)]: { kind: "failed", subCause: "timeout" },
      [at("seat-a", 6)]: "unavailable",
    });
    const result = runs([unit(1), unit(2), unit(3), unit(4), unit(5), unit(6)], port);
    expect(thirdCalls(port)).toEqual([]);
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

  it("failure_and_abstention_are_distinct_closed_statuses", () => {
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
    const live = runs([unit(1), unit(2), unit(3), unit(4)], port);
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

    const prestage = runs([unit(1), unit(2)], makePort(), { primaryDispatch: "prestage" });
    expect(prestage.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "primary_unresolved", status: "primary_missing_record" },
      { kind: "primary_unresolved", status: "primary_missing_record" }]);
    expect(prestage.keyLedger.primary.every((entry) => entry.disposition === "missing_record")).toBe(true);

    const thirdFailed = runs([unit(1)], makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-t", 1)]: { kind: "failed", subCause: "timeout" } }));
    const thirdAbstained = runs([unit(1)], makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-t", 1)]: { kind: "abstained" } }));
    const thirdDown = runs([unit(1)], makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false }, [at("seat-t", 1)]: "unavailable" }));
    expect(thirdFailed.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_failed", subCause: "timeout" });
    expect(thirdAbstained.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_abstained" });
    expect(thirdDown.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "third_judge_unavailable" });
    expect(thirdDown.attemptedLiveTieBreakCalls).toBe(0);
    expect(thirdFailed.attemptedLiveTieBreakCalls).toBe(1);
    expect(thirdAbstained.attemptedLiveTieBreakCalls).toBe(1);

    // §9.4: a direct provider's credential comes from the environment only, at call time.
    delete process.env.OPENAI_API_KEY;
    const direct: JudgeTrio = { primaryA: seat("openai", "o-a", A), primaryB: seat("mesh", "seat-b", B), tieBreaker: seat("mesh", "seat-t", T) };
    const bare = makePort();
    const refused = runs([unit(1)], bare, { trio: direct });
    expect(refused.units[0]!.resolution).toEqual({ kind: "primary_unresolved", status: "primary_unavailable" });
    expect(bare.calls.some((call) => call.seat.seatId === "o-a")).toBe(false);
    process.env.OPENAI_API_KEY = "fake-openai-key";
    const fake = makePort();
    const seen = runs([unit(1)], fake, { trio: direct });
    expect(fake.calls.find((call) => call.seat.seatId === "o-a")!.credential).toBe("fake-openai-key");
    expect(seen.units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
  });

  it("third_judge_payload_is_verdict_blind", () => {
    const port = makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } });
    const result = runs([unit(1), unit(2)], port);
    expect(result.units[0]!.resolution).toEqual({ kind: "tie_broken", acceptable: true });
    const third = port.calls.find((call) => call.seat.seatId === "seat-t")!;
    const primary = port.calls.find((call) => call.seat.seatId === "seat-a" && call.payload.value === "1 rue Exemple")!;
    expect(Object.keys(third.payload).sort()).toEqual(["fieldPath", "judge", "judgeType", "quote", "sourceSha256", "value"]);
    expect(third.payload.judge).toEqual(T);
    expect(third.payload.judge).not.toEqual(A);
    expect(third.payload.judge).not.toEqual(B);
    expect(Object.keys(third.payload.judge).sort()).toEqual(["model", "modelVersion", "promptDigest", "promptId"]);
    for (const field of ["judgeType", "value", "fieldPath", "quote", "sourceSha256"] as const) {
      expect(third.payload[field]).toBe(primary.payload[field]);
    }
    const bytes = JSON.stringify(third.payload);
    for (const banned of ["acceptable", "reasonCode", "verdict", "primaryA", "primaryB", "maker", "model-a", "model-b", "split"]) {
      expect(bytes).not.toContain(banned);
    }
    expect(JSON.stringify(port.calls.find((call) => call.seat.seatId === "seat-b" && call.payload.value === "1 rue Exemple")!.payload))
      .not.toContain("seat-a");
  });

  it("open_split_resolves_2of3_and_1of3", () => {
    const port = makePort({
      [at("seat-b", 1)]: { kind: "verdict", acceptable: false },
      [at("seat-t", 1)]: { kind: "verdict", acceptable: true },
      [at("seat-b", 2)]: { kind: "verdict", acceptable: false },
      [at("seat-t", 2)]: { kind: "verdict", acceptable: false },
    });
    const open = runs([unit(1), unit(2)], port);
    expect(open.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "tie_broken", acceptable: true }, { kind: "tie_broken", acceptable: false }]);
    expect(open.uniqueTieBreakKeys).toBe(2);
    expect(open.attemptedLiveTieBreakCalls).toBe(2);
    expect(open.keyLedger.tieBreak.map((entry) => entry.disposition)).toEqual(["live_resolved", "live_resolved"]);
    const tieOrder = open.keyLedger.tieBreak.map((entry) => entry.judgeKey);
    expect(tieOrder).toEqual([...tieOrder].sort());

    // Identical keyed preimages are one unique third-judge key and one live call (§5.4 U_tb).
    const duplicate = runs([unit(1), { ...unit(1), unitId: "u-1b" }], makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } }));
    expect(duplicate.uniqueTieBreakKeys).toBe(1);
    expect(duplicate.attemptedLiveTieBreakCalls).toBe(1);
    expect(duplicate.units.map((outcome) => outcome.resolution)).toEqual([
      { kind: "tie_broken", acceptable: true }, { kind: "tie_broken", acceptable: true }]);

    const sealedPort = makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } });
    const sealedRun = runs([unit(1), unit(2)], sealedPort, { partition: "eval-sealed" });
    expect(thirdCalls(sealedPort)).toEqual([]);
    expect(sealedRun.units[0]!.resolution).toEqual({ kind: "tie_unresolved", status: "sealed_custody_excluded" });
    expect(sealedRun.keyLedger.tieBreak).toEqual([]);
    expect(sealedRun.uniqueTieBreakKeys).toBe(0);
    expect(sealedRun.attemptedLiveTieBreakCalls).toBe(0);
  });

  it("n_prim_zero_sets_d_null", () => {
    const dead = makePort({
      [at("seat-a", 1)]: { kind: "failed", subCause: "transport_error" },
      [at("seat-b", 1)]: { kind: "failed", subCause: "timeout" },
      [at("seat-a", 2)]: { kind: "abstained" },
      [at("seat-b", 2)]: { kind: "failed", subCause: "malformed_output" },
    });
    const none = runs([unit(1), unit(2)], dead);
    expect(none.primaryCompletedUnits).toBe(0);
    expect(none.disagreementUnits).toBe(0);
    expect(none.primaryDisagreementRate).toBeNull();
    expect(thirdCalls(dead)).toEqual([]);
    const prestage = runs([unit(1)], makePort(), { primaryDispatch: "prestage" });
    expect(prestage.primaryCompletedUnits).toBe(0);
    expect(prestage.primaryDisagreementRate).toBeNull();
    const quiet = runs([unit(1), unit(2)], makePort());
    expect(quiet.primaryCompletedUnits).toBe(2);
    expect(quiet.disagreementUnits).toBe(0);
    expect(quiet.primaryDisagreementRate).toBe(0);
    const split = runs([unit(1), unit(2)], makePort({ [at("seat-b", 1)]: { kind: "verdict", acceptable: false } }));
    expect(split.primaryCompletedUnits).toBe(2);
    expect(split.disagreementUnits).toBe(1);
    expect(split.primaryDisagreementRate).toBe(0.5);
  });

  it("core_requires_budget_custody_capability_and_no_src_imports_it", () => {
    expect(Object.keys(judgeRun).sort()).toEqual(["createJudgeRunCore"]);
    if (false) {
      // @ts-expect-error a plain object is not a branded BudgetCustodyCapability
      createJudgeRunCore({});
      // @ts-expect-error the capabilities argument is required
      createJudgeRunCore();
    }
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const specifier = /["'][^"']*judge-run\.js["']/;
    const offenders = sourceFiles(root).filter((file) => !file.endsWith("judge-run.ts") && specifier.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
    expect(specifier.test(readFileSync(join(root, "cli.ts"), "utf8"))).toBe(false);
    expect(specifier.test(readFileSync(join(root, "index.ts"), "utf8"))).toBe(false);
    expect(runs([unit(1)], makePort()).units[0]!.resolution).toEqual({ kind: "unanimous", acceptable: true });
  });
});

function sourceFiles(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}
