// engram.carrier/0.1.0 — carrier seal and facet digests (P1).
// Design: r2 §2, r4 §2.4/§3, r5 §2.2/§2.6/§3/§6, owner decision 13/12 (0.1.0).
import { digestOfPreimage, sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "./port.js";
import { invalid, refuse } from "./check-internal.js";
import { DIGEST_PATTERN, checkKeyTuples } from "./keys.js";
import { checkLedger } from "./ledger.js";
import { rankTable } from "./ranks.js";
import {
  CARRIER_FORMAT,
  validPlacements,
} from "./carrier-types.js";
import type { CarrierInput, CarrierSeal, PivotCarrier } from "./carrier-types.js";

export * from "./carrier-facets.js";
export { verifyCarrier } from "./carrier-verify.js";
export {
  CARRIER_FIELDS,
  CARRIER_FORMAT,
  CARRIER_REQUIRED,
} from "./carrier-types.js";
export type {
  CarrierInput,
  CarrierSeal,
  CarrierVerification,
  PivotCarrier,
} from "./carrier-types.js";

function checkNonBlank(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(invalid(path, `${path} is a non-empty string`));
  }
}

function checkDigestField(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value)) {
    diagnostics.push(invalid(path, `${path} is 64 lower-case hex characters`));
  }
}

/** Seals a carrier under its facet digests and `carrierDigest`. */
export function sealCarrier(input: CarrierInput): CarrierSeal {
  const diagnostics: CodecDiagnostic[] = [];
  checkNonBlank(input.codec, "codec", diagnostics);
  checkNonBlank(input.viewId, "viewId", diagnostics);
  checkNonBlank(input.frame, "frame", diagnostics);
  checkDigestField(input.documentDigest, "documentDigest", diagnostics);
  checkDigestField(input.projectionDigest, "projectionDigest", diagnostics);

  const semantic = tryCanonicalBytes(input.semanticSubgraph);
  if (semantic === null) diagnostics.push(invalid("semanticSubgraph", "semanticSubgraph is not RFC 8785 JSON"));
  const view = tryCanonicalBytes(input.viewDocument);
  if (view === null) diagnostics.push(invalid("viewDocument", "viewDocument is not RFC 8785 JSON"));

  const ranks = input.ranks ?? [];
  const rankVerdict = rankTable(ranks);
  if (rankVerdict.status !== "ok") diagnostics.push(...rankVerdict.diagnostics);

  const tupleVerdict = Array.isArray(input.tuples)
    ? checkKeyTuples(input.tuples)
    : refuse([invalid("tuples", "tuples is an array")]);
  if (tupleVerdict.status !== "ok") diagnostics.push(...tupleVerdict.diagnostics);

  if (input.ledger !== undefined) {
    const ledgerVerdict = checkLedger(input.ledger, "ledger");
    if (ledgerVerdict.status !== "ok") diagnostics.push(...ledgerVerdict.diagnostics);
  }
  if (input.placements !== undefined && !validPlacements(input.placements)) {
    diagnostics.push(invalid("placements", "placements must map keys to valid boxes or waypoints"));
  }
  if (diagnostics.length > 0 || semantic === null || view === null) return refuse(diagnostics);

  const body: Omit<PivotCarrier, "carrierDigest"> = {
    format: CARRIER_FORMAT,
    codec: input.codec,
    viewId: input.viewId,
    frame: input.frame,
    documentDigest: input.documentDigest,
    projectionDigest: input.projectionDigest,
    semanticDigest: sha256Hex(semantic),
    viewDigest: digestOfPreimage([input.viewDocument, ranks]),
    geometryDigest: digestOfPreimage(input.placements ?? {}),
    semantic,
    view,
    ranks,
    tuples: input.tuples,
    ...(input.ledger === undefined ? {} : { ledger: input.ledger }),
    ...(input.placements === undefined ? {} : { placements: input.placements }),
  };
  const carrierDigest = digestOfPreimage(body);
  return { status: "ok", carrier: Object.freeze({ ...body, carrierDigest }) };
}
