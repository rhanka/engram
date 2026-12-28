import { describe, expect, it } from "vitest";
import manifest from "../package.json";
import { acceptanceRule, clopperPearson, pairedClusterBootstrap, scores } from "../src/evaluation.js";
import fixture from "./fixtures/evaluation/paired-scores.json";
import { fixtureRandom } from "./helpers/evaluation-fixture-random.js";

const margins = fixture.conventions.gate_defaults;
const zero = { tp: 0, fp: 0, fn: 0 };
const hit = { ...zero, tp: 1 };
const miss = { ...zero, fn: 1 };

it("declares the evaluation subpath and types in the package", () => {
  expect(manifest.exports["./evaluation"]).toEqual({
    types: "./dist/evaluation.d.ts",
    import: "./dist/evaluation.js",
  });
});

describe("evaluation fixture replay", () => {
  it("pins the injected stream", () => {
    const next = fixtureRandom(fixture.random.seed);
    expect(fixture.random.first_values.map(() => next())).toEqual(fixture.random.first_values);
  });

  it.each(Object.entries(fixture.bootstrap.cases))("replays %s exactly", (_name, sample) => {
    const { baseline, candidates: [candidate] } = pairedClusterBootstrap(sample.baseline, [sample.candidate], {
      next: fixtureRandom(fixture.bootstrap.seed),
      repetitions: fixture.bootstrap.reps,
      zeroDenominator: 0,
      percentile: "outer",
    });
    expect({ baseline, candidate }).toEqual(sample.expected);
    expect(candidate && acceptanceRule(candidate, margins)).toMatchObject(sample.gate);
  });

  it.each(fixture.clopper_pearson_lower)("replays the beta lower bound for $successes/$n", ({ successes, n, expected }) => {
    expect(clopperPearson(successes, n)?.[0]).toBeCloseTo(expected, 12);
  });
});

describe("evaluation edge cases", () => {
  it("handles undefined ratios separately and validates counts", () => {
    expect(scores(zero)).toEqual({ precision: null, recall: null, f1: null });
    expect(scores(zero, 0)).toEqual({ precision: 0, recall: 0, f1: 0 });
    expect(scores(miss)).toEqual({ precision: null, recall: 0, f1: 0 });
    expect(scores({ ...zero, fp: 1 })).toEqual({ precision: 0, recall: null, f1: 0 });
    expect(() => scores({ ...zero, fp: -1 })).toThrow(/fp.*nonnegative.*integer/);
    expect(() => scores({ ...zero, fn: 0.5 })).toThrow(/fn.*nonnegative.*integer/);
  });

  it("supports either one-sided bound and an empty denominator", () => {
    expect(clopperPearson(0, 0)).toBeNull();
    expect(clopperPearson(0, 10, { side: "upper" })?.[1]).toBeCloseTo(1 - 0.05 ** 0.1, 13);
    expect(clopperPearson(10, 10, { side: "lower" })?.[0]).toBeCloseTo(0.05 ** 0.1, 13);
    expect(clopperPearson(0, 10, { side: "upper" })?.[0]).toBe(0);
    expect(clopperPearson(10, 10, { side: "lower" })?.[1]).toBe(1);
    expect(() => clopperPearson(3, 2)).toThrow(/successes/);
    expect(() => clopperPearson(1, 2, { confidence: 1 })).toThrow(/confidence/);
  });

  it("shares draws across candidates and leaves undefined differences null", () => {
    let draws = 0;
    const { baseline, candidates: [identical, missing] } = pairedClusterBootstrap([hit, miss], [[hit, miss], [miss, miss]], {
      repetitions: 4,
      next: () => draws++ % 2 === 0 ? 0 : 0.9,
    });
    expect(draws).toBe(8);
    expect(identical).toEqual(baseline);
    expect(missing?.precision).toEqual({ point: null, ci: null, diff: null, diff_ci: null });
    expect(acceptanceRule(missing!, margins)).toMatchObject({ accepted: false, precision_ok: false, reasons: expect.arrayContaining(["precision"]) });
  });

  it("applies the requested percentile ranks and uses a deterministic default stream", () => {
    const baseline = [hit, miss];
    const candidate = [miss, hit];
    const run = (percentile: "engram" | "outer") => {
      let draws = 0;
      return pairedClusterBootstrap(baseline, [candidate], {
        repetitions: 40, percentile, next: () => draws++ < 2 ? 0 : 0.9,
      }).baseline.recall.ci;
    };
    expect(run("engram")).toEqual([0, 0]);
    expect(run("outer")).toEqual([0, 1]);
    expect(pairedClusterBootstrap(baseline, [candidate], { repetitions: 40 }))
      .toEqual(pairedClusterBootstrap(baseline, [candidate], { repetitions: 40 }));
  });

  it("rejects malformed bootstrap inputs and margins", () => {
    expect(() => pairedClusterBootstrap([], [[]])).toThrow(/cluster/);
    expect(() => pairedClusterBootstrap([hit], [])).toThrow(/candidate/);
    expect(() => pairedClusterBootstrap([hit], [[hit, hit]])).toThrow(/same number of clusters/);
    expect(() => pairedClusterBootstrap([hit], [[{ ...miss, fn: -1 }]])).toThrow(/fn/);
    expect(() => pairedClusterBootstrap([hit], [[hit]], { repetitions: 1.5 })).toThrow(/repetitions/);
    expect(() => pairedClusterBootstrap([hit], [[hit]], { next: () => 1 })).toThrow(/next/);
    const result = pairedClusterBootstrap([hit], [[miss]], { repetitions: 1 }).candidates[0]!;
    expect(() => acceptanceRule(result, { ...margins, recallGain: -1 })).toThrow(/recallGain/);
    expect(() => acceptanceRule(result, { ...margins, precisionMargin: NaN })).toThrow(/precisionMargin/);
    expect(acceptanceRule(result, margins).reasons).toEqual(["improvement", "precision"]);
  });
});
