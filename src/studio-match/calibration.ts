/**
 * @module
 * Calibration refuses identity groups that span the fit and holdout sets with
 * `split_overlap` to prevent leakage. Assign each identity group entirely to
 * one side of `holdoutFrom` before calling `calibrateScores`.
 */
import { assessWith, type AlignmentEvidence, type AlignmentProof, type Withheld } from "./evidence.js";
import { list, record, requireInput, text, unit } from "./e2-validation.js";
import { fitIsotonic } from "./isotonic.js";

export type { AlignmentEvidence, AlignmentProof, EvidenceBand, Withheld } from "./evidence.js";

export interface ReviewedScore {
  /** Shared by all examples connected by an identity, including across inventories. */
  group: string;
  time: number;
  score: number;
  /** Only adjudicated outcomes; deferrals are excluded before fitting. */
  matched: boolean;
}

export interface CalibrationPolicy {
  holdoutFrom: number;
  minFit: number;
  minHoldout: number;
  minBandCount: number;
  maxBrier: number;
  maxBandError: number;
  floor: number;
  support: number;
  margin: number;
  drift: boolean;
}

const bands = ["Unknown", "Tentative", "Supported"] as const;

interface ReliabilityBin {
  band: typeof bands[number];
  count: number;
  meanProbability: number | null;
  matchRate: number | null;
}

export interface Reliability {
  count: number;
  brier: number;
  curve: ReliabilityBin[];
}

export interface Calibration {
  withheld: Withheld | null;
  reliability: Reliability | null;
  assess(score: number | null, input: AlignmentProof): AlignmentEvidence;
}

function positiveCount(n: number) {
  return Number.isSafeInteger(n) && n > 0;
}

function validatePolicy(policy: CalibrationPolicy) {
  requireInput(record(policy), "invalid_calibration_policy");
  const { floor, support, margin, minFit, minHoldout, minBandCount, maxBrier, maxBandError, holdoutFrom, drift } = policy;
  requireInput(unit(floor) && unit(support) && floor < support && unit(margin), "invalid_calibration_policy");
  requireInput(positiveCount(minFit) && positiveCount(minHoldout) && positiveCount(minBandCount), "invalid_calibration_policy");
  requireInput(unit(maxBrier) && unit(maxBandError), "invalid_calibration_policy");
  requireInput(Number.isFinite(holdoutFrom) && typeof drift === "boolean", "invalid_calibration_policy");
}

function reliability(data: readonly ReviewedScore[], predict: (score: number) => number, policy: CalibrationPolicy): Reliability {
  const totals = bands.map(() => ({ count: 0, probability: 0, hits: 0 }));
  let error = 0;
  for (const { score, matched } of data) {
    const p = predict(score);
    const bin = totals[p < policy.floor ? 0 : p < policy.support ? 1 : 2]!;
    bin.count++;
    bin.probability += p;
    bin.hits += Number(matched);
    error += (p - Number(matched)) ** 2;
  }
  return {
    count: data.length, brier: error / data.length,
    curve: totals.map(({ count, probability, hits }, i) => ({
      band: bands[i]!, count, meanProbability: count ? probability / count : null, matchRate: count ? hits / count : null,
    })),
  };
}

function hasBothOutcomes(data: readonly ReviewedScore[]) {
  return data.some(row => row.matched) && data.some(row => !row.matched);
}

/** Fit and qualify one source family and one candidate kind at a time. */
export function calibrateScores(data: readonly ReviewedScore[], policy: CalibrationPolicy): Calibration {
  validatePolicy(policy);
  requireInput(list(data), "invalid_review");
  const fit: ReviewedScore[] = [], heldOut: ReviewedScore[] = [];
  const groups = new Map<string, boolean>();
  for (const row of data) {
    requireInput(record(row), "invalid_review");
    requireInput(text(row.group) && Number.isFinite(row.time) && Number.isFinite(row.score)
      && typeof row.matched === "boolean", "invalid_review");
    const test = row.time >= policy.holdoutFrom;
    const prior = groups.get(row.group);
    requireInput(prior === undefined || prior === test, "split_overlap");
    groups.set(row.group, test);
    (test ? heldOut : fit).push(row);
  }

  const thresholds = { floor: policy.floor, support: policy.support, margin: policy.margin };
  let predict: ((score: number) => number) | null = null;
  let report: Reliability | null = null;
  let withheld: Withheld | null = "insufficient_data";
  if (fit.length >= policy.minFit && heldOut.length >= policy.minHoldout && hasBothOutcomes(fit) && hasBothOutcomes(heldOut)) {
    predict = fitIsotonic(fit);
    heldOut.sort((a, b) => a.score - b.score || Number(a.matched) - Number(b.matched));
    report = reliability(heldOut, predict, policy);
    if (report.curve.every(bin => bin.count >= policy.minBandCount)) {
      const passes = report.brier <= policy.maxBrier && report.curve.every(bin =>
        Math.abs(bin.matchRate! - bin.meanProbability!) <= policy.maxBandError);
      withheld = passes ? null : "reliability";
    }
  }
  if (policy.drift) withheld = "drift";
  const qualified = withheld === null ? predict : null;
  return { withheld, reliability: report, assess: (score, input) => assessWith(score, input, qualified, withheld, thresholds) };
}
