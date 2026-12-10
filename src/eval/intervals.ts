// EM-M2b1/EM-M2b1F (SPEC section 8 interval rule; brief section 5): Horvitz-Thompson
// weighted proportions, a Korn-Graubard fallback below 5 success or failure clusters
// with the pinned design-effect estimator, and a seeded stratified duplicate-group
// cluster bootstrap with 10000 resamples. Pure: no clock, no random source.
import { createHash } from "node:crypto";
import type { BenchInterval } from "../bench-dossier/results-types.js";
import { betaQuantile, studentT95 } from "./intervals-beta.js";
import { designEffectN, kornGraubardRequired, type DesignCluster, type DesignStratum } from "./intervals-kg.js";

export { WILSON_Z_95, wilson95 } from "../bench-dossier/metrics-intervals.js";
export type { BenchInterval };

export interface WeightedUnit {
  readonly groupId: string; readonly weight: number; readonly y: 0 | 1; readonly stratumId?: string;
}
export interface BootstrapSeedInput {
  readonly cardDigest: string; readonly datasetManifestDigest: string; readonly runDigest: string; readonly stratumId: string;
}
export interface WeightedProportionResult {
  readonly estimate: number | null; readonly interval: BenchInterval; readonly n: number;
  readonly nEff: number | null; readonly nEffKish: number | null; readonly nEffDesign: number | null;
  readonly clusterCount: number;
}
export const BOOTSTRAP_RESAMPLES = 10_000;
const TAIL_95 = 0.025, UPPER_95 = 0.975;

const fail = (msg: string): never => { throw new RangeError(`INVALID_UNIT: ${msg}`); };

function unitSums(units: readonly WeightedUnit[]): { sumW: number; sumWy: number; sumW2: number } {
  if (!Array.isArray(units)) fail("units must be an array");
  let sumW = 0, sumWy = 0, sumW2 = 0;
  for (const unit of units) {
    if (!unit || typeof unit.groupId !== "string" || unit.groupId.trim() === "") fail("groupId must be a non-empty string");
    const stratumId = unit.stratumId;
    if (stratumId !== undefined && (typeof stratumId !== "string" || stratumId.trim() === "")) fail("stratumId must be non-empty");
    if (!Number.isFinite(unit.weight) || unit.weight <= 0) fail("weight must be finite and > 0"); if (unit.y !== 0 && unit.y !== 1) fail("y must be 0 or 1");
    sumW += unit.weight; sumWy += unit.weight * unit.y; sumW2 += unit.weight * unit.weight;
  }
  return { sumW, sumWy, sumW2 };
}

// Horvitz-Thompson weighted proportion p = sum(w*y) / sum(w), w = 1/pi.
// Null on an empty sample (zero-denominator rule, SPEC section 8).
export function htWeightedProportion(units: readonly WeightedUnit[]): number | null {
  const s = unitSums(units); return units.length === 0 ? null : s.sumWy / s.sumW;
}

// Kish effective sample size nEff = (sum w)^2 / sum(w^2).
export function effectiveSampleSize(units: readonly WeightedUnit[]): number | null {
  const s = unitSums(units); return units.length === 0 ? null : (s.sumW * s.sumW) / s.sumW2;
}

interface ClusterAcc { sumW: number; sumWy: number; hasSuccess: boolean; hasFailure: boolean }

// Duplicate-group clusters per stratum, strata and clusters sorted by id (code-unit
// order), so input order never moves a draw or a bound. Units are validated first.
function designStrata(units: readonly WeightedUnit[], defaultStratumId: string): DesignStratum[] {
  const byStratum = new Map<string, Map<string, ClusterAcc>>();
  for (const unit of units) {
    const stratumId = unit.stratumId ?? defaultStratumId;
    const clusters = byStratum.get(stratumId) ?? new Map<string, ClusterAcc>();
    const acc = clusters.get(unit.groupId) ?? { sumW: 0, sumWy: 0, hasSuccess: false, hasFailure: false };
    acc.sumW += unit.weight; acc.sumWy += unit.weight * unit.y;
    if (unit.y === 1) acc.hasSuccess = true; else acc.hasFailure = true;
    clusters.set(unit.groupId, acc); byStratum.set(stratumId, clusters);
  }
  return [...byStratum.keys()].sort().map((stratumId) => {
    const clusters = byStratum.get(stratumId) as Map<string, ClusterAcc>;
    return { stratumId, clusters: [...clusters.keys()].sort().map((id) => clusters.get(id) as ClusterAcc) };
  });
}

