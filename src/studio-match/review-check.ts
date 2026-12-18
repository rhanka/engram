import { isDeepStrictEqual } from "node:util";
import { list, record } from "./e2-validation.js";
import { grades } from "./evidence.js";
import { ceiling, rank, reviewReason } from "./review-bands.js";
import { REVIEW_SCHEMA, requireReview, type ReviewedResult, type ReviewPair } from "./review-types.js";
import { indexPairs, key } from "./review-validate.js";

const statuses = ["unreviewed", "stale", "accepted", "rejected", "distinguished", "implied", "conflict"];
const undecided = ["unreviewed", "implied"];

/** Validates conflicts and returns the pair IDs they list as rejections or distinctions. */
function conflictRejects(result: ReviewedResult): Set<string> {
  requireReview(list(result.conflicts), "invalid_result");
  const rejects = new Set<string>();
  for (const conflict of result.conflicts) {
    requireReview(record(conflict) && list(conflict.members) && list(conflict.rejects), "invalid_result");
    for (const id of conflict.rejects) rejects.add(id);
  }
  return rejects;
}

/**
 * Revalidates a reviewed or unreviewed result against the pairs it was built from.
 * Every pair appears once in pair ID order with its current digest and untouched E2
 * evidence. No band exceeds the ceiling of its status, and pairs without an applied
 * decision keep their E2 band exactly. The review reason matches the status and proof.
 * A rejection listed in a conflict is capped at Unknown. Alias members are unique and
 * outside conflicts. Orphaned decisions name pairs that are not current candidates.
 */
export function checkReviewed(result: ReviewedResult, pairs: readonly ReviewPair[]): void {
  const index = indexPairs(pairs);
  requireReview(record(result) && result.schema === REVIEW_SCHEMA, "invalid_result");
  requireReview(typeof result.decisionDigest === "string" && /^[0-9a-f]{64}$/u.test(result.decisionDigest), "invalid_result");
  requireReview(list(result.pairs) && result.pairs.length === index.size, "invalid_result");
  const rejects = conflictRejects(result);
  let previous = "";
  for (const row of result.pairs) {
    requireReview(record(row) && index.has(row.pairId) && row.pairId > previous, "invalid_result");
    previous = row.pairId;
    const { pair, digest } = index.get(row.pairId)!;
    requireReview(row.evidenceDigest === digest && row.kind === pair.candidate.kind, "invalid_result");
    requireReview(isDeepStrictEqual(row.evidence, { ...pair.evidence }), "invalid_result");
    requireReview(statuses.includes(row.status), "invalid_result");
    requireReview(undecided.includes(row.status) === (row.decision === null), "invalid_result");
    requireReview(row.reviewReason === reviewReason(row.status, pair.evidence), "invalid_result");
    requireReview(row.band === null || grades.includes(row.band), "invalid_result");
    const limit = ceiling(row.status, pair.evidence, row.status === "conflict" && rejects.has(row.pairId));
    requireReview(rank(row.band) <= rank(limit), "invalid_result");
    requireReview(!["unreviewed", "stale"].includes(row.status) || row.band === limit, "invalid_result");
  }
  requireReview(list(result.aliases) && list(result.orphaned), "invalid_result");
  for (const orphan of result.orphaned) {
    requireReview(record(orphan) && orphan.status === "orphaned", "invalid_result");
    requireReview(key(orphan.pairId) && !index.has(orphan.pairId), "invalid_result");
  }
  const seen = new Set<string>();
  for (const conflict of result.conflicts) for (const member of conflict.members) seen.add(JSON.stringify(member));
  for (const alias of result.aliases) {
    requireReview(list(alias), "invalid_result");
    for (const member of alias) {
      const id = JSON.stringify(member);
      requireReview(!seen.has(id), "invalid_result");
      seen.add(id);
    }
  }
}
