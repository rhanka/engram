// EM-M2b1F RED->GREEN (brief section 5 clauses 1-6): KG fallback on success or
// failure clusters, pinned with-replacement cluster linearisation with the
// Korn-Graubard df adjustment, boundary rule, ESS outputs, stratified bootstrap
// stream and percentile ranks, two-sided `korn_graubard_95` label.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { INTERVAL_METHODS } from "../src/bench-dossier/results-types.js";
import { validateBenchInterval } from "../src/bench-dossier/results-guards.js";
import {
  kornGraubardInterval, weightedProportionInterval,
  type BootstrapSeedInput, type WeightedUnit,
} from "../src/eval/intervals.js";

const u = (groupId: string, weight: number, y: 0 | 1, stratumId?: string): WeightedUnit =>
  (stratumId === undefined ? { groupId, weight, y } : { groupId, weight, y, stratumId });
// One cluster = one groupId; `singles` gives every unit its own cluster.
const singles = (ys: readonly (0 | 1)[], prefix = "c"): WeightedUnit[] => ys.map((y, i) => u(prefix + i, 1, y));
const strat = (ys: readonly (0 | 1)[], prefix: string, stratumId: string): WeightedUnit[] =>
  ys.map((y, i) => u(prefix + i, 1, y, stratumId));
const cluster = (groupId: string, ys: readonly (0 | 1)[], weight = 1, stratumId?: string): WeightedUnit[] =>
  ys.map((y) => u(groupId, weight, y, stratumId));
const repeat = (count: number, y: 0 | 1): (0 | 1)[] => Array.from({ length: count }, () => y);

