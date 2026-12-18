import { check, count, schema, strings, text, compact } from "./check.js";

// A static response can itself be a slice. Do not pretend its first row is row zero.
export function candidatePage(raw, revision, proof, ids, offset, limit) {
  check(count(offset) && count(limit) && limit > 0);
  if (raw == null) return null;
  const { items, total, graph_hash, profile_hash, stale } = raw;
  check(Array.isArray(items));
  if (items.length === 0 && total === 0 && Object.keys(raw).length === 2) return null;
  check(schema(raw.schema, "ontology_reconciliation_candidates_response"));
  check(text(graph_hash) && text(profile_hash) && typeof stale === "boolean");
  check(count(total) && count(raw.offset) && count(raw.limit) && raw.limit > 0);
  check(raw.offset + items.length <= total && items.length <= raw.limit);
  const seen = new Set();
  const rows = items.map(item => {
    check(item != null);
    const { id, candidate_id, canonical_id, status, reasons, evidence_refs, shared_terms, score, tier } = item;
    check(text(id) && !seen.has(id) && ids.has(candidate_id) && ids.has(canonical_id));
    seen.add(id);
    check(tier === undefined || ["exact","fuzzy","structural"].includes(tier));
    check(text(status) && Number.isFinite(score) && strings(reasons) && strings(evidence_refs) && strings(shared_terms));
    const details = Object.entries({ ...item.score_breakdown, ...item.structural_basis })
      .map(([label, value]) => ({ label, value: String(value) }));
    return compact({ rowId: id, leftId: candidate_id, rightId: canonical_id, status, reasons, score, tier,
      sharedTerms: shared_terms, evidenceIds: evidence_refs, details });
  });
  const start = Math.max(offset, raw.offset);
  const end = Math.max(start, Math.min(raw.offset + items.length, offset + limit));
  const verified = proof.graphHash && proof.profileHash;
  const matches = graph_hash === proof.graphHash && profile_hash === proof.profileHash;
  return { revision, offset: start, limit, total, rows: rows.slice(start - raw.offset, end - raw.offset),
    coverage: items.length === total ? "complete" : "partial",
    freshness: stale ? "stale" : verified ? (matches ? "current" : "stale") : "unknown" };
}
