import { sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { list, record, text } from "./e2-validation.js";
import { grades } from "./evidence.js";
import {
  DECISION_SCHEMA, EVIDENCE_SCHEMA, requireReview, verdicts, type DecisionRecord, type ReviewPair,
} from "./review-types.js";

export const hex = /^[0-9a-f]{64}$/u;
const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/u;
const pinKeys = ["model", "profile", "thresholds"];
const decisionKeys = ["evidenceDigest", "pairId", "reason", "reviewer", "schema", "seq", "time", "undoes", "verdict"];

export function key(value: unknown): value is string {
  return text(value) && tryCanonicalBytes(value) !== null;
}

/** A list without holes: `list` admits sparse arrays, whose holes `every` and `forEach` skip. */
export function dense(value: unknown): value is readonly unknown[] {
  return list(value) && Object.keys(value).length === value.length;
}

function nullableNumber(value: unknown): boolean {
  return value === null || Number.isFinite(value);
}

function validatePair(pair: ReviewPair) {
  requireReview(record(pair) && record(pair.candidate) && dense(pair.sources), "invalid_pairs");
  const { candidate: c, sources, score, evidence } = pair;
  requireReview(c.kind === "entity" || c.kind === "link", "invalid_pairs");
  requireReview([c.pairId, c.left, c.right].every(key) && dense(c.reasons) && c.reasons.every(key), "invalid_pairs");
  requireReview(sources.length === 2 && sources.every(key) && sources[0] !== sources[1], "invalid_pairs");
  requireReview(record(score) && nullableNumber(score.rawScore), "invalid_pairs");
  requireReview(score.fallbackRank === null || Number.isSafeInteger(score.fallbackRank), "invalid_pairs");
  requireReview(score.contributions === null || record(score.contributions), "invalid_pairs");
  for (const [name, value] of Object.entries(score.contributions ?? {})) {
    requireReview(tryCanonicalBytes(name) !== null && nullableNumber(value), "invalid_pairs");
  }
  requireReview(record(evidence) && (evidence.band === null || grades.includes(evidence.band)), "invalid_pairs");
  requireReview(nullableNumber(evidence.probability) && key(evidence.reason), "invalid_pairs");
  requireReview(tryCanonicalBytes({ ...evidence }) !== null, "invalid_pairs");
  if (pair.pins === undefined) return;
  requireReview(record(pair.pins) && Reflect.ownKeys(pair.pins).every(name => typeof name === "string"), "invalid_pairs");
  for (const [name, value] of Object.entries(pair.pins)) requireReview(pinKeys.includes(name) && key(value), "invalid_pairs");
}

/** True for a real calendar instant: the parsed date-time must round-trip (no Feb 30, no T24:00). */
function realInstant(time: unknown): boolean {
  if (typeof time !== "string" || !instant.test(time)) return false;
  const parsed = Date.parse(time);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 19) === time.slice(0, 19);
}

/**
 * Digest of exactly the evidence a reviewer sees for one pair. Supplied pins are appended to
 * the preimage; without pins (or with none set) the preimage and digest are unchanged.
 */
export function evidenceDigest(pair: ReviewPair): string {
  validatePair(pair);
  const { candidate: c, sources, score, evidence: e } = pair;
  const pins = pair.pins === undefined || Object.keys(pair.pins).length === 0 ? [] : [{ ...pair.pins }];
  const bytes = tryCanonicalBytes([EVIDENCE_SCHEMA, c.pairId, c.kind, [...sources], c.left, c.right, [...c.reasons],
    score.rawScore, score.fallbackRank, score.contributions === null ? null : { ...score.contributions },
    e.band, e.probability, e.reason, ...pins]);
  requireReview(bytes !== null, "invalid_pairs");
  return sha256Hex(bytes);
}

/** Validates every pair before any result is built. Returns pairs and current digests by pair ID. */
export function indexPairs(pairs: readonly ReviewPair[]) {
  requireReview(dense(pairs), "invalid_pairs");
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
  requireReview(tryCanonicalBytes({ ...row }) !== null, "invalid_decision");
  requireReview(row.schema === DECISION_SCHEMA && verdicts.includes(row.verdict), "invalid_decision");
  requireReview(key(row.pairId) && hex.test(row.evidenceDigest), "invalid_decision");
  requireReview(key(row.reviewer) && key(row.reason), "invalid_decision");
  requireReview(row.seq === position + 1, "invalid_sequence");
  requireReview(realInstant(row.time), "invalid_decision");
  requireReview(previous === undefined || Date.parse(previous.time) <= Date.parse(row.time), "invalid_sequence");
  requireReview((row.verdict === "undo") === (row.undoes !== null), "invalid_decision");
}

/** Validates the whole log, then returns the seqs retracted by undo records. */
export function validateLog(log: readonly DecisionRecord[]): Set<number> {
  requireReview(dense(log), "invalid_decision");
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
