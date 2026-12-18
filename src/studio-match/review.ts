/**
 * E3 review replay: append-only decisions keyed by E1 pair IDs and bound to evidence digests.
 * Every exported function throws only ReviewRefusal; an unexpected throw becomes `internal_error`.
 */
import { checkReviewed as check } from "./review-check.js";
import { appendDecision as append, replayReview as replay } from "./review-replay.js";
import { refuseOnly } from "./review-types.js";
import { evidenceDigest as digest } from "./review-validate.js";

export {
  DECISION_SCHEMA, EVIDENCE_SCHEMA, REVIEW_SCHEMA, ReviewRefusal, verdicts,
  type ChainConflict, type DecisionRecord, type EvidencePins, type Member, type OrphanedDecision,
  type ReviewedPair, type ReviewedResult, type ReviewPair, type ReviewReason,
  type ReviewRefusalReason, type ReviewStatus, type StaleDecision, type Verdict,
} from "./review-types.js";
export const evidenceDigest = refuseOnly(digest);
export const appendDecision = refuseOnly(append);
export const replayReview = refuseOnly(replay);
export const checkReviewed = refuseOnly(check);
