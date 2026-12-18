import { digestOfPreimage, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { list, record, text } from "./e2-validation.js";
import { grades } from "./evidence.js";
import {
  DECISION_SCHEMA, EVIDENCE_SCHEMA, requireReview, verdicts, type DecisionRecord, type ReviewPair,
} from "./review-types.js";

const hex = /^[0-9a-f]{64}$/u;
const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/u;
const decisionKeys = ["evidenceDigest", "pairId", "reason", "reviewer", "schema", "seq", "time", "undoes", "verdict"];

export function key(value: unknown): value is string {
  return text(value) && tryCanonicalBytes(value) !== null;
}

function nullableNumber(value: unknown): boolean {
  return value === null || Number.isFinite(value);
}

function validatePair(pair: ReviewPair) {
  requireReview(record(pair) && record(pair.candidate) && list(pair.sources), "invalid_pairs");
  const { candidate: c, sources, score, evidence } = pair;
  requireReview(c.kind === "entity" || c.kind === "link", "invalid_pairs");
  requireReview([c.pairId, c.left, c.right].every(key) && list(c.reasons) && c.reasons.every(key), "invalid_pairs");
  requireReview(sources.length === 2 && sources.every(key) && sources[0] !== sources[1], "invalid_pairs");
  requireReview(record(score) && nullableNumber(score.rawScore), "invalid_pairs");
  requireReview(score.fallbackRank === null || Number.isSafeInteger(score.fallbackRank), "invalid_pairs");
  requireReview(score.contributions === null || record(score.contributions), "invalid_pairs");
  for (const value of Object.values(score.contributions ?? {})) requireReview(nullableNumber(value), "invalid_pairs");
  requireReview(record(evidence) && (evidence.band === null || grades.includes(evidence.band)), "invalid_pairs");
  requireReview(nullableNumber(evidence.probability) && key(evidence.reason), "invalid_pairs");
}

/** Digest of exactly the evidence a reviewer sees for one pair. */
export function evidenceDigest(pair: ReviewPair): string {
  validatePair(pair);
  const { candidate: c, sources, score, evidence: e } = pair;
  return digestOfPreimage([EVIDENCE_SCHEMA, c.pairId, c.kind, [...sources], c.left, c.right, [...c.reasons],
    score.rawScore, score.fallbackRank, score.contributions === null ? null : { ...score.contributions },
    e.band, e.probability, e.reason]);
}

/** Validates every pair before any result is built. Returns pairs and current digests by pair ID. */
export function indexPairs(pairs: readonly ReviewPair[]) {
  requireReview(list(pairs), "invalid_pairs");
  const index = new Map<string, { pair: ReviewPair; digest: string }>();
  for (const pair of pairs) {
    const digest = evidenceDigest(pair);
    requireReview(!index.has(pair.candidate.pairId), "duplicate_pair");
    index.set(pair.candidate.pairId, { pair, digest });
  }
  return index;
}

function validateRecord(row: DecisionRecord, position: number, previous: DecisionRecord | undefined) {
  requireReview(record(row), "invalid_decision");
  requireReview(Object.keys(row).sort().join() === decisionKeys.join(), "invalid_decision");
  requireReview(row.schema === DECISION_SCHEMA && verdicts.includes(row.verdict), "invalid_decision");
  requireReview(key(row.pairId) && hex.test(row.evidenceDigest), "invalid_decision");
  requireReview(key(row.reviewer) && key(row.reason), "invalid_decision");
  requireReview(row.seq === position + 1, "invalid_sequence");
  requireReview(typeof row.time === "string" && instant.test(row.time)
    && !Number.isNaN(Date.parse(row.time)), "invalid_decision");
  requireReview(previous === undefined || Date.parse(previous.time) <= Date.parse(row.time), "invalid_sequence");
  requireReview((row.verdict === "undo") === (row.undoes !== null), "invalid_decision");
}

/** Validates the whole log, then returns the seqs retracted by undo records. */
export function validateLog(log: readonly DecisionRecord[]): Set<number> {
  requireReview(list(log), "invalid_decision");
  const undone = new Set<number>();
  log.forEach((row, position) => {
    validateRecord(row, position, log[position - 1]);
    if (row.verdict !== "undo") return;
    const earlier = Number.isSafeInteger(row.undoes) && row.undoes! < row.seq;
    const target = earlier ? log[row.undoes! - 1]! : undefined;
    requireReview(target !== undefined && target.verdict !== "undo", "invalid_undo");
    requireReview(!undone.has(target.seq), "invalid_undo");
    requireReview(target.pairId === row.pairId && target.evidenceDigest === row.evidenceDigest, "invalid_undo");
    undone.add(target.seq);
  });
  return undone;
}
