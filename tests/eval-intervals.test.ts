// EM-M2b1 RED->GREEN (SPEC section 8 interval rule; v6 metrics block):
// Horvitz-Thompson weighted proportion, Korn-Graubard fallback below 5 clusters,
// seeded duplicate-group cluster bootstrap (10000 resamples). Pure only.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { wilson95 } from "../src/bench-dossier/metrics-intervals.js";
import {
  bootstrapSeedHex, effectiveSampleSize, htWeightedProportion, weightedProportionInterval,
  type BootstrapSeedInput, type WeightedUnit,
} from "../src/eval/intervals.js";

const u = (groupId: string, weight: number, y: 0 | 1): WeightedUnit => ({ groupId, weight, y });
const SEED: BootstrapSeedInput = {
  cardDigest: "a".repeat(64), datasetManifestDigest: "b".repeat(64),
  runDigest: "c".repeat(64), stratumId: "overall",
};
// Independent binomial-tail oracles (no beta code shared with the implementation).
const pmfTail = (n: number, x: number, p: number, upper: boolean): number => {
  let pmf = Math.pow(1 - p, n), sum = 0;
  for (let k = 0; k <= n; k++) {
    if (upper ? k >= x : k <= x) sum += pmf;
    pmf *= ((n - k) / (k + 1)) * (p / (1 - p));
  }
  return sum;
};

