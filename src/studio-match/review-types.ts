import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { AlignmentEvidence, EvidenceBand } from "./evidence.js";
import type { Candidate } from "./types.js";
import type { PairScore } from "./scoring.js";

export const DECISION_SCHEMA = "studio.match-decision/1";
export const REVIEW_SCHEMA = "studio.match-review/1";
export const EVIDENCE_SCHEMA = "studio.match-evidence/1";
export const verdicts = Object.freeze(["accept", "reject", "distinguish", "undo"] as const);
export type Verdict = typeof verdicts[number];

/**
 * One append-only review decision. `seq` starts at 1 and increases by one per record.
 * `evidenceDigest` is the `evidenceDigest(pair)` the reviewer saw. An undo names the
 * seq it retracts in `undoes`, repeats that decision's pair ID and digest, and may not
 * retract an undo or a decision that is already undone: undo of an undo is refused
 * (`invalid_undo`). There is no redo; to restore a retracted verdict, append a new decision.
 */
export interface DecisionRecord {
  schema: typeof DECISION_SCHEMA;
  seq: number;
  pairId: string;
  verdict: Verdict;
  evidenceDigest: string;
  reviewer: string;
  /**
   * UTC ISO-8601 instant (1 to 9 fraction digits), informative only: the log is ordered by `seq`
   * and a timestamp never decides which decision applies. Replay refuses a time that goes back by
   * a whole millisecond; sub-millisecond digits are kept in the record and its digest, not compared.
   */
  time: string;
  reason: string;
  undoes: number | null;
}

/**
 * Optional digests of what produced the evidence. Each supplied pin enters the evidence digest,
 * so changing it makes earlier decisions stale even when band and probability are unchanged.
 * Without pins, a recalibration that leaves band and probability equal is not detected.
 */
export interface EvidencePins {
  model?: string;
  profile?: string;
  thresholds?: string;
}

/** One E1 candidate from the comparison of `sources[0]` (left) with `sources[1]` (right), with its E2 score and band. */
export interface ReviewPair {
  candidate: Candidate;
  sources: readonly [string, string];
  score: PairScore;
  evidence: AlignmentEvidence;
  pins?: EvidencePins;
}

export type ReviewStatus = "unreviewed" | "stale" | "accepted" | "rejected" | "distinguished" | "implied" | "conflict";
/** Why an applied accept got its band: Verified needs E2 direct or approved-rule proof, otherwise Supported. */
export type ReviewReason = "reviewed_with_proof" | "reviewed_without_proof";

export interface ReviewedPair {
  pairId: string;
  kind: Candidate["kind"];
  status: ReviewStatus;
  /** Seq of the effective decision, or null when none applies by its own record. */
  decision: number | null;
  evidenceDigest: string;
  /** Copy of the E2 evidence, never modified by review. */
  evidence: AlignmentEvidence;
  band: EvidenceBand | null;
  /** Set on accepted pairs whose band review assigns; null otherwise (including blocked evidence). */
  reviewReason: ReviewReason | null;
}

/** A source-qualified record: [source, id]. */
export type Member = readonly [string, string];

export interface ChainConflict {
  code: "conflicting_chain";
  members: Member[];
  accepts: string[];
  rejects: string[];
}

export interface StaleDecision {
  seq: number;
  pairId: string;
  decided: string;
  /** Null only in an `appendDecision` refusal for an unknown pair; replay reports those as orphaned. */
  current: string | null;
}

/**
 * An effective decision whose pair ID is absent from the current candidates. Logs outlive
 * candidate sets, so replay reports it instead of refusing. A typo and a pair that vanished
 * after re-blocking are indistinguishable here; `appendDecision` refuses unknown pair IDs.
 */
export interface OrphanedDecision {
  status: "orphaned";
  seq: number;
  pairId: string;
  decided: string;
}

export interface ReviewedResult {
  schema: typeof REVIEW_SCHEMA;
  decisionDigest: string;
  pairs: ReviewedPair[];
  aliases: Member[][];
  conflicts: ChainConflict[];
  stale: StaleDecision[];
  orphaned: OrphanedDecision[];
}

/**
 * Closed refusal reasons. `internal_error` is the fallback of every public entry point: any throw
 * that is not already a ReviewRefusal (a defect, or a hostile input no check names) becomes it.
 */
export type ReviewRefusalReason = "invalid_pairs" | "duplicate_pair" | "invalid_decision" | "invalid_sequence"
  | "invalid_undo" | "invalid_result" | "stale_decision" | "internal_error";

export class ReviewRefusal extends LinkedRefusal {
  constructor(readonly reason: ReviewRefusalReason, readonly stale: readonly StaleDecision[] = []) {
    super(reason === "stale_decision" ? "stale_snapshot" : "invalid_input");
  }
}

export function requireReview(valid: unknown, reason: ReviewRefusalReason): asserts valid {
  if (!valid) throw new ReviewRefusal(reason);
}

/** Wraps a public entry point so that only a ReviewRefusal escapes; any other throw becomes `fallback`. */
export function refuseOnly<A extends unknown[], R>(run: (...args: A) => R, fallback: ReviewRefusalReason = "internal_error") {
  return (...args: A): R => {
    try {
      return run(...args);
    } catch (error) {
      if (error instanceof ReviewRefusal) throw error;
      throw new ReviewRefusal(fallback);
    }
  };
}
