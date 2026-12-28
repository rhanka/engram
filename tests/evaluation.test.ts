import { describe, expect, it } from "vitest";
import manifest from "../package.json";
import { acceptanceRule, clopperPearson, pairedClusterBootstrap, scores, weightedRecallBootstrap, type BootstrapOptions } from "../src/evaluation.js";
import { mulberry32 } from "../src/eval/bootstrap-random.js";
import weightedFixture from "./fixtures/evaluation/weighted-recall.json";
import fixture from "./fixtures/evaluation/paired-scores.json";
import { fixtureComparison, fixtureDecision } from "./helpers/evaluation-fixture-results.js";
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
      percentile: "sampleSizeMinusOne",
    });
    expect({ baseline, candidate }).toEqual({
      baseline: fixtureComparison(sample.expected.baseline),
      candidate: fixtureComparison(sample.expected.candidate),
    });
    expect(acceptanceRule(candidate!, margins)).toMatchObject(fixtureDecision(sample.gate));
  });

  it.each(fixture.clopper_pearson_lower)("replays the beta lower bound for $successes/$n", ({ successes, n, expected }) => {
    expect(clopperPearson(successes, n)?.[0]).toBeCloseTo(expected, 12);
  });
});

describe("evaluation edge cases", () => {
  it("handles undefined ratios separately and validates counts", () => {
    expect(scores(zero)).toEqual({ precision: null, recall: null, f1: null });
    expect(scores(zero, { zeroDenominator: 0 })).toEqual({ precision: 0, recall: 0, f1: 0 });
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
    expect(missing?.precision).toEqual({ point: null, ci: null, diff: null, diffCi: null });
    expect(acceptanceRule(missing!, margins)).toMatchObject({ accepted: false, precisionOk: false, reasons: expect.arrayContaining(["precision"]) });
  });

  it("applies the requested percentile ranks and uses a deterministic default stream", () => {
    const baseline = [hit, miss];
    const candidate = [miss, hit];
    const run = (percentile: "sampleSize" | "sampleSizeMinusOne") => {
      let draws = 0;
      return pairedClusterBootstrap(baseline, [candidate], {
        repetitions: 40, percentile, next: () => draws++ < 2 ? 0 : 0.9,
      }).baseline.recall.ci;
    };
    expect(run("sampleSize")).toEqual([0, 0]);
    expect(run("sampleSizeMinusOne")).toEqual([0, 1]);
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

describe("public evaluation contract", () => {
  it("rejects unrecognized literal options with their accepted values", () => {
    expect(() => clopperPearson(5, 10, { side: "two_sided" as "two-sided" }))
      .toThrow(new RangeError('side must be "two-sided", "lower", or "upper"'));
    expect(() => pairedClusterBootstrap([hit], [[hit]], {
      percentile: "unknown" as NonNullable<BootstrapOptions["percentile"]>,
    })).toThrow(new RangeError('percentile must be "sampleSize" or "sampleSizeMinusOne"'));
    expect(() => scores(zero, { zeroDenominator: 1 as 0 }))
      .toThrow(new RangeError("zeroDenominator must be 0 or null"));
    expect(() => pairedClusterBootstrap([hit], [[hit]], { zeroDenominator: NaN as 0 }))
      .toThrow(new RangeError("zeroDenominator must be 0 or null"));
  });

  it("rejects unsafe cluster sums at the point and in a replicate", () => {
    const large = { ...zero, tp: Number.MAX_SAFE_INTEGER };
    expect(() => pairedClusterBootstrap([large, hit], [[hit, hit]], { repetitions: 1 }))
      .toThrow(new RangeError("cluster sum for tp exceeds Number.MAX_SAFE_INTEGER"));
    expect(() => pairedClusterBootstrap([hit, miss], [[large, zero]], { repetitions: 1, next: () => 0 }))
      .toThrow(new RangeError("cluster sum for tp exceeds Number.MAX_SAFE_INTEGER"));
  });

  it("rejects trial counts beyond the supported quantile range", () => {
    expect(() => clopperPearson(Number.MAX_VALUE / 2, Number.MAX_VALUE))
      .toThrow(new RangeError("n must be at most 1000000 for the beta quantile"));
  });

  it("computes interior one-sided bounds and both ends at a different confidence", () => {
    const lower = clopperPearson(5, 10, { side: "lower" })!;
    const upper = clopperPearson(5, 10, { side: "upper" })!;
    expect(lower[0]).toBeCloseTo(0.2224411010081294, 12);
    expect(lower[1]).toBe(1);
    expect(upper[0]).toBe(0);
    expect(upper[1]).toBeCloseTo(0.7775588989918706, 12);
    const twoSided = clopperPearson(5, 10, { confidence: 0.9 })!;
    expect(twoSided[0]).toBeCloseTo(lower[0], 12);
    expect(twoSided[1]).toBeCloseTo(upper[1], 12);
  });

  it("returns the full comparison for one replicate", () => {
    expect(pairedClusterBootstrap([hit, miss], [[hit, hit]], { repetitions: 1, next: () => 0 })).toEqual({
      baseline: {
        precision: { point: 1, ci: [1, 1], diff: 0, diffCi: [0, 0] },
        recall: { point: 0.5, ci: [1, 1], diff: 0, diffCi: [0, 0] },
        f1: { point: 2 / 3, ci: [1, 1], diff: 0, diffCi: [0, 0] },
      },
      candidates: [{
        precision: { point: 1, ci: [1, 1], diff: 0, diffCi: [0, 0] },
        recall: { point: 1, ci: [1, 1], diff: 0.5, diffCi: [0, 0] },
        f1: { point: 1, ci: [1, 1], diff: 1 - 2 / 3, diffCi: [0, 0] },
      }],
    });
  });

  it("keeps the candidate interval when the baseline point is null", () => {
    const { candidates: [candidate] } = pairedClusterBootstrap([miss], [[hit]], { repetitions: 1 });
    expect(candidate?.precision).toEqual({ point: 1, ci: [1, 1], diff: null, diffCi: null });
  });

  it("makes the affected intervals null if even one replicate is undefined", () => {
    let draws = 0;
    const { baseline, candidates: [candidate] } = pairedClusterBootstrap([hit, miss], [[hit, hit]], {
      repetitions: 3,
      next: () => draws++ < 2 ? 0.9 : 0,
    });
    expect(baseline.precision).toEqual({ point: 1, ci: null, diff: 0, diffCi: null });
    expect(candidate?.precision).toEqual({ point: 1, ci: [1, 1], diff: 0, diffCi: null });
  });
});

describe("weighted recall cluster bootstrap", () => {
  const upperBounds: Record<keyof typeof weightedFixture.cases, number> = {
    equal_weights: 0.975,
    misses_in_one_cluster: 1,
    unequal_weights: 0.9473684210526315,
    unequal_clusters: 0.9333333333333333,
    one_cluster: 0.8,
    all_kept: 1,
  };
  const nextFromFixture = () => mulberry32(weightedFixture.seed.toString(16).padStart(8, "0"));

  it("pins the numeric fixture seed", () => {
    const next = nextFromFixture();
    expect(weightedFixture.random_first_values.map(() => next())).toEqual(weightedFixture.random_first_values);
  });

  it.each(Object.keys(weightedFixture.cases) as (keyof typeof weightedFixture.cases)[])(
    "replays %s exactly", (name) => {
      const { items, expected } = weightedFixture.cases[name];
      expect(weightedRecallBootstrap(items, {
        repetitions: weightedFixture.reps,
        next: nextFromFixture(),
      })).toEqual({
        point: expected.recall,
        ci: [expected.lower, upperBounds[name]],
        lower: expected.lower,
      });
    },
  );

  const items = [
    { cluster: "a", weight: 2, kept: true },
    { cluster: "b", weight: 1, kept: false },
  ];

  it("uses the selected percentile ranks for both the interval and lower bound", () => {
    const run = (percentile: NonNullable<BootstrapOptions["percentile"]>) => {
      let draws = 0;
      return weightedRecallBootstrap(items, {
        repetitions: 40, percentile, next: () => draws++ < 2 ? 0.9 : 0,
      });
    };
    expect(run("sampleSize")).toEqual({ point: 2 / 3, ci: [1, 1], lower: 1 });
    expect(run("sampleSizeMinusOne")).toEqual({ point: 2 / 3, ci: [0, 1], lower: 0 });
  });

  it.each([0, -1, Infinity, -Infinity, NaN, "1" as unknown as number])(
    "rejects invalid weight %s", (weight) => {
      expect(() => weightedRecallBootstrap([{ cluster: "a", weight, kept: true }]))
        .toThrow(new RangeError("weight must be a positive finite number"));
    },
  );

  it("rejects an empty input and invalid draw options", () => {
    expect(() => weightedRecallBootstrap([])).toThrow(/at least one item/);
    expect(() => weightedRecallBootstrap(items, { repetitions: 0 })).toThrow(/repetitions/);
    expect(() => weightedRecallBootstrap(items, { next: () => NaN })).toThrow(/next/);
    expect(() => weightedRecallBootstrap(items, {
      percentile: "unknown" as NonNullable<BootstrapOptions["percentile"]>,
    })).toThrow(new RangeError('percentile must be "sampleSize" or "sampleSizeMinusOne"'));
  });

  it("supports finite weights whose sum overflows without losing small-only draws", () => {
    let draws = 0;
    expect(weightedRecallBootstrap([
      { cluster: "large", weight: Number.MAX_VALUE, kept: true },
      { cluster: "large", weight: Number.MAX_VALUE, kept: false },
      { cluster: "small", weight: Number.MIN_VALUE, kept: true },
    ], { repetitions: 2, next: () => draws++ < 2 ? 0 : 0.9 })).toEqual({
      point: 0.5,
      ci: [0.5, 1],
      lower: 0.5,
    });
  });
});