describe("eval weighted intervals (EM-M2b1, SPEC section 8)", () => {
  it("ht_proportion_matches_hand_literal", () => {
    // Hand: sum(w*y) = 2*1 + 1*0 + 3*1 + 4*1 = 9; sum(w) = 10; p = 9/10.
    // Hand: nEff = 10^2 / (2^2 + 1^2 + 3^2 + 4^2) = 100/30.
    const units = [u("g1", 2, 1), u("g2", 1, 0), u("g3", 3, 1), u("g4", 4, 1)];
    expect(htWeightedProportion(units)).toBe(0.9);
    expect(effectiveSampleSize(units)).toBe(100 / 30);
    expect(htWeightedProportion([])).toBeNull();
    expect(effectiveSampleSize([])).toBeNull();
    expect(() => htWeightedProportion([u("g1", 0, 1)])).toThrow(RangeError);
    expect(() => htWeightedProportion([u("g1", -1, 1)])).toThrow(RangeError);
    expect(() => htWeightedProportion([u("g1", Number.NaN, 1)])).toThrow(RangeError);
    expect(() => htWeightedProportion([u("g1", Number.POSITIVE_INFINITY, 1)])).toThrow(RangeError);
    expect(() => htWeightedProportion([u("g1", 1, 2 as unknown as 0 | 1)])).toThrow(RangeError);
    expect(() => htWeightedProportion([u("  ", 1, 1)])).toThrow(RangeError);
    expect(() => htWeightedProportion([u("", 1, 1)])).toThrow(RangeError);
  });

  it("group_id_cannot_span_strata_in_unit_sums", () => {
    const spanning: WeightedUnit[] = [
      { groupId: "shared", weight: 1, y: 1, stratumId: "alpha" },
      { groupId: "shared", weight: 1, y: 0, stratumId: "beta" },
    ];
    expect(() => htWeightedProportion(spanning))
      .toThrow(/groupId shared cannot span multiple strata/);
    expect(() => effectiveSampleSize(spanning)).toThrow(RangeError);
    const distinct: WeightedUnit[] = [
      { groupId: "a1", weight: 1, y: 1, stratumId: "alpha" },
      { groupId: "b1", weight: 1, y: 0, stratumId: "beta" },
    ];
    expect(htWeightedProportion(distinct)).toBe(0.5);
    expect(effectiveSampleSize(distinct)).toBe(2);
  });

  it("unit_must_be_plain_object_with_own_required_properties", () => {
    const inherited = Object.create({ groupId: "g", weight: 1, y: 1 });
    expect(() => htWeightedProportion([inherited])).toThrow(RangeError);
    expect(() => effectiveSampleSize([inherited])).toThrow(RangeError);
    const inheritedY = Object.create({ y: 1 });
    inheritedY.groupId = "g";
    inheritedY.weight = 1;
    expect(() => htWeightedProportion([inheritedY])).toThrow(RangeError);
    const inheritedStratum = Object.create({ stratumId: "alpha" });
    inheritedStratum.groupId = "g";
    inheritedStratum.weight = 1;
    inheritedStratum.y = 1;
    expect(() => htWeightedProportion([inheritedStratum])).toThrow(RangeError);
    const missingY = { groupId: "g", weight: 1 };
    expect(() => htWeightedProportion([missingY as unknown as WeightedUnit])).toThrow(RangeError);
    const missingWeight = { groupId: "g", y: 1 };
    expect(() => htWeightedProportion([missingWeight as unknown as WeightedUnit])).toThrow(RangeError);
    const missingGroup = { weight: 1, y: 1 };
    expect(() => htWeightedProportion([missingGroup as unknown as WeightedUnit])).toThrow(RangeError);
    class FakeUnit {
      readonly groupId: string = "g";
      readonly weight: number = 1;
      readonly y: 0 | 1 = 1;
    }
    const fake = new FakeUnit();
    expect(() => htWeightedProportion([fake])).toThrow(RangeError);
    const plain: WeightedUnit = { groupId: "g", weight: 1, y: 1 };
    expect(htWeightedProportion([plain])).toBe(1);
    const plainStratum: WeightedUnit = { groupId: "g", weight: 2, y: 0, stratumId: "alpha" };
    expect(htWeightedProportion([plainStratum])).toBe(0);
    expect(effectiveSampleSize([plain])).toBe(1);
  });

  it("korn_graubard_fallback_below_five_clusters", () => {
    // 4 duplicate groups, 25 units each, all weights 1, 40 successes of 100.
    const kg = Array.from({ length: 4 }, (_, g) =>
      Array.from({ length: 25 }, (_, i) => u("cg" + g, 1, i < 10 ? 1 : 0))).flat();
    const r = weightedProportionInterval(kg, SEED);
    expect(r.estimate).toBe(0.4);
    expect(r.n).toBe(100);
    expect(r.nEff).toBe(100);
    expect(r.clusterCount).toBe(4);
    expect(r.interval.estimator).toBe("weighted");
    expect(r.interval.method).toBe("korn_graubard_95");
    expect(r.interval.clustering).toBe("group_resampled");
    expect(r.interval.valid).toBe(true);
    expect(r.interval.low).not.toBeNull();
    expect(r.interval.high).not.toBeNull();
    const low = r.interval.low as number, high = r.interval.high as number;
    expect(low).toBeLessThan(0.4);
    expect(high).toBeGreaterThan(0.4);
    // Clopper-Pearson defining tails at effective n = 100, x = 40 (independent oracle).
    expect(pmfTail(100, 40, low, true)).toBeCloseTo(0.025, 7);
    expect(pmfTail(100, 40, high, false)).toBeCloseTo(0.025, 7);
    // Unequal weights below 5 clusters: hand p = 9/11, hand nEff = 11^2/(4+1+9+16+1) = 121/31.
    const wu = [u("a", 2, 1), u("a", 1, 0), u("b", 3, 1), u("c", 4, 1), u("d", 1, 0)];
    const wr = weightedProportionInterval(wu, SEED);
    expect(wr.estimate).toBe(9 / 11);
    expect(wr.nEff).toBe(121 / 31);
    expect(wr.clusterCount).toBe(4);
    expect(wr.interval.method).toBe("korn_graubard_95");
    expect(wr.interval.valid).toBe(true);
    expect(wr.interval.low as number).toBeLessThan(9 / 11);
    expect(wr.interval.high as number).toBeGreaterThan(9 / 11);
    // Boundaries at effective n = 30: Beta(30,1) and Beta(1,30) closed forms.
    const ones = Array.from({ length: 3 }, (_, g) =>
      Array.from({ length: 10 }, () => u("o" + g, 1, 1 as const))).flat();
    const or = weightedProportionInterval(ones, SEED);
    expect(or.estimate).toBe(1);
    expect(or.interval.high).toBe(1);
    expect(or.interval.low as number).toBeCloseTo(Math.pow(0.025, 1 / 30), 10);
    const zeros = ones.map((x) => ({ ...x, y: 0 as const }));
    const zr = weightedProportionInterval(zeros, SEED);
    expect(zr.estimate).toBe(0);
    expect(zr.interval.low).toBe(0);
    expect(zr.interval.high as number).toBeCloseTo(1 - Math.pow(0.025, 1 / 30), 10);
    // Outcome-side criterion (L21F clause 1): 5 success + 5 failure clusters leave the fallback.
    const balanced = Array.from({ length: 10 }, (_, i) => u("f" + i, 1, i < 5 ? 1 : 0));
    expect(weightedProportionInterval(balanced, SEED).interval.method).toBe("design_bootstrap_95");
    // 11 success clusters and 1 failure cluster stay on the fallback (min = 1 < 5).
    const skewed = Array.from({ length: 12 }, (_, i) => u("f" + i, 1, i < 11 ? 1 : 0));
    expect(weightedProportionInterval(skewed, SEED).interval.method).toBe("korn_graubard_95");
    // Empty input: zero-denominator null rule, invalid interval.
    const empty = weightedProportionInterval([], SEED);
    expect(empty.estimate).toBeNull();
    expect(empty.nEff).toBeNull();
    expect(empty.interval).toEqual({ estimator: "weighted", method: "none",
      clustering: "group_resampled", valid: false, low: null, high: null });
  });

  it("bootstrap_is_bit_reproducible_from_seed_rule", () => {
    // Seed preimage recomputed independently from the v6 rule string.
    const preimage = "engram.eval.bootstrap/v1:" + "a".repeat(64) + ":" + "b".repeat(64)
      + ":" + "c".repeat(64) + ":overall";
    const expectedSeed = createHash("sha256").update(preimage, "utf8").digest("hex");
    expect(expectedSeed).toBe("44112e2828d290fe365ac8b6334250b75cdea77f00bf109a664e0c8a501b81fa");
    expect(bootstrapSeedHex(SEED)).toBe(expectedSeed);
    expect(bootstrapSeedHex({ ...SEED, runDigest: "d".repeat(64) })).not.toBe(expectedSeed);
    // 8 groups; hand: sum(w) = 19, sum(w*y) = 8, sum(w^2) = 33.
    // g7 and g8 keep 5 success and 5 failure clusters, so the bootstrap path applies (L21F).
    const units = [
      u("g1", 1, 1), u("g1", 2, 0), u("g2", 1, 1), u("g2", 1, 1), u("g3", 3, 0),
      u("g4", 1, 1), u("g4", 1, 0), u("g4", 2, 1), u("g5", 2, 0), u("g5", 2, 0), u("g6", 1, 1),
      u("g7", 1, 1), u("g8", 1, 0),
    ];
    const first = weightedProportionInterval(units, SEED);
    const second = weightedProportionInterval(units, SEED);
    expect(second).toEqual(first);
    expect(first.estimate).toBe(8 / 19);
    expect(first.n).toBe(13);
    expect(first.nEff).toBe(361 / 33);
    expect(first.clusterCount).toBe(8);
    expect(first.interval.method).toBe("design_bootstrap_95");
    expect(first.interval.clustering).toBe("group_resampled");
    expect(first.interval.valid).toBe(true);
    // Golden bounds pin the PRNG stream, group order and percentile indices.
    expect(first.interval.low).toBe(0.15);
    expect(first.interval.high).toBe(0.7368421052631579);
    // A different stratum in the seed rule moves the interval.
    const other = weightedProportionInterval(units, { ...SEED, stratumId: "other" });
    expect(other.interval.high).toBe(0.75);
    expect(other.interval.high).not.toBe(first.interval.high);
    // Input order does not move the result (groups are sorted by groupId).
    expect(weightedProportionInterval([...units].reverse(), SEED)).toEqual(first);
  });

  it("bootstrap_resamples_whole_duplicate_groups", () => {
    // One duplicate group of 10 successes, 4 singleton successes and 5 singleton failures;
    // p = 14/19 and the outcome-side criterion (5/5 clusters) keeps the bootstrap path.
    const grouped = [
      ...Array.from({ length: 10 }, () => u("dup", 1, 1)),
      ...["s1", "s2", "s3", "s4"].map((g) => u(g, 1, 1)),
      ...["f1", "f2", "f3", "f4", "f5"].map((g) => u(g, 1, 0)),
    ];
    const r = weightedProportionInterval(grouped, SEED);
    expect(r.estimate).toBe(14 / 19);
    expect(r.clusterCount).toBe(10);
    // Whole-group draws can miss "dup" entirely in ~35% of replicates, so the lower
    // tail widens far past what unit-level resampling of the same units can reach.
    expect(r.interval.low).toBe(0.2);
    expect(r.interval.high).toBe(0.9285714285714286);
    expect(r.interval.valid).toBe(true);
    // Same units with every unit its own group: a different, narrower interval.
    const singletons = grouped.map((x, i) => ({ ...x, groupId: "d" + i }));
    const sr = weightedProportionInterval(singletons, SEED);
    expect(sr.clusterCount).toBe(19);
    expect(sr.interval.low).toBe(0.5263157894736842);
    expect(sr.interval.high).toBe(0.8947368421052632);
    expect(sr.interval.low).not.toBe(r.interval.low);
  });

  it("self_weighted_srs_equals_unweighted", () => {
    // 16 singleton groups, common weight 2.5, 8 successes: HT must reduce to 8/16.
    const units = Array.from({ length: 16 }, (_, i) => u("u" + i, 2.5, i < 8 ? 1 : 0));
    expect(htWeightedProportion(units)).toBe(0.5);
    expect(effectiveSampleSize(units)).toBe(16);
    const w = wilson95(8, 16);
    expect(w.valid).toBe(true);
    expect(htWeightedProportion(units)).toBeGreaterThan(w.low as number);
    expect(htWeightedProportion(units)).toBeLessThan(w.high as number);
    const r = weightedProportionInterval(units, SEED);
    expect(r.estimate).toBe(0.5);
    expect(r.nEff).toBe(16);
    expect(r.interval.method).toBe("design_bootstrap_95");
    expect(r.interval.low).toBe(0.25);
    expect(r.interval.high).toBe(0.75);
    // Common weight 1 is the same self-weighted design: identical estimate and interval.
    const unit1 = units.map((x) => ({ ...x, weight: 1 }));
    expect(weightedProportionInterval(unit1, SEED).interval).toEqual(r.interval);
  });
});
