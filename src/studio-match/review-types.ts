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
 * retract an undo or a decision that is already undone.
 */
export interface DecisionRecord {
  schema: typeof DECISION_SCHEMA;
  seq: number;
  pairId: string;
  verdict: Verdict;
  evidenceDigest: string;
  reviewer: string;
  /** UTC ISO-8601 instant, non-decreasing along the log. */
  time: string;
  reason: string;
  undoes: number | null;
}

/** One E1 candidate from the comparison of `sources[0]` (left) with `sources[1]` (right), with its E2 score and band. */
export interface ReviewPair {
  candidate: Candidate;
  sources: readonly [string, string];
  score: PairScore;
  evidence: AlignmentEvidence;
}

export type ReviewStatus = "unreviewed" | "stale" | "accepted" | "rejected" | "distinguished" | "implied" | "conflict";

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
  /** Null when the pair is no longer a candidate. */
  current: string | null;
}

export interface ReviewedResult {
  schema: typeof REVIEW_SCHEMA;
  decisionDigest: string;
  pairs: ReviewedPair[];
  aliases: Member[][];
  conflicts: ChainConflict[];
  stale: StaleDecision[];
}

export type ReviewRefusalReason = "invalid_pairs" | "duplicate_pair" | "invalid_decision" | "invalid_sequence"
  | "invalid_undo" | "invalid_result" | "stale_decision";

export class ReviewRefusal extends LinkedRefusal {
  constructor(readonly reason: ReviewRefusalReason, readonly stale: readonly StaleDecision[] = []) {
    super(reason === "stale_decision" ? "stale_snapshot" : "invalid_input");
  }
}

export function requireReview(valid: unknown, reason: ReviewRefusalReason): asserts valid {
  if (!valid) throw new ReviewRefusal(reason);
}
