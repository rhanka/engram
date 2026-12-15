// engram.carrier-json/0.1.0 — the reference codec (lot E3, r3 line 73).
// It writes the carrier alone, bijective by construction: a canonical JSON
// file holding the sealed baseline carrier and the current scene objects.
// The envelope is the carrier input plus those objects; the ledger and the
// placements are derived from the tuples and objects when not carried.
import { tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { sealCarrier } from "../carrier.js";
import type { PivotCarrier } from "../carrier.js";
import { validSemanticSubgraph, validViewDocument } from "../carrier-projection.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "../carrier-projection.js";
import { CODEC_PORT_CONTRACT } from "../codes.js";
import { deepFreeze, invalid, isRecord, missing, refuse, unknownFields } from "../check-internal.js";
import { ENVELOPE_FIELDS, ENVELOPE_REQUIRED, derivedLedger, derivedPlacements } from "./envelope.js";
import type { CarrierJsonEnvelope } from "./envelope.js";
import { detachHostValue } from "./host-input.js";
import { OBSERVATION_FORMAT, readObservation } from "../observation.js";
import type { ObservedObject } from "../observation.js";
import type { Baseline, CodecDescriptor, CodecDiagnostic, DiagramInput, Refused } from "../port.js";

export type { CarrierJsonEnvelope } from "./envelope.js";

export const CARRIER_JSON_FORMAT = "engram.carrier-json/0.1.0" as const;
export const CARRIER_JSON_ID = "carrier-json" as const;

export const CARRIER_JSON_DESCRIPTOR: CodecDescriptor = Object.freeze({
  id: CARRIER_JSON_ID, name: "Carrier JSON", version: "0.1.0",
  contract: CODEC_PORT_CONTRACT, directions: Object.freeze(["import", "export"] as const),
  needsShapes: false, pivot: "full", graphical: "native", repeats: false,
});
/**
 * The `R` ids this codec proves: record identity, a drawn record's label, the
 * file's canonical bytes. `pivot: "full"` above means lossless within this
 * declared carrier scope only (r3: the file alone returns the document and
 * view byte-equal) — the sealed carrier plus its scene objects. It is not
 * support for the 28-row ontology: a host reads these rows, never the class.
 */
export const CARRIER_JSON_ONTOLOGY: readonly string[] = Object.freeze(["R06", "R11", "R27"]);

function readEnvelope(value: unknown, path: string, diags: CodecDiagnostic[]): CarrierJsonEnvelope | undefined {
  if (!isRecord(value)) { diags.push(invalid(path, "the envelope is an object")); return undefined; }
  unknownFields(value, ENVELOPE_FIELDS, path, diags);
  for (const field of ENVELOPE_REQUIRED) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) diags.push(missing(`${path}.${field}`, `${field} is required`));
  }
  // Types before any access: a present-but-null field (tuples, viewDocument,
  // ledger) must refuse here, never throw in the derivation that reads it.
  if (value.semanticSubgraph !== undefined && !validSemanticSubgraph(value.semanticSubgraph)) {
    diags.push(invalid(`${path}.semanticSubgraph`, "semanticSubgraph is a semantic subgraph"));
  }
  if (value.viewDocument !== undefined && !validViewDocument(value.viewDocument)) {
    diags.push(invalid(`${path}.viewDocument`, "viewDocument is a view document"));
  }
  const recordArray = (field: string): boolean =>
    value[field] === undefined || (Array.isArray(value[field]) && (value[field] as unknown[]).every(isRecord));
  if (!recordArray("tuples")) diags.push(invalid(`${path}.tuples`, "tuples is an array of keyed occurrences"));
  if (!recordArray("objects")) diags.push(invalid(`${path}.objects`, "objects is an array of observed objects"));
  if (!recordArray("ledger")) diags.push(invalid(`${path}.ledger`, "ledger is an array of binding entries"));
  if (value.placements !== undefined && !isRecord(value.placements)) {
    diags.push(invalid(`${path}.placements`, "placements is a record of placements"));
  }
  return diags.length === 0 ? (value as unknown as CarrierJsonEnvelope) : undefined;
}