// v6 seed rule: sha256("engram.eval.bootstrap/v1:" + cardDigest + ":" +
// datasetManifestDigest + ":" + runDigest + ":" + stratumId), hex encoded.
export function bootstrapSeedHex(seed: BootstrapSeedInput): string {
  const fields = [seed?.cardDigest, seed?.datasetManifestDigest, seed?.runDigest, seed?.stratumId];
  if (fields.some((v) => typeof v !== "string" || v.trim() === "")) fail("seed fields must be non-empty strings");
  return createHash("sha256").update("engram.eval.bootstrap/v1:" + fields.join(":"), "utf8").digest("hex");
}

// mulberry32: 32-bit state from the first 8 seed hex chars. Math.imul and >>>
// make the stream bit-identical in every JS engine; no clock either.
function mulberry32(seedHexValue: string): () => number {
  let state = parseInt(seedHexValue.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Percentile bootstrap over whole duplicate groups, stratified: each stratum owns a
// stream (seed rule with its own stratum id, canonical order) and redraws its C_h
// clusters with replacement; a draw is floor(u * C_h). Bounds are ranks
// floor(0.025*B) and ceil(0.975*B) - 1 of the sorted replicates.
function bootstrapInterval(strata: readonly DesignStratum[], seed: BootstrapSeedInput): BenchInterval {
  const streams = strata.map((stratum) => ({
    clusters: stratum.clusters,
    next: mulberry32(bootstrapSeedHex({ ...seed, stratumId: stratum.stratumId })),
  }));
  const drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    let sumW = 0, sumWy = 0;
    for (const stream of streams) {
      for (let i = 0; i < stream.clusters.length; i++) {
        const cluster = stream.clusters[Math.floor(stream.next() * stream.clusters.length)] as DesignCluster;
        sumW += cluster.sumW; sumWy += cluster.sumWy;
      }
    }
    drawn.push(sumWy / sumW);
  }
  drawn.sort((a, b) => a - b);
  const low = drawn[Math.floor(TAIL_95 * BOOTSTRAP_RESAMPLES)] as number;
  const high = drawn[Math.ceil(UPPER_95 * BOOTSTRAP_RESAMPLES) - 1] as number;
  return { estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled", valid: true, low, high };
}

// Korn-Graubard fallback: two-sided Clopper-Pearson at the design effective n,
// with effective successes xEff = p * nEff (beta quantiles, alpha = 0.05).
// Two-sided since L21F, so the bounds carry the dedicated `korn_graubard_95`
// member of the closed method union; clustering stays grouped.
export function kornGraubardInterval(estimate: number, nEff: number): BenchInterval {
  if (!Number.isFinite(estimate) || estimate < 0 || estimate > 1) fail("estimate must be in [0, 1]");
  if (!Number.isFinite(nEff) || nEff <= 0) fail("nEff must be finite and > 0");
  const xEff = estimate * nEff;
  const low = xEff <= 0 ? 0 : betaQuantile(TAIL_95, xEff, nEff - xEff + 1);
  const high = xEff >= nEff ? 1 : betaQuantile(UPPER_95, xEff + 1, nEff - xEff);
  return { estimator: "weighted", method: "korn_graubard_95", clustering: "group_resampled",
    valid: true, low: Math.max(0, low), high: Math.min(1, high) };
}

// Headline weighted proportion with its interval: Korn-Graubard when fewer than 5
// success or failure clusters (or a thin stratum) demand it, seeded stratified
// group bootstrap otherwise. The seed is only consulted on the bootstrap path.
export function weightedProportionInterval(
  units: readonly WeightedUnit[], seed: BootstrapSeedInput,
): WeightedProportionResult {
  const s = unitSums(units);
  if (units.length === 0) {
    return { estimate: null, nEff: null, nEffKish: null, nEffDesign: null, n: 0, clusterCount: 0,
      interval: { estimator: "weighted", method: "none", clustering: "group_resampled", valid: false, low: null, high: null } };
  }
  const estimate = s.sumWy / s.sumW;
  const nEffKish = (s.sumW * s.sumW) / s.sumW2;
  const strata = designStrata(units, seed.stratumId);
  const clusterCount = strata.reduce((acc, stratum) => acc + stratum.clusters.length, 0);
  const kornGraubard = kornGraubardRequired(strata);
  const df = Math.max(1, clusterCount - strata.length);
  const designN = kornGraubard
    ? designEffectN({ estimate, n: units.length, df, tQuantile95: studentT95(df), strata })
    : null;
  const nEffDesign = kornGraubard ? designN ?? nEffKish : null;
  const interval = kornGraubard
    ? kornGraubardInterval(estimate, nEffDesign as number)
    : bootstrapInterval(strata, seed);
  return { estimate, interval, n: units.length, nEff: nEffKish, nEffKish, nEffDesign, clusterCount };
}
