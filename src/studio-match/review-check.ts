import { isDeepStrictEqual } from "node:util";
import { list, record } from "./e2-validation.js";
import { grades } from "./evidence.js";
import { ceiling, rank } from "./review-bands.js";
import { REVIEW_SCHEMA, requireReview, type ReviewedResult, type ReviewPair } from "./review-types.js";
import { indexPairs } from "./review-validate.js";

const statuses = ["unreviewed", "stale", "accepted", "rejected", "distinguished", "implied", "conflict"];
const undecided = ["unreviewed", "implied"];

/**
 * Revalidates a reviewed or unreviewed result against the pairs it was built from.
 * Every pair appears once in pair ID order with its current digest and untouched E2
 * evidence. No band exceeds the ceiling of its status, and pairs without an applied
 * decision keep their E2 band exactly. Alias members are unique and outside conflicts.
 */
export function checkReviewed(result: ReviewedResult, pairs: readonly ReviewPair[]): void {
  const index = indexPairs(pairs);
  requireReview(record(result) && result.schema === REVIEW_SCHEMA, "invalid_result");
  requireReview(typeof result.decisionDigest === "string" && /^[0-9a-f]{64}$/u.test(result.decisionDigest), "invalid_result");
  requireReview(list(result.pairs) && result.pairs.length === index.size, "invalid_result");
  let previous = "";
  for (const row of result.pairs) {
    requireReview(record(row) && index.has(row.pairId) && row.pairId > previous, "invalid_result");
    previous = row.pairId;
    const { pair, digest } = index.get(row.pairId)!;
    requireReview(row.evidenceDigest === digest && row.kind === pair.candidate.kind, "invalid_result");
    requireReview(isDeepStrictEqual(row.evidence, { ...pair.evidence }), "invalid_result");
    requireReview(statuses.includes(row.status), "invalid_result");
    requireReview(undecided.includes(row.status) === (row.decision === null), "invalid_result");
    requireReview(row.band === null || grades.includes(row.band), "invalid_result");
    const limit = ceiling(row.status, pair.evidence);
    requireReview(rank(row.band) <= rank(limit), "invalid_result");
    requireReview(!["unreviewed", "stale"].includes(row.status) || row.band === limit, "invalid_result");
  }
  requireReview(list(result.aliases) && list(result.conflicts), "invalid_result");
  const seen = new Set<string>();
  for (const conflict of result.conflicts) {
    requireReview(record(conflict) && list(conflict.members), "invalid_result");
    for (const member of conflict.members) seen.add(JSON.stringify(member));
  }
  for (const alias of result.aliases) {
    requireReview(list(alias), "invalid_result");
    for (const member of alias) {
      const key = JSON.stringify(member);
      requireReview(!seen.has(key), "invalid_result");
      seen.add(key);
    }
  }
}
