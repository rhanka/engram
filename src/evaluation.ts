import { betaQuantile } from "./eval/intervals-beta.js";
import { BOOTSTRAP_RESAMPLES, mulberry32 } from "./eval/bootstrap-random.js";

export interface Counts { readonly tp: number; readonly fp: number; readonly fn: number }
export type Interval = readonly [low: number, high: number];
type Metric = "precision" | "recall" | "f1";
export type Scores = Record<Metric, number | null>;
export interface Comparison {
  point: number | null;
  ci: Interval | null;
  diff: number | null;
  diffCi: Interval | null;
}
export type PairedScores = Record<Metric, Comparison>;
export interface ScoreOptions {
  readonly zeroDenominator?: 0 | null;
}
export interface BootstrapOptions extends ScoreOptions {
  readonly repetitions?: number;
  readonly next?: () => number;
  readonly percentile?: "sampleSize" | "sampleSizeMinusOne";
}

// Cap the Lanczos and continued-fraction calculation before large trial counts
// cause substantial cancellation or exceed its convergence budget.
const MAX_CLOPPER_PEARSON_TRIALS = 1_000_000;

const countKeys = ["tp", "fp", "fn"] as const;
function validateCounts(counts: Counts): void {
  for (const key of countKeys) {
    if (!Number.isSafeInteger(counts[key]) || counts[key] < 0) {
      throw new RangeError(`${key} must be a nonnegative safe integer`);
    }
  }
}

function validateZeroDenominator(value: 0 | null): void {
  if (value !== 0 && value !== null) throw new RangeError("zeroDenominator must be 0 or null");
}

function ratios({ tp, fp, fn }: Counts, zero: 0 | null): Scores {
  const precision = tp + fp === 0 ? zero : tp / (tp + fp);
  const recall = tp + fn === 0 ? zero : tp / (tp + fn);
  // The harmonic mean preserves the fixture's floating-point operation order.
  const f1 = tp > 0 ? 2 * precision! * recall! / (precision! + recall!) : fp + fn > 0 ? 0 : zero;
  return { precision, recall, f1 };
}

/** Precision tp/(tp+fp), recall tp/(tp+fn), and harmonic-mean F1. Empty ratios use null or 0. */
export function scores(counts: Counts, { zeroDenominator = null }: ScoreOptions = {}): Scores {
  validateZeroDenominator(zeroDenominator);
  validateCounts(counts);
  return ratios(counts, zeroDenominator);
}

/** Beta-quantile interval for successes in n trials, or null for n = 0. Defaults to 95% and two-sided. */
export function clopperPearson(
  successes: number,
  n: number,
  { confidence = 0.95, side = "two-sided" }: {
    confidence?: number; side?: "two-sided" | "lower" | "upper";
  } = {},
): Interval | null {
  if (side !== "two-sided" && side !== "lower" && side !== "upper") {
    throw new RangeError('side must be "two-sided", "lower", or "upper"');
  }
  if (!Number.isFinite(n) || n < 0) throw new RangeError("n must be finite and nonnegative");
  if (n > MAX_CLOPPER_PEARSON_TRIALS) {
    throw new RangeError(`n must be at most ${MAX_CLOPPER_PEARSON_TRIALS} for the beta quantile`);
  }
  if (!Number.isFinite(successes) || successes < 0 || successes > n) {
    throw new RangeError("successes must be finite and in [0, n]");
  }
  if (!(confidence > 0 && confidence < 1)) throw new RangeError("confidence must be in (0, 1)");
  if (n === 0) return null;
  const tail = (1 - confidence) / (side === "two-sided" ? 2 : 1);
  return [
    side === "upper" || successes === 0 ? 0 : betaQuantile(tail, successes, n - successes + 1),
    side === "lower" || successes === n ? 1 : betaQuantile(1 - tail, successes + 1, n - successes),
  ];
}

const difference = (value: number | null, baseline: number | null): number | null =>
  value === null || baseline === null ? null : value - baseline;

function validatePercentile(percentile: NonNullable<BootstrapOptions["percentile"]>): void {
  if (percentile !== "sampleSize" && percentile !== "sampleSizeMinusOne") {
    throw new RangeError('percentile must be "sampleSize" or "sampleSizeMinusOne"');
  }
}

