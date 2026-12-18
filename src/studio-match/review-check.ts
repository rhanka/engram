import { isProxy } from "node:util/types";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { record } from "./e2-validation.js";
import { grades } from "./evidence.js";
import { rank } from "./review-bands.js";
import { assemble, replayReview, type Effective } from "./review-replay.js";
import {
  refuseOnly, requireReview, type DecisionRecord, type ReviewedResult, type ReviewPair, type Verdict,
} from "./review-types.js";
import { dense, hex, indexPairs, key } from "./review-validate.js";

type Json = any;
const resultKeys = "aliases,conflicts,decisionDigest,orphaned,pairs,schema,stale";
const verdictOf: Record<string, Verdict> = { accepted: "accept", rejected: "reject", distinguished: "distinguish" };

/** Canonical bytes of both sides, equal and defined. */
function same(given: unknown, expected: unknown): boolean {
  const bytes = tryCanonicalBytes(given);
  return bytes !== null && bytes === tryCanonicalBytes(expected);
}

/** No proxy at any depth. Called once canonical JSON has excluded cycles and accessors. */
function proxyFree(value: unknown): boolean {
  return value === null || typeof value !== "object" || (!isProxy(value) && Object.values(value).every(proxyFree));
}

/** An inert copy: canonical JSON refuses holes, cycles, getters, Symbol keys, bigint and lone surrogates. */
function snapshot(result: unknown): Json {
  const bytes = tryCanonicalBytes(result);
  requireReview(bytes !== null && proxyFree(result), "invalid_result");
  const copy = JSON.parse(bytes);
  requireReview(record(copy) && Object.keys(copy).sort().join() === resultKeys, "invalid_result");
  requireReview(typeof copy.decisionDigest === "string" && hex.test(copy.decisionDigest), "invalid_result");
  for (const name of ["pairs", "aliases", "conflicts", "stale", "orphaned"]) requireReview(dense(copy[name]), "invalid_result");
  return copy;
}

/** The effective decision each row, stale entry and orphan declares, with seqs and digests checked. */
function declared(copy: Json, index: ReturnType<typeof indexPairs>): Map<string, Effective> {
  const accepts = new Set<unknown>(), rejects = new Set<unknown>(), stale = new Map<unknown, Json>();
  for (const conflict of copy.conflicts) {
    requireReview(record(conflict) && dense(conflict.accepts) && dense(conflict.rejects), "invalid_result");
    conflict.accepts.forEach((id: unknown) => accepts.add(id));
    conflict.rejects.forEach((id: unknown) => rejects.add(id));
  }
  for (const entry of copy.stale) {
    requireReview(record(entry), "invalid_result");
    stale.set(entry.pairId, entry);
  }
  const effective = new Map<string, Effective>(), seqs = new Set<number>();
  function add(pairId: string, seq: unknown, verdict: Verdict, digest: unknown) {
    requireReview(Number.isSafeInteger(seq) && (seq as number) > 0 && !seqs.has(seq as number), "invalid_result");
    requireReview(!effective.has(pairId) && typeof digest === "string" && hex.test(digest), "invalid_result");
    seqs.add(seq as number);
    effective.set(pairId, { seq: seq as number, verdict, evidenceDigest: digest });
  }
  for (const row of copy.pairs) {
    requireReview(record(row) && index.has(row.pairId), "invalid_result");
    const id: string = row.pairId, digest = index.get(id)!.digest;
    if (row.status === "stale") add(id, row.decision, "accept", stale.get(id)?.decided);
    else if (row.status === "conflict") {
      requireReview(accepts.has(id) !== rejects.has(id), "invalid_result");
      add(id, row.decision, accepts.has(id) ? "accept" : "reject", digest);
    } else if (Object.hasOwn(verdictOf, row.status)) add(id, row.decision, verdictOf[row.status]!, digest);
  }
  for (const orphan of copy.orphaned) {
    requireReview(record(orphan) && key(orphan.pairId) && !index.has(orphan.pairId), "invalid_result");
    add(orphan.pairId, orphan.seq, "reject", orphan.decided);
  }
  return effective;
}

/** Rebuilds the result from what it declares and compares it field by field. */
function recompute(result: unknown, index: ReturnType<typeof indexPairs>): void {
  const copy = snapshot(result), expected = assemble(index, declared(copy, index), copy.decisionDigest);
  requireReview(same({ ...copy, pairs: [] }, { ...expected, pairs: [] }), "invalid_result");
  requireReview(copy.pairs.length === expected.pairs.length, "invalid_result");
  expected.pairs.forEach((want, position) => {
    const row = copy.pairs[position];
    requireReview(same({ ...row, band: null }, { ...want, band: null }), "invalid_result");
    requireReview(row.band === null || grades.includes(row.band), "invalid_result");
    const exact = want.status === "unreviewed" || want.status === "stale";
    requireReview(exact ? row.band === want.band : rank(row.band) <= rank(want.band), "invalid_result");
  });
}

/**
 * Revalidates a reviewed or unreviewed result against the pairs it was built from.
 *
 * With the log, it replays it and requires the canonical bytes of the result to equal the replay:
 * every property of the result is checked, including the decision digest and each band.
 *
 * Without the log, it recomputes the result from what it declares: the effective decision of each
 * row (its status and seq; conflict rows take accept or reject from `conflicts`), of each stale
 * entry (seq and decided digest) and of each orphan. It rebuilds statuses, aliases, conflicts,
 * stale and orphaned lists, review reasons and band ceilings from those, and refuses any difference.
 * So it detects forged implied statuses, dropped or invented conflicts, rejects or aliases, a band
 * above its ceiling, an unreviewed or stale band other than the E2 band, tampered evidence or
 * digests, malformed or duplicate seqs, and malformed stale or orphan entries. It cannot detect,
 * since only the log holds them: a decision dropped or invented as a whole together with every
 * derived field, a reject swapped for a distinction inside a conflict, the verdict of a stale or
 * orphaned decision, whether `decisionDigest` and the orphans match a log, or a band lowered
 * below its ceiling (allowed: a host may display less than review allows).
 */
export function checkReviewed(result: ReviewedResult, pairs: readonly ReviewPair[], log?: readonly DecisionRecord[]): void {
  const index = indexPairs(pairs);
  if (log === undefined) return refuseOnly(recompute, "invalid_result")(result, index);
  const expected = replayReview(pairs, log);
  requireReview(same(snapshot(result), expected), "invalid_result");
}
