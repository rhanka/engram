// engram.sparx-carrier/0.1 — recognition, framing and verification of a carrier text (D1, D2, lot L1).
// The notes or documentation text of the reserved Artifact: a header line naming the envelope
// digest, then base64url of the canonical envelope at 76 columns. An absent header marker is
// `carrier-missing`; a recognised payload that does not verify is `carrier-unverified` (N2).
// D2's facets, digests, viewId and orderings are re-derived from the records, never read off the envelope.
import { canonicalBytes, digestOfPreimage, sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "./port.js";
import { isRecord } from "./check-internal.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import { DIGEST_PATTERN } from "./keys.js";
import { verifyCarrier } from "./carrier.js";
import type { PivotCarrier } from "./carrier.js";
import { mismatch } from "./carrier-types.js";
import type { CarrierSemanticSubgraph } from "./carrier-projection.js";
import {
  SPARX_CARRIER_MARKER, SPARX_CARRIER_NAME, SPARX_CODEC_ID, SPARX_ENVELOPE_FIELDS, SPARX_ENVELOPE_FORMAT,
  SPARX_FRAME, SPARX_FRAME_COLUMNS, SPARX_NOT_COVERED, checkRows, projectOf, rolesAgree,
} from "./sparx-carrier.js";
import type { Projection } from "./sparx-carrier.js";
import type { KeyedTuple } from "./keys.js";
import type { SparxCarrierEnvelope, SparxRead, SparxVerification } from "./sparx-carrier.js";

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function unverified(diagnostics: readonly CodecDiagnostic[]): { readonly status: "unverified"; readonly diagnostics: readonly CodecDiagnostic[] } {
  return { status: "unverified", diagnostics: sortDiagnostics(diagnostics) };
}

const idOrder = (left: { readonly id: string }, right: { readonly id: string }): number => compareCodePoints(left.id, right.id);
const rowIdOf = (row: unknown): string => (isRecord(row) && typeof row.engram_id === "string" ? row.engram_id : "");

/**
 * B1/M1: the facets, digests, viewId and orderings D2 fixes at the seal, re-derived from the records —
 * so an envelope whose digests are all re-minted still reads unverified when one of them changed.
 */
function checkFacets(carrier: PivotCarrier, projection: Projection, rows: readonly unknown[], semantic: CarrierSemanticSubgraph): CodecDiagnostic[] {
  const diags: CodecDiagnostic[] = [];
  if (carrier.codec !== SPARX_CODEC_ID) diags.push(mismatch("carrier.codec", `codec must be ${SPARX_CODEC_ID}`));
  if (carrier.frame !== SPARX_FRAME) diags.push(mismatch("carrier.frame", `frame must be ${SPARX_FRAME}`));
  if (carrier.ranks.length !== 0) diags.push(mismatch("carrier.ranks", "ranks is empty"));
  if (carrier.placements !== undefined) diags.push(mismatch("carrier.placements", "placements is omitted"));
  if (carrier.geometryDigest !== digestOfPreimage({})) diags.push(mismatch("carrier.geometryDigest", "geometryDigest seals the empty placement map"));
  if (carrier.documentDigest !== sha256Hex(canonicalBytes([carrier.semanticDigest, carrier.viewDigest]))) {
    diags.push(mismatch("carrier.documentDigest", "documentDigest seals the two facet digests"));
  }
  if (carrier.projectionDigest !== digestOfPreimage([carrier.viewId, carrier.viewDigest])) {
    diags.push(mismatch("carrier.projectionDigest", "projectionDigest seals viewId and viewDigest"));
  }
  if (carrier.viewId !== projection.view.viewId) diags.push(mismatch("carrier.viewId", "viewId is not the one recomputed from the records"));
  const sortedSemantic = { entities: [...semantic.entities].sort(idOrder), relations: [...semantic.relations].sort(idOrder) };
  if (canonicalBytes(sortedSemantic) !== carrier.semantic) diags.push(mismatch("carrier.semantic", "semantic entities and relations are sorted by id"));
  if (canonicalBytes([...rows].sort((left, right) => compareCodePoints(rowIdOf(left), rowIdOf(right)))) !== canonicalBytes(rows)) {
    diags.push(mismatch("rows", "rows are sorted by engram_id"));
  }
  return diags;
}

/** D2: the generic carrier first, then the facets and digests the seal fixes, then the one-to-one over rows, tuples and view. */
function checkEnvelope(value: unknown): SparxVerification {
  if (!isRecord(value)) return unverified([mismatch("", "the envelope is an object")]);
  const fields = Object.keys(value);
  if (fields.length !== SPARX_ENVELOPE_FIELDS.length || !SPARX_ENVELOPE_FIELDS.every((field) => fields.includes(field))) {
    return unverified([mismatch("", "the envelope carries exactly its five fields")]);
  }
  if (value.format !== SPARX_ENVELOPE_FORMAT) return unverified([mismatch("format", `format must be ${SPARX_ENVELOPE_FORMAT}`)]);
  const verified = verifyCarrier(value.carrier);
  if (verified.status !== "ok") return unverified(verified.diagnostics);
  const carrier = verified.carrier;
  const rows = value.rows;
  const notCovered = value.notCovered;
  if (!Array.isArray(rows)) return unverified([mismatch("rows", "rows is an array of sealed rows")]);
  if (!Array.isArray(notCovered) || notCovered.length !== SPARX_NOT_COVERED.length
    || notCovered.some((fact, index) => fact !== SPARX_NOT_COVERED[index])) {
    return unverified([mismatch("notCovered", "notCovered is the sealed exclusion list, in the sealed order")]);
  }
  if (typeof value.envelopeDigest !== "string" || !DIGEST_PATTERN.test(value.envelopeDigest)) {
    return unverified([mismatch("envelopeDigest", "envelopeDigest is 64 lower-case hex")]);
  }
  if (digestOfPreimage({ carrier, rows, notCovered }) !== value.envelopeDigest) {
    return unverified([mismatch("envelopeDigest", "envelopeDigest does not seal the carrier, its rows and notCovered")]);
  }
  const semantic = JSON.parse(carrier.semantic) as CarrierSemanticSubgraph;
  const projection = rolesAgree(semantic) ? projectOf(semantic) : undefined;
  if (projection === undefined) return unverified([mismatch("carrier", "the carrier's records do not project one-to-one")]);
  const tuples = (carrier.tuples as readonly KeyedTuple[]).map((tuple) => ({ ...tuple, n: tuple.n ?? 0 }));
  const diags: CodecDiagnostic[] = checkFacets(carrier, projection, rows, semantic);
  if (canonicalBytes(projection.view) !== carrier.view) diags.push(mismatch("view", "view occurrences are not the sealed one-to-one set"));
  if (canonicalBytes(tuples) !== canonicalBytes(projection.tuples)) diags.push(mismatch("tuples", "tuples are not the derived one-to-one set"));
  diags.push(...checkRows(rows, projection));
  return diags.length === 0 ? { status: "ok", envelope: value as unknown as SparxCarrierEnvelope } : unverified(diags);
}

/** D2: verifies a parsed envelope — its carrier, the facets the seal fixes, its digest and its bijection. */
export function verifySparxCarrier(envelope: unknown): SparxVerification {
  try {
    return checkEnvelope(envelope);
  } catch {
    return unverified([mismatch("", "the envelope could not be verified")]);
  }
}

/** D1: the header marker of a notes or documentation text, read as whitespace-separated tokens (D2). */
function tokensOf(text: unknown): readonly string[] | undefined {
  if (typeof text !== "string") return undefined;
  const tokens = text.trim().split(/\s+/).filter((token) => token.length > 0);
  return tokens[0] === SPARX_CARRIER_MARKER ? tokens : undefined;
}

/** D1: recognition is the reserved name plus the header marker, never the name alone. */
export function recognisesSparxCarrier(name: unknown, text: unknown): boolean {
  return name === SPARX_CARRIER_NAME && tokensOf(text) !== undefined;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let encoded = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const size = Math.min(3, bytes.length - index);
    const chunk = ((bytes[index] ?? 0) << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    for (let group = 0; group <= size; group += 1) encoded += BASE64URL[(chunk >> (18 - 6 * group)) & 63];
  }
  return encoded;
}

function base64UrlDecode(text: string): Uint8Array | undefined {
  if (text.length % 4 === 1 || [...text].some((char) => !BASE64URL.includes(char))) return undefined;
  const bytes: number[] = [];
  for (let index = 0; index < text.length; index += 4) {
    const group = text.slice(index, index + 4);
    const fill = 6 * (4 - group.length);
    const chunk = [...group].map((char) => BASE64URL.indexOf(char)).reduce((acc, value) => (acc << 6) | value, 0) << fill;
    bytes.push((chunk >> 16) & 255);
    if (group.length > 2) bytes.push((chunk >> 8) & 255);
    if (group.length > 3) bytes.push(chunk & 255);
  }
  return new Uint8Array(bytes);
}

/** D2: the header line, then the canonical envelope bytes as base64url at 76 columns. */
export function frameSparxCarrier(envelope: SparxCarrierEnvelope): string {
  try {
    const encoded = base64UrlEncode(new TextEncoder().encode(canonicalBytes(envelope)));
    const lines: string[] = [`${SPARX_CARRIER_MARKER} ${envelope.envelopeDigest}`];
    for (let index = 0; index < encoded.length; index += SPARX_FRAME_COLUMNS) lines.push(encoded.slice(index, index + SPARX_FRAME_COLUMNS));
    return lines.join("\n");
  } catch {
    return "";
  }
}

/** D1/D2: reads a payload text — no header marker is `carrier-missing`, any other fault `carrier-unverified`. */
export function readSparxCarrier(text: unknown): SparxRead {
  try {
    const tokens = tokensOf(text);
    if (tokens === undefined) return { status: "missing" };
    const claimed = tokens[1];
    const bytes = claimed !== undefined && DIGEST_PATTERN.test(claimed) ? base64UrlDecode(tokens.slice(2).join("")) : undefined;
    if (bytes === undefined) return unverified([mismatch("", "the header names a digest and a base64url payload")]);
    const decoded = new TextDecoder().decode(bytes);
    let parsed: unknown;
    try {
      parsed = JSON.parse(decoded);
    } catch {
      return unverified([mismatch("", "the payload is not JSON")]);
    }
    if (tryCanonicalBytes(parsed) !== decoded) return unverified([mismatch("", "the payload is not RFC 8785 canonical JSON")]);
    const checked = checkEnvelope(parsed);
    if (checked.status !== "ok") return checked;
    if (checked.envelope.envelopeDigest !== claimed) {
      return unverified([mismatch("envelopeDigest", "the header digest is not the sealed envelopeDigest")]);
    }
    return checked;
  } catch {
    return unverified([mismatch("", "the carrier text could not be read")]);
  }
}
