import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { blocked, ceiling, reviewReason } from "./review-bands.js";
import { memberKey, resolveChains, type ChainEdge } from "./review-chains.js";
import {
  REVIEW_SCHEMA, ReviewRefusal, requireReview, type DecisionRecord, type OrphanedDecision, type ReviewedPair,
  type ReviewedResult, type ReviewPair, type ReviewStatus, type StaleDecision,
} from "./review-types.js";
import { dense, indexPairs, validateLog } from "./review-validate.js";

/** What review needs of an effective decision: its seq, verdict and the digest it was bound to. */
export type Effective = Pick<DecisionRecord, "seq" | "verdict" | "evidenceDigest">;

function members({ candidate, sources }: ReviewPair): [string, string] {
  return [memberKey(sources[0], candidate.left), memberKey(sources[1], candidate.right)];
}

/**
 * Rebuilds the reviewed result from candidates, scores and the decision log alone.
 * 1. Validate every pair and the whole log; any hostile input refuses with no result.
 * 2. Per pair, the effective decision is the last record that is neither an undo nor undone.
 *    Records apply in `seq` order; timestamps are informative and never decide order.
 * 3. An effective decision bound to another evidence digest is stale: reported, never applied.
 *    Earlier decisions do not take over, since the reviewer superseded them. One whose pair ID
 *    is no longer a candidate is orphaned: reported apart from stale, never applied, not refused.
 * 4. Fresh entity accepts (unless the evidence is blocked) join clusters; fresh rejections and
 *    distinctions are cannot-links. A cannot-link inside a cluster closes it as one conflict.
 * 5. Unreviewed entity pairs inside a conflict-free cluster are implied. Link decisions apply
 *    pairwise only. Every band is the ceiling its status allows; other pairs keep their E2 band.
 *    An accept verifies only with E2 proof; a rejection inside a closed conflict is Unknown.
 * Hosts revalidate the result with checkReviewed before using or exporting it.
 */
export function replayReview(pairs: readonly ReviewPair[], log: readonly DecisionRecord[]): ReviewedResult {
  const index = indexPairs(pairs);
  const undone = validateLog(log);
  const effective = new Map<string, Effective>();
  for (const row of log) if (row.verdict !== "undo" && !undone.has(row.seq)) effective.set(row.pairId, row);
  return assemble(index, effective, digestOfPreimage(log.map(row => ({ ...row }))));
}

/** Steps 3 to 5 of replay, from validated pairs and the effective decision of each pair ID. */
export function assemble(
  index: ReturnType<typeof indexPairs>, effective: ReadonlyMap<string, Effective>, decisionDigest: string,
): ReviewedResult {
  const stale: StaleDecision[] = [], orphaned: OrphanedDecision[] = [], edges: ChainEdge[] = [];
  for (const [pairId, row] of effective) {
    const current = index.get(pairId)?.digest ?? null;
    if (current === null) {
      orphaned.push({ status: "orphaned", seq: row.seq, pairId, decided: row.evidenceDigest });
      continue;
    }
    if (current !== row.evidenceDigest) {
      stale.push({ seq: row.seq, pairId, decided: row.evidenceDigest, current });
      continue;
    }
    const { pair } = index.get(pairId)!;
    if (pair.candidate.kind !== "entity" || (row.verdict === "accept" && blocked(pair.evidence))) continue;
    const [left, right] = members(pair);
    edges.push({ pairId, left, right, accept: row.verdict === "accept" });
  }
  stale.sort((x, y) => x.seq - y.seq);
  orphaned.sort((x, y) => x.seq - y.seq);
  const chains = resolveChains(edges);
  const stalePairs = new Set(stale.map(s => s.pairId));

  const reviewed: ReviewedPair[] = [...index.keys()].sort().map(pairId => {
    const { pair, digest } = index.get(pairId)!, row = effective.get(pairId);
    let status: ReviewStatus = "unreviewed";
    if (stalePairs.has(pairId)) status = "stale";
    else if (row && chains.conflictPairs.has(pairId)) status = "conflict";
    else if (row) status = row.verdict === "accept" ? "accepted" : row.verdict === "reject" ? "rejected" : "distinguished";
    else if (pair.candidate.kind === "entity" && chains.implied(...members(pair))) status = "implied";
    const evidence = { ...pair.evidence }, rejected = status === "conflict" && row!.verdict !== "accept";
    return { pairId, kind: pair.candidate.kind, status, decision: row?.seq ?? null, evidenceDigest: digest,
      evidence, band: ceiling(status, evidence, rejected), reviewReason: reviewReason(status, evidence) };
  });
  return {
    schema: REVIEW_SCHEMA, decisionDigest,
    pairs: reviewed, aliases: chains.aliases, conflicts: chains.conflicts, stale, orphaned,
  };
}

/**
 * The host's append path. Returns a new frozen log; the given log is never modified.
 * A new accept, reject or distinction made on other evidence than the current one is
 * refused as stale, and so is one naming a pair ID that is not a current candidate (`current: null`).
 * An undo retracts and can never upgrade, so it is not checked for staleness.
 */
export function appendDecision(
  log: readonly DecisionRecord[], row: DecisionRecord, pairs: readonly ReviewPair[],
): readonly DecisionRecord[] {
  requireReview(dense(log), "invalid_decision");
  const index = indexPairs(pairs), next = [...log, row];
  validateLog(next);
  const current = index.get(row.pairId)?.digest ?? null;
  if (row.verdict !== "undo" && current !== row.evidenceDigest) {
    throw new ReviewRefusal("stale_decision", [{ seq: row.seq, pairId: row.pairId, decided: row.evidenceDigest, current }]);
  }
  return Object.freeze(next);
}
