import { list, record, requireInput, text, unit } from "./e2-validation.js";
import type { Candidate } from "./index.js";

export { ScoringRefusal, type ScoringRefusalReason } from "./e2-validation.js";

const features = ["label", "aliases", "type", "nativeId", "neighbours"] as const;
type Feature = typeof features[number];
export type ComparisonVector = Readonly<Record<Feature, number | null>>;

interface Frequencies { m: number; u: number }
/** The raw score and feature weights use natural logarithms and are measured in nats. */
export interface ScoreModel {
  kind: Candidate["kind"];
  prior: number;
  /** Match and nonmatch frequencies for the agreement bin (feature >= 0.5). */
  weights: Readonly<Record<Feature, Frequencies>>;
}

export type PairScore =
  | { rawScore: number; contributions: ComparisonVector; fallbackRank: null }
  | { rawScore: null; contributions: null; fallbackRank: number };

function probability(p: number): boolean {
  return typeof p === "number" && p > 0 && p < 1;
}

function validateCandidate(candidate: Candidate) {
  requireInput(record(candidate), "invalid_candidate");
  const { kind, left, right, pairId, reasons } = candidate;
  requireInput(kind === "entity" || kind === "link", "invalid_candidate");
  requireInput(text(left) && text(right) && text(pairId), "invalid_candidate");
  requireInput(list(reasons) && reasons.length > 0, "invalid_candidate");
  const allowed = kind === "entity" ? ["native", "term", "token", "neighbour"] : ["native", "endpoints"];
  for (const reason of reasons) requireInput(allowed.includes(reason), "invalid_candidate");
}

function validateModel(model: ScoreModel, kind: Candidate["kind"]) {
  requireInput(record(model), "invalid_model");
  requireInput(model.kind === kind && probability(model.prior) && record(model.weights), "invalid_model");
  for (const feature of features) {
    const bin = model.weights[feature];
    requireInput(record(bin) && probability(bin.m) && probability(bin.u), "invalid_model");
  }
}

function fallback({ kind, reasons }: Candidate): PairScore {
  const rank = kind === "link"
    ? 4 * Number(reasons.includes("native")) + 2 * Number(reasons.includes("endpoints"))
    : reasons.includes("native") ? 4 : reasons.includes("term") ? 3 : reasons.includes("token") ? 2 : 1;
  return { rawScore: null, contributions: null, fallbackRank: rank };
}

export function scoreComparison(candidate: Candidate, vector: ComparisonVector | null, model: ScoreModel): PairScore {
  validateCandidate(candidate);
  validateModel(model, candidate.kind);
  if (vector === null) return fallback(candidate);
  requireInput(record(vector), "invalid_vector");

  const contributions = {} as Record<Feature, number | null>;
  let observed = false;
  let rawScore = Math.log(model.prior) - Math.log1p(-model.prior);
  for (const feature of features) {
    const value = vector[feature];
    requireInput(value === null || unit(value), "invalid_vector");
    if (value === null) {
      contributions[feature] = null;
      continue;
    }
    const { m, u } = model.weights[feature];
    const weight = value >= .5 ? Math.log(m) - Math.log(u) : Math.log1p(-m) - Math.log1p(-u);
    contributions[feature] = weight;
    rawScore += weight;
    observed = true;
  }
  return observed ? { rawScore, contributions, fallbackRank: null } : fallback(candidate);
}
