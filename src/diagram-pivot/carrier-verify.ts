// engram.carrier/0.1.0 — carrier integrity verification (P1).
import { digestOfPreimage, sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { Baseline, CodecDiagnostic, Rank } from "./port.js";
import { isRecord } from "./check-internal.js";
import { DIGEST_PATTERN, checkKeyTuples } from "./keys.js";
import type { KeyedTuple } from "./keys.js";
import { checkLedger } from "./ledger.js";
import { rankTable } from "./ranks.js";
import { validSemanticSubgraph, validViewDocument } from "./carrier-projection.js";
import {
  CARRIER_FIELDS,
  CARRIER_FORMAT,
  CARRIER_REQUIRED,
  mismatch,
  unverified,
  validPlacements,
} from "./carrier-types.js";
import type { CarrierVerification, PivotCarrier } from "./carrier-types.js";

function parseCanonical(text: unknown): { readonly ok: true; readonly parsed: unknown } | { readonly ok: false } {
  if (typeof text !== "string") return { ok: false };
  try {
    const parsed: unknown = JSON.parse(text);
    return tryCanonicalBytes(parsed) === text ? { ok: true, parsed } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function checkExpected(carrier: PivotCarrier, expected: Partial<Baseline>, out: CodecDiagnostic[]): void {
  for (const f of ["viewId", "documentDigest", "projectionDigest", "semanticDigest", "viewDigest"] as const) {
    if (expected[f] !== undefined && carrier[f] !== expected[f]) {
      out.push(mismatch(f, `${f} disagrees with expected baseline`));
    }
  }
}

function checkCarrier(carrier: unknown, expected?: Partial<Baseline>): CarrierVerification {
  if (carrier === null || carrier === undefined) {
    return unverified([{ kind: "unverified", code: "codec-carrier-missing", message: "carrier is missing", path: "" }]);
  }
  if (!isRecord(carrier)) return unverified([mismatch("", "carrier must be an object")]);
  const diags: CodecDiagnostic[] = [];
  for (const k of Object.keys(carrier)) {
    if (!(CARRIER_FIELDS as readonly string[]).includes(k)) diags.push(mismatch(k, `unknown carrier field: ${k}`));
  }
  for (const f of CARRIER_REQUIRED) {
    if (!Object.hasOwn(carrier, f) || carrier[f] === undefined) diags.push(mismatch(f, `missing carrier field: ${f}`));
  }
  if (carrier.format !== CARRIER_FORMAT) diags.push(mismatch("format", `format must be ${CARRIER_FORMAT}`));
  for (const f of ["codec", "viewId", "frame"] as const) {
    if (typeof carrier[f] !== "string" || (carrier[f] as string).trim().length === 0) diags.push(mismatch(f, `${f} is non-blank`));
  }
  for (const f of ["documentDigest", "projectionDigest", "semanticDigest", "viewDigest", "geometryDigest", "carrierDigest"] as const) {
    if (typeof carrier[f] !== "string" || !DIGEST_PATTERN.test(carrier[f] as string)) diags.push(mismatch(f, `${f} is 64-hex`));
  }
  if (diags.length > 0) return unverified(diags);

  const { carrierDigest: claimed, ...withoutDigest } = carrier;
  const canonicalBody = tryCanonicalBytes(withoutDigest);
  if (canonicalBody === null || sha256Hex(canonicalBody) !== claimed) {
    return unverified([mismatch("carrierDigest", "carrierDigest does not seal carrier bytes")]);
  }
  const sem = parseCanonical(carrier.semantic);
  const view = parseCanonical(carrier.view);
  if (!sem.ok) diags.push(mismatch("semantic", "semantic is not RFC 8785 canonical JSON"));
  if (!view.ok) diags.push(mismatch("view", "view is not RFC 8785 canonical JSON"));
  if (sem.ok && sha256Hex(carrier.semantic as string) !== carrier.semanticDigest) {
    diags.push(mismatch("semanticDigest", "semanticDigest mismatch"));
  } else if (sem.ok && !validSemanticSubgraph(sem.parsed)) {
    diags.push(mismatch("semantic", "invalid semantic subgraph"));
  }
  const rankRes = rankTable(carrier.ranks as readonly Rank[]);
  if (rankRes.status !== "ok") diags.push(mismatch("ranks", "ranks invalid"));
  if (view.ok && rankRes.status === "ok" && digestOfPreimage([view.parsed, carrier.ranks]) !== carrier.viewDigest) {
    diags.push(mismatch("viewDigest", "viewDigest mismatch"));
  } else if (view.ok && !validViewDocument(view.parsed)) {
    diags.push(mismatch("view", "invalid view document"));
  }
  if (carrier.placements !== undefined && !validPlacements(carrier.placements)) {
    diags.push(mismatch("placements", "invalid placements"));
  } else if (digestOfPreimage(carrier.placements ?? {}) !== carrier.geometryDigest) {
    diags.push(mismatch("geometryDigest", "geometryDigest mismatch"));
  }
  if (!Array.isArray(carrier.tuples) || carrier.tuples.some((tuple) => !isRecord(tuple))
    || checkKeyTuples(carrier.tuples as readonly KeyedTuple[]).status !== "ok") {
    diags.push(mismatch("tuples", "tuple key verification failed"));
  }
  if (carrier.ledger !== undefined) {
    const ledgerRes = checkLedger(carrier.ledger, "ledger");
    if (ledgerRes.status === "unverified") diags.push(...ledgerRes.diagnostics);
    else if (ledgerRes.status === "refused") diags.push(mismatch("ledger", "ledger invalid"));
  }
  if (expected) checkExpected(carrier as unknown as PivotCarrier, expected, diags);
  return diags.length === 0 ? { status: "ok", carrier: carrier as unknown as PivotCarrier } : unverified(diags);
}

/** Verifies carrier integrity and facet digests; malformed carriers are unverified. */
export function verifyCarrier(carrier: unknown, expected?: Partial<Baseline>): CarrierVerification {
  try {
    return checkCarrier(carrier, expected);
  } catch {
    return unverified([mismatch("", "carrier could not be verified")]);
  }
}
