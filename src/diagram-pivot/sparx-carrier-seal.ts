// engram.sparx-carrier/0.1 — sealing one model-scoped carrier (D2, lot L1).
// Every seal input derives from the pivot, never from a file's natural model key:
// `viewId`, both digests, `ranks = []` and the envelope digest are recomputed here.
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../ontology-guardian/canonical.js";
import { deepFreeze, invalid, isRecord, refuse } from "./check-internal.js";
import { compareCodePoints } from "./order.js";
import { sealCarrier } from "./carrier.js";
import { validSemanticSubgraph } from "./carrier-projection.js";
import type { CarrierSemanticSubgraph } from "./carrier-projection.js";
import {
  SPARX_CODEC_ID, SPARX_ENVELOPE_FORMAT, SPARX_FRAME, SPARX_NOT_COVERED,
  checkRows, projectOf, rolesAgree,
} from "./sparx-carrier.js";
import type { SparxCarrierEnvelope, SparxCarrierRow, SparxRecordKind, SparxSeal, SparxSealInput } from "./sparx-carrier.js";

function sealSparx(input: SparxSealInput): SparxSeal {
  if (!isRecord(input) || !validSemanticSubgraph(input.semanticSubgraph) || !Array.isArray(input.rows)) {
    return refuse([invalid("semanticSubgraph", "expected a semantic subgraph and its rows")]);
  }
  if (!rolesAgree(input.semanticSubgraph)) {
    return refuse([invalid("semanticSubgraph.relations", "a relation's ends are exactly source then target")]);
  }
  const semantic: CarrierSemanticSubgraph = {
    entities: [...input.semanticSubgraph.entities].sort((left, right) => compareCodePoints(left.id, right.id)),
    relations: [...input.semanticSubgraph.relations].sort((left, right) => compareCodePoints(left.id, right.id)),
  };
  const projection = projectOf(semantic);
  if (projection === undefined) {
    return refuse([invalid("semanticSubgraph", "one id names two records, or an end names no carried element")]);
  }
  const minted: SparxCarrierRow[] = [];
  for (const row of input.rows as readonly unknown[]) {
    const key = isRecord(row) && typeof row.recordRef === "string" ? projection.keys.get(row.recordRef) : undefined;
    if (!isRecord(row) || key === undefined) return refuse([invalid("rows", "a row names no semantic record")]);
    minted.push({ engram_id: key, kind: row.kind as SparxRecordKind, engram_hash: row.engram_hash as string });
  }
  minted.sort((left, right) => compareCodePoints(left.engram_id, right.engram_id));
  const diags = checkRows(minted, projection);
  if (diags.length > 0) return refuse(diags);
  const semanticDigest0 = sha256Hex(canonicalBytes(semantic));
  const viewDigest0 = digestOfPreimage([projection.view, []]);
  const sealed = sealCarrier({
    codec: SPARX_CODEC_ID, viewId: projection.view.viewId, frame: SPARX_FRAME,
    documentDigest: sha256Hex(canonicalBytes([semanticDigest0, viewDigest0])),
    projectionDigest: digestOfPreimage([projection.view.viewId, viewDigest0]),
    semanticSubgraph: semantic, viewDocument: projection.view, ranks: [], tuples: projection.tuples,
  });
  if (sealed.status !== "ok") return sealed;
  const carrier = sealed.carrier;
  if (carrier.semanticDigest !== semanticDigest0 || carrier.viewDigest !== viewDigest0) {
    return refuse([invalid("carrier", "the recomputed facet digests disagree with the seal")]);
  }
  const rows = minted;
  const notCovered = [...SPARX_NOT_COVERED];
  const envelope: SparxCarrierEnvelope = deepFreeze({
    format: SPARX_ENVELOPE_FORMAT, carrier, rows, notCovered,
    envelopeDigest: digestOfPreimage({ carrier, rows, notCovered }),
  });
  return { status: "ok", envelope };
}

/** Seals the carrier of one model: its envelope, its rows and its facets, or a refusal. */
export function sealSparxCarrier(input: SparxSealInput): SparxSeal {
  try {
    return sealSparx(input);
  } catch {
    return refuse([invalid("", "the sparx carrier could not be sealed")]);
  }
}
