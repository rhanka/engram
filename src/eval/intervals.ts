// EM-M2b1/EM-M2b1F (SPEC section 8 interval rule; brief section 5): Horvitz-Thompson
// weighted proportions, a Korn-Graubard fallback below 5 success or failure clusters
// with the pinned design-effect estimator, and a seeded stratified duplicate-group
// cluster bootstrap with 10000 resamples. Pure: no clock, no random source.
import type { BenchInterval } from "../bench-dossier/results-types.js";
import { betaQuantile, studentT95 } from "./intervals-beta.js";
import {
  bootstrapInterval,
  bootstrapSeedHex,
  BOOTSTRAP_RESAMPLES,
  type BootstrapSeedInput,
} from "./intervals-bootstrap.js";
import {
  designStrata,
  effectiveSampleSize,
  htWeightedProportion,
  unitSums,
  type WeightedUnit,
} from "./intervals-design.js";
import { assertClustersNested, designEffectN, kornGraubardRequired } from "./intervals-kg.js";

export { WILSON_Z_95, wilson95 } from "../bench-dossier/metrics-intervals.js";
export type { BenchInterval };
export { BOOTSTRAP_RESAMPLES, bootstrapSeedHex };
export type { BootstrapSeedInput, WeightedUnit };
export { effectiveSampleSize, htWeightedProportion };
export { assertClustersNested };

export interface WeightedProportionResult {
  readonly estimate: number | null;
  readonly interval: BenchInterval;
  readonly n: number;
  readonly nEff: number | null;
  readonly nEffKish: number | null;
  readonly nEffDesign: number | null;
  readonly clusterCount: number;
}

const TAIL_95 = 0.025;
const UPPER_95 = 0.975;

const fail = (msg: string): never => {
  throw new RangeError(`INVALID_UNIT: ${msg}`);
};

// Korn-Graubard fallback: two-sided Clopper-Pearson at the design effective n,
// with effective successes xEff = p * nEff (beta quantiles, alpha = 0.05).
// Two-sided since L21F, so the bounds carry the dedicated `korn_graubard_95`
// member of the closed method union; clustering stays grouped.
export function kornGraubardInterval(estimate: number, nEff: number): BenchInterval {
  if (!Number.isFinite(estimate) || estimate < 0 || estimate > 1) {
    fail("estimate must be in [0, 1]");
  }
  if (!Number.isFinite(nEff) || nEff <= 0) {
    fail("nEff must be finite and > 0");
  }
  const xEff = estimate * nEff;
  const low = xEff <= 0 ? 0 : betaQuantile(TAIL_95, xEff, nEff - xEff + 1);
  const high = xEff >= nEff ? 1 : betaQuantile(UPPER_95, xEff + 1, nEff - xEff);
  const interval: BenchInterval = {
    estimator: "weighted",
    method: "korn_graubard_95",
    clustering: "group_resampled",
    valid: true,
    low: Math.max(0, low),
    high: Math.min(1, high),
  };
  return Object.freeze(interval);
}

// Headline weighted proportion with its interval: Korn-Graubard when fewer than 5
// success or failure clusters (or a thin stratum) demand it, seeded stratified
// group bootstrap otherwise. The seed stratumId is the default stratum for units
// that omit stratumId (refused when empty then); the seed digests are consulted
// only on the bootstrap path.
export function weightedProportionInterval(
  units: readonly WeightedUnit[],
  seed: BootstrapSeedInput,
): WeightedProportionResult {
  const s = unitSums(units);
  if (units.length === 0) {
    const interval: BenchInterval = {
      estimator: "weighted",
      method: "none",
      clustering: "group_resampled",
      valid: false,
      low: null,
      high: null,
    };
    const result: WeightedProportionResult = {
      estimate: null,
      interval: Object.freeze(interval),
      n: 0,
      nEff: null,
      nEffKish: null,
      nEffDesign: null,
      clusterCount: 0,
    };
    return Object.freeze(result);
  }
  const estimate = s.sumWy / s.sumW;
  const nEffKish = (s.sumW * s.sumW) / s.sumW2;
  const defaultStratumId = seed?.stratumId as string;
  const strata = designStrata(units, defaultStratumId);
  const clusterCount = strata.reduce((acc, stratum) => acc + stratum.clusters.length, 0);
  const kornGraubard = kornGraubardRequired(strata);
  const df = Math.max(1, clusterCount - strata.length);
  let designN: number | null = null;
  if (kornGraubard) {
    // n is the raw unit count here, not the Kish n (design note D-GRP).
    designN = designEffectN({
      estimate,
      n: units.length,
      df,
      tQuantile95: studentT95(df),
      strata,
    });
  }
  const nEffDesign = kornGraubard ? designN ?? nEffKish : null;
  let interval: BenchInterval;
  if (kornGraubard) {
    interval = kornGraubardInterval(estimate, nEffDesign as number);
  }
  else {
    interval = bootstrapInterval(strata, seed);
  }
  const result: WeightedProportionResult = {
    estimate,
    interval,
    n: units.length,
    nEff: nEffKish,
    nEffKish,
    nEffDesign,
    clusterCount,
  };
  return Object.freeze(result);
}
