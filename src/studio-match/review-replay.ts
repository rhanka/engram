import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { list } from "./e2-validation.js";
import { blocked, ceiling } from "./review-bands.js";
import { memberKey, resolveChains, type ChainEdge } from "./review-chains.js";
import {
  REVIEW_SCHEMA, ReviewRefusal, requireReview, type DecisionRecord, type ReviewedPair, type ReviewedResult,
  type ReviewPair, type ReviewStatus, type StaleDecision,
} from "./review-types.js";
import { indexPairs, validateLog } from "./review-validate.js";

function members({ candidate, sources }: ReviewPair): [string, string] {
  return [memberKey(sources[0], candidate.left), memberKey(sources[1], candidate.right)];
}

/**
 * Rebuilds the reviewed result from candidates, scores and the decision log alone.
 * 1. Validate every pair and the whole log; any hostile input refuses with no result.
 * 2. Per pair, the effective decision is the last record that is neither an undo nor undone.
 * 3. An effective decision bound to another evidence digest is stale: reported, never applied.
 *    Earlier decisions do not take over, since the reviewer superseded them.
 * 4. Fresh entity accepts (unless the evidence is blocked) join clusters; fresh rejections and
 *    distinctions are cannot-links. A cannot-link inside a cluster closes it as one conflict.
 * 5. Unreviewed entity pairs inside a conflict-free cluster are implied. Link decisions apply
 *    pairwise only. Every band is the ceiling its status allows; other pairs keep their E2 band.
 * Hosts revalidate the result with checkReviewed before using or exporting it.
 */
export function replayReview(pairs: readonly ReviewPair[], log: readonly DecisionRecord[]): ReviewedResult {
  const index = indexPairs(pairs);
  const undone = validateLog(log);
  const effective = new Map<string, DecisionRecord>();
  for (const row of log) if (row.verdict !== "undo" && !undone.has(row.seq)) effective.set(row.pairId, row);

  const stale: StaleDecision[] = [], edges: ChainEdge[] = [];
  for (const [pairId, row] of effective) {
    const current = index.get(pairId)?.digest ?? null;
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
  const chains = resolveChains(edges);
  const stalePairs = new Set(stale.map(s => s.pairId));

  const reviewed: ReviewedPair[] = [...index.keys()].sort().map(pairId => {
    const { pair, digest } = index.get(pairId)!, row = effective.get(pairId);
    let status: ReviewStatus = "unreviewed";
    if (stalePairs.has(pairId)) status = "stale";
    else if (row && chains.conflictPairs.has(pairId)) status = "conflict";
    else if (row) status = row.verdict === "accept" ? "accepted" : row.verdict === "reject" ? "rejected" : "distinguished";
    else if (pair.candidate.kind === "entity" && chains.implied(...members(pair))) status = "implied";
    const evidence = { ...pair.evidence };
    return { pairId, kind: pair.candidate.kind, status, decision: row?.seq ?? null,
      evidenceDigest: digest, evidence, band: ceiling(status, evidence) };
  });
  return {
    schema: REVIEW_SCHEMA, decisionDigest: digestOfPreimage(log.map(row => ({ ...row }))),
    pairs: reviewed, aliases: chains.aliases, conflicts: chains.conflicts, stale,
  };
}

/**
 * The host's append path. Returns a new frozen log; the given log is never modified.
 * A new accept, reject or distinction made on other evidence than the current one is
 * refused as stale. An undo retracts and can never upgrade, so it is not checked for staleness.
 */
export function appendDecision(
  log: readonly DecisionRecord[], row: DecisionRecord, pairs: readonly ReviewPair[],
): readonly DecisionRecord[] {
  requireReview(list(log), "invalid_decision");
  const index = indexPairs(pairs), next = [...log, row];
  validateLog(next);
  const current = index.get(row.pairId)?.digest ?? null;
  if (row.verdict !== "undo" && current !== row.evidenceDigest) {
    throw new ReviewRefusal("stale_decision", [{ seq: row.seq, pairId: row.pairId, decided: row.evidenceDigest, current }]);
  }
  return Object.freeze(next);
}
