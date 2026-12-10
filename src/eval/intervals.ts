// EM-M2b1 (SPEC section 8 interval rule; v6 metrics block): Horvitz-Thompson
// weighted proportions, Korn-Graubard fallback below 5 clusters, and a seeded
// duplicate-group cluster bootstrap with 10000 resamples. Pure: no clock.
import { createHash } from "node:crypto";
import type { BenchInterval } from "../bench-dossier/results-types.js";

export { WILSON_Z_95, wilson95 } from "../bench-dossier/metrics-intervals.js";
export type { BenchInterval };

export interface WeightedUnit { readonly groupId: string; readonly weight: number; readonly y: 0 | 1 }
export interface BootstrapSeedInput {
  readonly cardDigest: string; readonly datasetManifestDigest: string; readonly runDigest: string; readonly stratumId: string;
}
export interface WeightedProportionResult {
  readonly estimate: number | null; readonly interval: BenchInterval; readonly n: number;
  readonly nEff: number | null; readonly clusterCount: number;
}
export const BOOTSTRAP_RESAMPLES = 10_000, MIN_CLUSTERS_FOR_BOOTSTRAP = 5;
const TAIL_95 = 0.025, UPPER_95 = 0.975;

const fail = (msg: string): never => { throw new RangeError(`INVALID_UNIT: ${msg}`); };

function unitSums(units: readonly WeightedUnit[]): { sumW: number; sumWy: number; sumW2: number } {
  if (!Array.isArray(units)) fail("units must be an array");
  let sumW = 0, sumWy = 0, sumW2 = 0;
  for (const unit of units) {
    if (!unit || typeof unit.groupId !== "string" || unit.groupId.trim() === "") fail("groupId must be a non-empty string");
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

interface GroupSum { readonly sumW: number; readonly sumWy: number }

// Duplicate groups sorted by groupId (code-unit order), so input order never
// moves the bootstrap stream. Units are validated by unitSums before this runs.
function groupSums(units: readonly WeightedUnit[]): GroupSum[] {
  const byId = new Map<string, { sumW: number; sumWy: number }>();
  for (const unit of units) {
    const g = byId.get(unit.groupId) ?? { sumW: 0, sumWy: 0 };
    g.sumW += unit.weight; g.sumWy += unit.weight * unit.y; byId.set(unit.groupId, g);
  }
  return [...byId.keys()].sort().map((id) => byId.get(id) as { sumW: number; sumWy: number });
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

// Percentile bootstrap over whole duplicate groups: each replicate redraws
// clusterCount groups with replacement and recomputes the HT proportion.
// Bounds are ranks floor(0.025*B) and ceil(0.975*B)-1 of the sorted replicates.
function bootstrapInterval(groups: readonly GroupSum[], seedHexValue: string): BenchInterval {
  const next = mulberry32(seedHexValue);
  const drawn: number[] = [];
  for (let b = 0; b < BOOTSTRAP_RESAMPLES; b++) {
    let sumW = 0, sumWy = 0;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[Math.floor(next() * groups.length)] as GroupSum;
      sumW += g.sumW; sumWy += g.sumWy;
    }
    drawn.push(sumWy / sumW);
  }
  drawn.sort((a, b) => a - b);
  const low = drawn[Math.floor(TAIL_95 * BOOTSTRAP_RESAMPLES)] as number;
  const high = drawn[Math.ceil(UPPER_95 * BOOTSTRAP_RESAMPLES) - 1] as number;
  return { estimator: "weighted", method: "design_bootstrap_95", clustering: "group_resampled", valid: true, low, high };
}

const LANCZOS = [0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.3234287776531,
  -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
function lgamma(x: number): number {
  let a = LANCZOS[0] as number;
  for (let i = 1; i < LANCZOS.length; i++) a += (LANCZOS[i] as number) / (x + i - 1);
  const t = x + 6.5;
  return 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(t) - t + Math.log(a);
}
function betaContinuedFraction(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  let c = 1, h = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(h) < tiny) h = tiny;
  let d = 1 / h; h = d;
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
    let dd = 1 + aa * d; if (Math.abs(dd) < tiny) dd = tiny;
    let cc = 1 + aa / c; if (Math.abs(cc) < tiny) cc = tiny;
    d = 1 / dd; c = cc; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
    dd = 1 + aa * d; if (Math.abs(dd) < tiny) dd = tiny;
    cc = 1 + aa / c; if (Math.abs(cc) < tiny) cc = tiny;
    d = 1 / dd; c = cc;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 3e-16) break;
  }
  return h;
}
function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betaContinuedFraction(a, b, x)) / a : 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}
function betaQuantile(p: number, a: number, b: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2; if (regularizedBeta(mid, a, b) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// Korn-Graubard fallback: two-sided Clopper-Pearson at the Kish effective n,
// with effective successes xEff = p * nEff (beta quantiles, alpha = 0.05).
// BenchInterval's closed method union has no two-sided CP member, so the
// bounds ride on the existing CP method string; clustering stays grouped.
export function kornGraubardInterval(estimate: number, nEff: number): BenchInterval {
  if (!Number.isFinite(estimate) || estimate < 0 || estimate > 1) fail("estimate must be in [0, 1]");
  if (!Number.isFinite(nEff) || nEff <= 0) fail("nEff must be finite and > 0");
  const xEff = estimate * nEff;
  const low = xEff <= 0 ? 0 : betaQuantile(TAIL_95, xEff, nEff - xEff + 1);
  const high = xEff >= nEff ? 1 : betaQuantile(UPPER_95, xEff + 1, nEff - xEff);
  return { estimator: "weighted", method: "clopper_pearson_95_one_sided", clustering: "group_resampled",
    valid: true, low: Math.max(0, low), high: Math.min(1, high) };
}

// Headline weighted proportion with its interval: Korn-Graubard below 5
// duplicate-group clusters, seeded group bootstrap at 5 or more. The seed is
// only consulted on the bootstrap path.
export function weightedProportionInterval(
  units: readonly WeightedUnit[], seed: BootstrapSeedInput,
): WeightedProportionResult {
  const s = unitSums(units);
  if (units.length === 0) {
    return { estimate: null, nEff: null, n: 0, clusterCount: 0, interval: { estimator: "weighted",
      method: "none", clustering: "group_resampled", valid: false, low: null, high: null } };
  }
  const estimate = s.sumWy / s.sumW;
  const nEff = (s.sumW * s.sumW) / s.sumW2;
  const groups = groupSums(units);
  const interval = groups.length < MIN_CLUSTERS_FOR_BOOTSTRAP
    ? kornGraubardInterval(estimate, nEff)
    : bootstrapInterval(groups, bootstrapSeedHex(seed));
  return { estimate, interval, n: units.length, nEff, clusterCount: groups.length };
}
