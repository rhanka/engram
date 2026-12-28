import { betaQuantile } from "./eval/intervals-beta.js";
import { BOOTSTRAP_RESAMPLES, mulberry32 } from "./eval/intervals-bootstrap.js";

export interface Counts { readonly tp: number; readonly fp: number; readonly fn: number }
export type Interval = readonly [low: number, high: number];
type Metric = "precision" | "recall" | "f1";
export type Scores = Record<Metric, number | null>;
export interface Comparison {
  point: number | null;
  ci: Interval | null;
  diff: number | null;
  diff_ci: Interval | null;
}
export type PairedScores = Record<Metric, Comparison>;
export interface BootstrapOptions {
  readonly repetitions?: number;
  readonly next?: () => number;
  readonly zeroDenominator?: 0 | null;
  readonly percentile?: "engram" | "outer";
}

const countKeys = ["tp", "fp", "fn"] as const;
function validateCounts(counts: Counts): void {
  for (const key of countKeys) {
    if (!Number.isSafeInteger(counts[key]) || counts[key] < 0) {
      throw new RangeError(`${key} must be a nonnegative safe integer`);
    }
  }
}

function ratios({ tp, fp, fn }: Counts, zero: 0 | null): Scores {
  const precision = tp + fp === 0 ? zero : tp / (tp + fp);
  const recall = tp + fn === 0 ? zero : tp / (tp + fn);
  // The harmonic mean preserves the fixture's floating-point operation order.
  const f1 = tp > 0 ? 2 * precision! * recall! / (precision! + recall!) : fp + fn > 0 ? 0 : zero;
  return { precision, recall, f1 };
}

export function scores(counts: Counts, zeroDenominator: 0 | null = null): Scores {
  validateCounts(counts);
  return ratios(counts, zeroDenominator);
}

export function clopperPearson(
  successes: number,
  n: number,
  { confidence = 0.95, side = "two-sided" }: {
    confidence?: number; side?: "two-sided" | "lower" | "upper";
  } = {},
): Interval | null {
  if (!Number.isFinite(n) || n < 0) throw new RangeError("n must be finite and nonnegative");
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

function bounds(values: (number | null)[], rule: NonNullable<BootstrapOptions["percentile"]>): Interval | null {
  const sorted = values.filter((value): value is number => value !== null);
  if (sorted.length !== values.length) return null;
  sorted.sort((a, b) => a - b);
  const n = sorted.length;
  return rule === "outer"
    ? [sorted[Math.floor(0.025 * (n - 1))]!, sorted[Math.ceil(0.975 * (n - 1))]!]
    : [sorted[Math.floor(0.025 * n)]!, sorted[Math.ceil(0.975 * n) - 1]!];
}

export function pairedClusterBootstrap(
  baseline: readonly Counts[],
  candidates: readonly (readonly Counts[])[],
  { repetitions = BOOTSTRAP_RESAMPLES, next = mulberry32("00000000"), zeroDenominator = null,
    percentile = "engram" }: BootstrapOptions = {},
): { baseline: PairedScores; candidates: PairedScores[] } {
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
      for (const key of countKeys) total[key] += cluster[key];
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
        diff_ci: diff === null ? null : bounds(values.map((value, rep) =>
          difference(value, samples[0]![rep]![metric])), percentile),
      };
    };
    return { precision: compare("precision"), recall: compare("recall"), f1: compare("f1") };
  });
  return { baseline: results[0]!, candidates: results.slice(1) };
}

export interface AcceptanceMargins { readonly recallGain: number; readonly precisionMargin: number }
export function acceptanceRule(result: PairedScores, { recallGain, precisionMargin }: AcceptanceMargins) {
  for (const [name, value] of Object.entries({ recallGain, precisionMargin })) {
    if (typeof value !== "number" || !(value >= 0 && value <= 1)) throw new RangeError(`${name} must be in [0, 1]`);
  }
  const f1_significant = (result.f1.diff_ci?.[0] ?? 0) > 0;
  const recall_gain_ok = result.recall.diff !== null && result.recall.diff >= recallGain;
  const precision_ok = result.precision.diff !== null && result.precision.diff >= -precisionMargin;
  const reasons: ("improvement" | "precision")[] = [];
  if (!f1_significant && !recall_gain_ok) reasons.push("improvement");
  if (!precision_ok) reasons.push("precision");
  return { accepted: reasons.length === 0, f1_significant, recall_gain_ok, precision_ok, reasons };
}