function bounds(values: (number | null)[], rule: NonNullable<BootstrapOptions["percentile"]>): Interval | null {
  const sorted = values.filter((value): value is number => value !== null);
  if (sorted.length !== values.length) return null;
  sorted.sort((a, b) => a - b);
  const n = sorted.length;
  return rule === "sampleSizeMinusOne"
    ? [sorted[Math.floor(0.025 * (n - 1))]!, sorted[Math.ceil(0.975 * (n - 1))]!]
    : [sorted[Math.floor(0.025 * n)]!, sorted[Math.ceil(0.975 * n) - 1]!];
}

/**
 * Pools cluster counts and returns point, ci, diff and diffCi per metric.
 * Uses shared draws and fixed 95% ranks. The default seed is restarted per call.
 * Undefined points or replicates yield null intervals. With one cluster, intervals collapse.
 */
export function pairedClusterBootstrap(
  baseline: readonly Counts[],
  candidates: readonly (readonly Counts[])[],
  { repetitions = BOOTSTRAP_RESAMPLES, next = mulberry32("00000000"), zeroDenominator = null,
    percentile = "sampleSize" }: BootstrapOptions = {},
): { baseline: PairedScores; candidates: PairedScores[] } {
  validatePercentile(percentile);
  validateZeroDenominator(zeroDenominator);
  if (!baseline.length) throw new RangeError("at least one cluster is required");
  if (!candidates.length) throw new RangeError("at least one candidate is required");
  if (!Number.isSafeInteger(repetitions) || repetitions < 1) {
    throw new RangeError("repetitions must be a positive safe integer");
  }
  const systems = [baseline, ...candidates];
  for (const clusters of systems) {
    if (clusters.length !== baseline.length) throw new RangeError("systems must have the same number of clusters");
    for (const counts of clusters) validateCounts(counts);
  }

  const scoreSample = (clusters: readonly Counts[], indices: readonly number[]): Scores => {
    const total = { tp: 0, fp: 0, fn: 0 };
    for (const index of indices) {
      const cluster = clusters[index]!;
      for (const key of countKeys) {
        total[key] += cluster[key];
        if (!Number.isSafeInteger(total[key])) {
          throw new RangeError(`cluster sum for ${key} exceeds Number.MAX_SAFE_INTEGER`);
        }
      }
    }
    return ratios(total, zeroDenominator);
  };
  const indices = baseline.map((_, index) => index);
  const points = systems.map((clusters) => scoreSample(clusters, indices));
  const samples: Scores[][] = systems.map(() => []);
  for (let rep = 0; rep < repetitions; rep++) {
    for (let i = 0; i < indices.length; i++) {
      const draw = next();
      if (typeof draw !== "number" || !(draw >= 0 && draw < 1)) throw new RangeError("next() must return a number in [0, 1)");
      indices[i] = Math.floor(draw * indices.length);
    }
    systems.forEach((clusters, system) => samples[system]!.push(scoreSample(clusters, indices)));
  }

  const results = points.map((point, system): PairedScores => {
    const compare = (metric: Metric): Comparison => {
      const diff = difference(point[metric], points[0]![metric]);
      const values = samples[system]!.map((sample) => sample[metric]);
      return {
        point: point[metric],
        ci: point[metric] === null ? null : bounds(values, percentile),
        diff,
        diffCi: diff === null ? null : bounds(values.map((value, rep) =>
          difference(value, samples[0]![rep]![metric])), percentile),
      };
    };
    return { precision: compare("precision"), recall: compare("recall"), f1: compare("f1") };
  });
  return { baseline: results[0]!, candidates: results.slice(1) };
}

export interface AcceptanceMargins { readonly recallGain: number; readonly precisionMargin: number }
/** Requires F1 improvement or sufficient recall gain, plus precision within its margin. Returns clause flags and refusal reasons. */
export function acceptanceRule(result: PairedScores, { recallGain, precisionMargin }: AcceptanceMargins) {
  for (const [name, value] of Object.entries({ recallGain, precisionMargin })) {
    if (typeof value !== "number" || !(value >= 0 && value <= 1)) throw new RangeError(`${name} must be in [0, 1]`);
  }
  const f1Significant = (result.f1.diffCi?.[0] ?? 0) > 0;
  const recallGainOk = result.recall.diff !== null && result.recall.diff >= recallGain;
  const precisionOk = result.precision.diff !== null && result.precision.diff >= -precisionMargin;
  const reasons: ("improvement" | "precision")[] = [];
  if (!f1Significant && !recallGainOk) reasons.push("improvement");
  if (!precisionOk) reasons.push("precision");
  return { accepted: reasons.length === 0, f1Significant, recallGainOk, precisionOk, reasons };
}
