// Verify ranked facets for P5 before using the P1 reader for the shared fields.
import { digestOfPreimage, parseCanonicalJsonObject, sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { verifyCarrier } from "./carrier-verify.js";
import { mismatch, unverified } from "./carrier-types.js";
import type { CarrierVerification, PivotCarrier } from "./carrier-types.js";
import { isRecord } from "./check-internal.js";
import { checkKeyTuples, occurrenceKey } from "./keys.js";
import { checkLedger } from "./ledger.js";
import { readRankRows } from "./ranks.js";
import type { KeyedTuple } from "./keys.js";

function failed(path: string, message: string): CarrierVerification {
  return unverified([mismatch(path, message)]);
}

function hasRanks(value: Record<string, unknown>): boolean {
  return [value.ranks, value.tuples, value.ledger].some((rows) =>
    Array.isArray(rows) && rows.some((row) =>
      isRecord(row) && [row.n, row.highWater].some((rank) => typeof rank === "number" && rank > 0)));
}

export function verifyDiffCarrier(value: unknown): CarrierVerification {
  if (!isRecord(value)) return verifyCarrier(value);
  if (!Array.isArray(value.tuples) || !Array.from(value.tuples).every(isRecord)) {
    return failed("tuples", "tuples must be an array of occurrence tuples");
  }
  if (!hasRanks(value)) return verifyCarrier(value);

  const { carrierDigest, ...body } = value;
  const bytes = tryCanonicalBytes(body);
  if (bytes === null || sha256Hex(bytes) !== carrierDigest) {
    return failed("carrierDigest", "carrierDigest does not seal carrier bytes");
  }
  const view = typeof value.view === "string" ? parseCanonicalJsonObject(value.view) : undefined;
  if (!view?.ok) return failed("view", "view is not an RFC 8785 canonical object");
  const ranks = readRankRows(value.ranks, true);
  if (ranks.status !== "ok") return failed("ranks", "ranks invalid");
  if (digestOfPreimage([view.value, value.ranks]) !== value.viewDigest) {
    return failed("viewDigest", "viewDigest mismatch");
  }
  const tuples = value.tuples as readonly KeyedTuple[];
  if (checkKeyTuples(tuples, true).status !== "ok") {
    return failed("tuples", "tuple key verification failed");
  }
  if (typeof value.viewId !== "string") return failed("viewId", "viewId must be a string");
  const live = new Set<string>();
  for (const row of ranks.table.values()) {
    for (const n of row.live) {
      const occurrence = occurrenceKey({ viewId: value.viewId, recordRef: row.recordRef, n }, true);
      if (occurrence.status !== "ok") return failed("ranks", "rank has no valid occurrence key");
      live.add(occurrence.key);
    }
  }
  for (const tuple of tuples) {
    if (tuple.viewId !== value.viewId) continue;
    if ((ranks.table.has(tuple.recordRef) || (tuple.n ?? 0) > 0) && !live.delete(tuple.key)) {
      return failed("tuples", "tuple does not identify a declared live rank");
    }
  }
  if (live.size > 0) return failed("tuples", "a declared live rank has no tuple");
  if (value.ledger !== undefined) {
    const ledger = checkLedger(value.ledger, "ledger", true);
    if (ledger.status === "unverified") return unverified(ledger.diagnostics);
    if (ledger.status === "refused") return failed("ledger", "ledger invalid");
  }

  // Give the rank-zero verifier a copy without the facets checked above.
  const { ledger: _ledger, ...withoutLedger } = body;
  const shared = { ...withoutLedger, ranks: [], tuples: [], viewDigest: digestOfPreimage([view.value, []]) };
  const checked = verifyCarrier({ ...shared, carrierDigest: digestOfPreimage(shared) });
  return checked.status === "ok" ? { status: "ok", carrier: value as unknown as PivotCarrier } : checked;
}
