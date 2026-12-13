// engram.carrier/0.1.0 — carrier seal and facet digests (P1).
// Design: r2 §2, r4 §2.4/§3, r5 §2.2/§2.6/§3/§6, owner decision 13/12 (0.1.0).
import { canonicalBytes, digestOfPreimage, sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "./port.js";
import { deepFreeze, invalid, isRecord, refuse } from "./check-internal.js";
import { checkKeyTuples } from "./keys.js";
import { checkDigest, checkNonBlank } from "./contract-views.js";
import { validSemanticSubgraph, validViewDocument } from "./carrier-projection.js";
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
export type { CarrierSemanticSubgraph, CarrierViewDocument } from "./carrier-projection.js";

function sealSnapshot(input: CarrierInput): CarrierSeal {
  const diagnostics: CodecDiagnostic[] = [];
  checkNonBlank(input.codec, "codec", diagnostics);
  checkNonBlank(input.viewId, "viewId", diagnostics);
  checkNonBlank(input.frame, "frame", diagnostics);
  checkDigest(input.documentDigest, "documentDigest", diagnostics);
  checkDigest(input.projectionDigest, "projectionDigest", diagnostics);

  if (!validSemanticSubgraph(input.semanticSubgraph)) {
    diagnostics.push(invalid("semanticSubgraph", "expected semantic entities and relations"));
  }
  if (!validViewDocument(input.viewDocument)) {
    diagnostics.push(invalid("viewDocument", "expected a view identifier and node and edge occurrences"));
  }

  const ranks = input.ranks ?? [];
  const rankVerdict = rankTable(ranks);
  if (rankVerdict.status !== "ok") diagnostics.push(...rankVerdict.diagnostics);

  const tupleVerdict = Array.isArray(input.tuples) && !input.tuples.some((tuple) => !isRecord(tuple))
    ? checkKeyTuples(input.tuples)
    : refuse([invalid("tuples", "tuples is an array of keyed occurrences")]);
  if (tupleVerdict.status !== "ok") diagnostics.push(...tupleVerdict.diagnostics);

  if (input.ledger !== undefined) {
    const ledgerVerdict = checkLedger(input.ledger, "ledger");
    if (ledgerVerdict.status !== "ok") diagnostics.push(...ledgerVerdict.diagnostics);
  }
  if (input.placements !== undefined && !validPlacements(input.placements)) {
    diagnostics.push(invalid("placements", "placements must map keys to valid boxes or waypoints"));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);

  const semantic = canonicalBytes(input.semanticSubgraph);
  const view = canonicalBytes(input.viewDocument);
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
  return { status: "ok", carrier: deepFreeze({ ...body, carrierDigest }) };
}

/** Seals a detached snapshot under its facet digests and `carrierDigest`. */
export function sealCarrier(input: CarrierInput): CarrierSeal {
  try {
    // Omit absent optionals before taking the snapshot used for validation and every digest.
    const { codec, viewId, frame, documentDigest, projectionDigest, semanticSubgraph, viewDocument,
      ranks, tuples, ledger, placements } = input;
    const snapshot = tryCanonicalBytes({
      codec, viewId, frame, documentDigest, projectionDigest, semanticSubgraph, viewDocument, tuples,
      ranks: ranks ?? [],
      ...(ledger === undefined ? {} : { ledger }),
      ...(placements === undefined ? {} : { placements }),
    });
    if (snapshot !== null) return sealSnapshot(JSON.parse(snapshot) as CarrierInput);
  } catch {
    return refuse([invalid("", "carrier could not be sealed")]);
  }
  return refuse([invalid("", "carrier input must be RFC 8785 JSON")]);
}