export type CarrierEncode =
  | { readonly status: "ok"; readonly bytes: Uint8Array; readonly carrier: PivotCarrier;
      readonly objects: readonly ObservedObject[]; readonly baseline: Baseline }
  | Refused;

/** Writes one section: seals its carrier and holds the scene objects beside it. */
export function encodeCarrierJson(sectionId: string, diagram: DiagramInput): CarrierEncode {
  const path = `diagrams.${String(sectionId)}.envelope`;
  try {
    return encodeSection(sectionId, diagram, path);
  } catch {
    // The diagram is host input: a closed result, never an unhandled throw.
    return refuse([invalid(path, "the diagram could not be read")]);
  }
}

function encodeSection(sectionId: string, diagram: DiagramInput, path: string): CarrierEncode {
  const diags: CodecDiagnostic[] = [];
  const host = detachHostValue(diagram.envelope);
  if (!host.ok) return refuse([invalid(path, "the envelope is a plain JSON value")]);
  const envelope = readEnvelope(host.value, path, diags);
  if (envelope === undefined) return refuse(diags.length > 0 ? diags : [invalid(path, "the envelope is an object")]);
  if (envelope.tuples.some((tuple) => tuple.viewId !== envelope.viewDocument.viewId)) {
    diags.push(invalid(`${path}.tuples`, "every tuple names the envelope view"));
  }
  const ledger = derivedLedger(envelope);
  const placed = derivedPlacements(envelope, ledger);
  if (placed.status !== "ok") return placed;
  if (diags.length > 0) return refuse(diags);
  const sealed = sealCarrier({
    codec: CARRIER_JSON_ID, viewId: envelope.viewDocument.viewId, frame: diagram.frame,
    documentDigest: envelope.documentDigest, projectionDigest: envelope.projectionDigest,
    semanticSubgraph: envelope.semanticSubgraph, viewDocument: envelope.viewDocument,
    ranks: diagram.ranks, tuples: envelope.tuples, ledger, placements: placed.placements,
  });
  if (sealed.status !== "ok") return sealed;
  const carrier = sealed.carrier;
  const read = readObservation({
    format: OBSERVATION_FORMAT, codec: CARRIER_JSON_ID, sectionId,
    viewId: carrier.viewId, frame: carrier.frame, objects: envelope.objects,
  });
  if (read.status !== "ok") return read;
  // The carrier has no style slot, so a styled object could not be verified
  // on import: refuse it here instead of reporting it written losslessly.
  if (read.observation.objects.some((object) => object.style !== undefined)) {
    return refuse([invalid(`${path}.objects`, "carrier-json carries no style: a styled object cannot be verified")]);
  }
  // The objects the codec returns are the objects it wrote: a detached copy,
  // so the caller's envelope can never rewrite the result it was handed.
  const hostObjects = detachHostValue(read.observation.objects);
  if (!hostObjects.ok) return refuse([invalid(`${path}.objects`, "the objects are not RFC 8785 JSON")]);
  const objects = hostObjects.value as readonly ObservedObject[];
  const text = tryCanonicalBytes({
    format: CARRIER_JSON_FORMAT, codec: CARRIER_JSON_ID, sectionId, carrier, objects,
  });
  if (text === null) return refuse([invalid(path, "the carrier file is not RFC 8785 JSON")]);
  const baseline: Baseline = {
    sectionId, viewId: carrier.viewId, documentDigest: carrier.documentDigest,
    projectionDigest: carrier.projectionDigest, semanticDigest: carrier.semanticDigest, viewDigest: carrier.viewDigest,
  };
  return { status: "ok", bytes: new TextEncoder().encode(text), carrier, objects: deepFreeze(objects), baseline };
}

// Reading a file back lives in `import.ts` with `importFile`.