const SEED: BootstrapSeedInput = {
  cardDigest: "a".repeat(64), datasetManifestDigest: "b".repeat(64),
  runDigest: "c".repeat(64), stratumId: "overall",
};
// 0.975 normal quantile and the t quantiles the pinned df adjustment divides by.
const Z95 = 1.959963984540054;
const T975_DF1 = 12.7062047361747;
const T975_DF3 = 3.182446305284263;
const T975_DF5 = 2.570581835636314;
const ratioSquared = (t: number): number => (Z95 / t) ** 2;
// Independent binomial-tail oracle (no beta code shared with the implementation).
const pmfTail = (n: number, x: number, p: number, upper: boolean): number => {
  let pmf = Math.pow(1 - p, n), sum = 0;
  for (let k = 0; k <= n; k++) {
    if (upper ? k >= x : k <= x) sum += pmf;
    pmf *= ((n - k) / (k + 1)) * (p / (1 - p));
  }
  return sum;
};
const mulberry32From = (seedHex: string): (() => number) => {
  let state = parseInt(seedHex.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const stratumSeedHex = (stratumId: string): string => createHash("sha256").update(
  "engram.eval.bootstrap/v1:" + SEED.cardDigest + ":" + SEED.datasetManifestDigest + ":" + SEED.runDigest + ":" + stratumId,
  "utf8").digest("hex");
// The pinned bootstrap written from the brief, not imported: each stratum owns a
// stream, draws floor(u * C_h) of its unit-weight clusters, percentile ranks are
// floor(0.025 B) and ceil(0.975 B) - 1 with B = 10000.
const pinnedBootstrap = (strata: readonly { readonly id: string; readonly ys: readonly (0 | 1)[] }[]) => {
  const streams = strata.map((s) => ({ ys: s.ys, next: mulberry32From(stratumSeedHex(s.id)) }));
  const values: number[] = [];
  for (let b = 0; b < 10_000; b++) {
    let successes = 0, drawn = 0;
    for (const stream of streams) {
      for (let i = 0; i < stream.ys.length; i++) {
        successes += stream.ys[Math.floor(stream.next() * stream.ys.length)] as number;
        drawn += 1;
      }
    }
    values.push(successes / drawn);
  }
  values.sort((a, b) => a - b);
  return { low: values[250] as number, high: values[9749] as number };
};

describe("eval KG interval pins (EM-M2b1F)", () => {
  it("fallback_uses_success_or_failure_clusters_not_total", () => {
    // 11 success clusters and 1 failure cluster: 12 total, but min(11, 1) = 1 < 5 -> KG.
    expect(weightedProportionInterval(singles([...repeat(11, 1), 0]), SEED).interval.method).toBe("korn_graubard_95");
    // Mirror: 1 success cluster and 11 failure clusters -> KG as well.
    expect(weightedProportionInterval(singles([1, ...repeat(11, 0)]), SEED).interval.method).toBe("korn_graubard_95");
    // 6 success and 6 failure clusters: min = 6 >= 5 -> bootstrap.
    const balanced = singles([...repeat(6, 1), ...repeat(6, 0)]);
    expect(weightedProportionInterval(balanced, SEED).interval.method).toBe("design_bootstrap_95");
    // Exactly five success and four failure clusters: min = 4 < 5 -> KG.
    expect(weightedProportionInterval(singles([...repeat(5, 1), ...repeat(4, 0)]), SEED).interval.method)
      .toBe("korn_graubard_95");
    // Mixed clusters count on both sides: 4 mixed + 4 single-outcome = min(8, 8) -> bootstrap.
    const mixed = [...cluster("m0", [1, 0]), ...cluster("m1", [1, 0]), ...cluster("m2", [0, 1]), ...cluster("m3", [1, 0]),
      ...singles(repeat(4, 1), "s"), ...singles(repeat(4, 0), "f")];
    expect(weightedProportionInterval(mixed, SEED).interval.method).toBe("design_bootstrap_95");
    // A thin stratum (one cluster) forces KG even with 7 success and 6 failure clusters.
    const thin = [...strat(repeat(7, 1), "w", "wide"), ...strat(repeat(6, 0), "x", "wide"), ...cluster("thin", [1], 1, "thin")];
    expect(weightedProportionInterval(thin, SEED).interval.method).toBe("korn_graubard_95");
    // Same 13 clusters in one stratum: min(7, 6) >= 5 -> bootstrap.
    const flat = [...strat(repeat(7, 1), "w", "wide"), ...strat(repeat(6, 0), "x", "wide")];
    expect(weightedProportionInterval(flat, SEED).interval.method).toBe("design_bootstrap_95");
  });

  it("kg_design_effect_from_cluster_linearisation_with_df_adjustment", () => {
    // 6 single-unit clusters, y = 1 x5 then 0. p = 5/6, sum w = 6, C = 6, H = 1.
    // z_c = y_c - 5/6 (five at 1/6, one at -5/6), zbar = 0, sum z^2 = 30/36 = 5/6.
    // v = (6/5) * (5/6) / 36 = 1/36; design n = min(6, p(1-p)/v) = min(6, 5) = 5; df = 5.
    const six = weightedProportionInterval(singles([1, 1, 1, 1, 1, 0]), SEED);
    expect(six.estimate).toBe(5 / 6);
    expect(six.nEffKish).toBe(6);
    expect(six.nEffDesign).toBeCloseTo(Math.min(6, 5 * ratioSquared(T975_DF5)), 9);
    // The df adjustment is a real shrink: the bound is wider than CP at design n = 5.
    const undajusted = kornGraubardInterval(5 / 6, 5);
    expect(six.interval.low as number).toBeLessThan(undajusted.low as number);
    expect(six.interval.high as number).toBeGreaterThan(undajusted.high as number);
    expect(six.interval.low).toBe(kornGraubardInterval(5 / 6, six.nEffDesign as number).low);
    expect(six.interval.high).toBe(kornGraubardInterval(5 / 6, six.nEffDesign as number).high);
    // Unequal weights, C = 2, df = 1: z = 3(1 - 3/4) = 0.75 and 1(0 - 3/4) = -0.75.
    // v = (2/1) * (0.75^2 + 0.75^2) / 4^2 = 0.140625; design n = min(2, 0.1875/0.140625) = 4/3.
    const uneven = weightedProportionInterval([u("c1", 3, 1), u("c2", 1, 0)], SEED);
    expect(uneven.estimate).toBe(3 / 4);
    expect(uneven.nEffKish).toBeCloseTo(1.6, 12);
    expect(uneven.nEffDesign).toBeCloseTo(Math.min(2, (4 / 3) * ratioSquared(T975_DF1)), 9);
    // df = 1 costs the most: the interval is far wider than the 2-cluster point estimate suggests.
    expect(uneven.interval.low as number).toBeLessThan(0.01);
    expect(uneven.interval.high as number).toBeGreaterThan(0.99);
    // Equal weights on the same outcomes: v = (2/1) * 0.5 / 4 = 0.25, design n = min(2, 1) = 1.
    const even = weightedProportionInterval([u("c1", 1, 1), u("c2", 1, 0)], SEED);
    expect(even.nEffKish).toBe(2);
    expect(even.nEffDesign).toBeCloseTo(Math.min(2, 1 * ratioSquared(T975_DF1)), 9);
    expect(even.nEffDesign).not.toBeCloseTo(uneven.nEffDesign as number, 12);
  });

  it("boundary_p_zero_and_one_use_kish_and_exact_bounds", () => {
    // p = 1 over 3 clusters x 10 units: Kish n = 30, no df adjustment, upper bound exactly 1.
    const ones = Array.from({ length: 3 }, (_, g) => cluster("o" + g, repeat(10, 1))).flat();
    const allOne = weightedProportionInterval(ones, SEED);
    expect(allOne.estimate).toBe(1);
    expect(allOne.nEffKish).toBe(30);
    expect(allOne.nEffDesign).toBe(30);
    expect(allOne.interval.high).toBe(1);
    expect(allOne.interval.low as number).toBeCloseTo(Math.pow(0.025, 1 / 30), 10);
    const zeros = Array.from({ length: 3 }, (_, g) => cluster("z" + g, repeat(10, 0))).flat();
    const allZero = weightedProportionInterval(zeros, SEED);
    expect(allZero.estimate).toBe(0);
    expect(allZero.nEffDesign).toBe(30);
    expect(allZero.interval.low).toBe(0);
    expect(allZero.interval.high as number).toBeCloseTo(1 - Math.pow(0.025, 1 / 30), 10);
    // v = 0 with 0 < p < 1: four identical clusters keep the Kish n = 100, CP tails at (40, 100).
    const identical = Array.from({ length: 4 }, (_, g) => cluster("g" + g, [...repeat(10, 1), ...repeat(15, 0)])).flat();
    const flatVariance = weightedProportionInterval(identical, SEED);
    expect(flatVariance.estimate).toBe(0.4);
    expect(flatVariance.nEffKish).toBe(100);
    expect(flatVariance.nEffDesign).toBe(100);
    const low = flatVariance.interval.low as number, high = flatVariance.interval.high as number;
    expect(pmfTail(100, 40, low, true)).toBeCloseTo(0.025, 7);
    expect(pmfTail(100, 40, high, false)).toBeCloseTo(0.025, 7);
    // C = 1: one mixed cluster, Kish n = 4, no df adjustment, CP at (2, 4).
    const lone = weightedProportionInterval(cluster("only", [1, 1, 0, 0]), SEED);
    expect(lone.clusterCount).toBe(1);
    expect(lone.nEffDesign).toBe(4);
    expect(lone.interval.low as number).toBeCloseTo(0.067586, 6);
    expect(lone.interval.high as number).toBeCloseTo(0.932414, 6);
  });

  it("ess_outputs_kish_and_design", () => {
    // Kish on unequal weights: sum w = 10, sum w^2 = 30 -> 100/30; z = 0.2, -0.9, 0.3, 0.4.
    // sum z^2 = 1.1; v = (4/3) * 1.1 / 100; design n = min(4, 0.09/v) = 4 (capped by n); df = 3.
    const units = [u("g1", 2, 1), u("g2", 1, 0), u("g3", 3, 1), u("g4", 4, 1)];
    const kg = weightedProportionInterval(units, SEED);
    expect(kg.interval.method).toBe("korn_graubard_95");
    expect(kg.nEff).toBe(100 / 30);
    expect(kg.nEffKish).toBe(100 / 30);
    const designN = Math.min(4, (0.9 * 0.1) / (((4 / 3) * 1.1) / 100));
    expect(designN).toBe(4);
    expect(kg.nEffDesign).toBeCloseTo(Math.min(4, designN * ratioSquared(T975_DF3)), 9);
    // Bootstrap path: the design ESS is null, the Kish ESS is still published.
    const boot = weightedProportionInterval(singles([...repeat(6, 1), ...repeat(6, 0)]), SEED);
    expect(boot.interval.method).toBe("design_bootstrap_95");
    expect(boot.nEffDesign).toBeNull();
    expect(boot.nEffKish).toBe(12);
    expect(boot.nEff).toBe(12);
    // Zero-denominator rule: every ESS output is null on an empty sample.
    const empty = weightedProportionInterval([], SEED);
    expect([empty.nEff, empty.nEffKish, empty.nEffDesign]).toEqual([null, null, null]);
  });

  it("stratified_bootstrap_stream_and_percentiles_are_pinned", () => {
    // Two strata with different outcome mixes, 16 success and 6 failure clusters.
    const alphaYs = repeat(10, 1);
    const betaYs = repeat(6, 1).concat(repeat(6, 0));
    const units = [...strat(betaYs, "b", "beta"), ...strat(alphaYs, "a", "alpha")];
    const r = weightedProportionInterval(units, SEED);
    expect(r.interval.method).toBe("design_bootstrap_95");
    expect(r.clusterCount).toBe(22);
    expect(r.estimate).toBe(16 / 22);
    const expected = pinnedBootstrap([{ id: "alpha", ys: alphaYs }, { id: "beta", ys: betaYs }]);
    expect(r.interval.low).toBeCloseTo(expected.low, 12);
    expect(r.interval.high).toBeCloseTo(expected.high, 12);
    // Within each stratum the whole cluster set is redrawn, so a stratum never mixes with another:
    // one pooled stream over the same 22 clusters is a different design and another interval.
    const pooled = units.map((x) => ({ ...x, stratumId: "pooled" }));
    expect(weightedProportionInterval(pooled, SEED).interval).not.toEqual(r.interval);
    const pooledOracle = pinnedBootstrap([{ id: "alpha", ys: [...alphaYs, ...betaYs] }]);
    expect(pooledOracle.low).not.toBeCloseTo(expected.low, 6);
    expect(pooledOracle.high).not.toBeCloseTo(expected.high, 6);
    // Deterministic, and input order never moves a stream (strata and clusters sort by id).
    expect(weightedProportionInterval([...units].reverse(), SEED)).toEqual(r);
    // Unit-declared strata own the seed rule, so the caller stratum is not consulted here.
    expect(weightedProportionInterval(units, { ...SEED, stratumId: "other" })).toEqual(r);
  });

  it("kg_method_label_is_two_sided", () => {
    const r = weightedProportionInterval(singles([1, 1, 0]), SEED);
    expect(r.interval.method).toBe("korn_graubard_95");
    expect(r.interval.estimator).toBe("weighted");
    expect(r.interval.clustering).toBe("group_resampled");
    expect(r.interval.valid).toBe(true);
    expect(r.interval.low).not.toBeNull();
    expect(r.interval.high).not.toBeNull();
    // The label is a member of the closed interval-method union, so results validate.
    expect(INTERVAL_METHODS).toContain("korn_graubard_95");
    expect(() => validateBenchInterval({ estimator: "weighted", method: "korn_graubard_95",
      clustering: "group_resampled", valid: true, low: 0.1, high: 0.9 }, "$.iv")).not.toThrow();
    // Two-sided: a null upper bound is refused, unlike the one-sided CP label.
    expect(() => validateBenchInterval({ estimator: "weighted", method: "korn_graubard_95",
      clustering: "group_resampled", valid: true, low: 0.1, high: null }, "$.iv")).toThrow();
    expect(r.interval.method).not.toBe("clopper_pearson_95_one_sided");
  });
});
