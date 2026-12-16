// engram.drawio/0.1.0 — the draw.io writer (lot C1, r2 §2/§4, r5 §4.1).
// The picture is never the return path: each drawn object becomes one
// mxCell (value, style, geometry, parent, source, target, one occurrence
// key), and the sealed carrier rides in the `<mxfile>` metadata node.
import { tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { sealCarrier } from "../carrier.js";
import type { PivotCarrier } from "../carrier.js";
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "../carrier-projection.js";
import { invalid, isRecord, missing, refuse, unknownFields } from "../check-internal.js";
import { occurrenceKey } from "../keys.js";
import type { KeyedTuple } from "../keys.js";
import type { LedgerEntry } from "../ledger.js";
import { OBSERVATION_FORMAT, readObservation } from "../observation.js";
import type { ObservedObject } from "../observation.js";
import { compareCodePoints } from "../order.js";
import type { Baseline, DiagramInput, Refused } from "../port.js";
import type { Placement } from "../port-change.js";
import { writeXml } from "../xml-write.js";
import { DRAWIO_CARRIER_NODE, DRAWIO_FORMAT, DRAWIO_ID } from "./codec.js";
import { cellOf, checkCellObjects, element } from "./cell-write.js";

export interface DrawioEnvelope {
  readonly semanticSubgraph: CarrierSemanticSubgraph;
  readonly viewDocument: CarrierViewDocument;
  readonly documentDigest: string;
  readonly projectionDigest: string;
  readonly tuples: readonly KeyedTuple[];
  readonly ledger?: readonly LedgerEntry[];
  readonly placements?: Readonly<Record<string, Placement>>;
  readonly objects: readonly ObservedObject[];
}
const ENVELOPE_FIELDS = Object.freeze(["semanticSubgraph", "viewDocument", "documentDigest", "projectionDigest", "tuples", "ledger", "placements", "objects"] as const);
const ENVELOPE_REQUIRED = Object.freeze(["semanticSubgraph", "viewDocument", "documentDigest", "projectionDigest", "tuples", "objects"] as const);

function readEnvelope(value: unknown, path: string, diags: ReturnType<typeof invalid>[]): DrawioEnvelope | undefined {
  if (!isRecord(value)) { diags.push(invalid(path, "the envelope is an object")); return undefined; }
  unknownFields(value, ENVELOPE_FIELDS, path, diags);
  for (const field of ENVELOPE_REQUIRED) {
    if (!Object.hasOwn(value, field) || value[field] === undefined) diags.push(missing(`${path}.${field}`, `${field} is required`));
  }
  return diags.length === 0 ? (value as unknown as DrawioEnvelope) : undefined;
}

function derivedLedger(envelope: DrawioEnvelope): readonly LedgerEntry[] {
  if (envelope.ledger !== undefined) return envelope.ledger;
  return envelope.tuples
    .map((tuple) => Object.freeze({
      foreignId: `drawio:${tuple.key}`, key: tuple.key, viewId: tuple.viewId,
      recordRef: tuple.recordRef, n: tuple.n ?? 0, retired: false,
    }))
    .sort((left, right) => compareCodePoints(left.foreignId, right.foreignId));
}

type Placed = { readonly status: "ok"; readonly placements: Readonly<Record<string, Placement>> } | Refused;

function derivedPlacements(envelope: DrawioEnvelope, ledger: readonly LedgerEntry[]): Placed {
  if (envelope.placements !== undefined) return { status: "ok", placements: envelope.placements };
  const byForeign = new Map(ledger.map((entry) => [entry.foreignId, entry.key]));
  const placements: Record<string, Placement> = {};
  for (const object of envelope.objects) {
    if (object.placement === undefined) continue;
    const derived = object.ref === undefined ? undefined : occurrenceKey({ viewId: envelope.viewDocument.viewId, recordRef: object.ref });
    const key = byForeign.get(object.foreignId) ?? (derived?.status === "ok" ? derived.key : undefined);
    if (key === undefined) return refuse([invalid("objects", `no occurrence key for ${object.foreignId}`)]);
    placements[key] = object.placement;
  }
  return { status: "ok", placements };
}

export type DrawioEncode =
  | { readonly status: "ok"; readonly bytes: Uint8Array; readonly carrier: PivotCarrier;
      readonly objects: readonly ObservedObject[]; readonly baseline: Baseline }
  | Refused;

/** Writes one section: seals its carrier into the metadata node, one key per cell. */
export function encodeDrawioSection(sectionId: string, diagram: DiagramInput): DrawioEncode {
  const diags: ReturnType<typeof invalid>[] = [];
  const path = `diagrams.${sectionId}.envelope`;
  const envelope = readEnvelope(diagram.envelope, path, diags);
  if (envelope === undefined) return refuse(diags.length > 0 ? diags : [invalid(path, "the envelope is an object")]);
  if (envelope.tuples.some((tuple) => tuple.viewId !== envelope.viewDocument.viewId)) {
    diags.push(invalid(`${path}.tuples`, "every tuple names the envelope view"));
  }
  const ledger = derivedLedger(envelope);
  const placed = derivedPlacements(envelope, ledger);
  if (placed.status !== "ok") return placed;
  if (diags.length > 0) return refuse(diags);
  const sealed = sealCarrier({
    codec: DRAWIO_ID, viewId: envelope.viewDocument.viewId, frame: diagram.frame,
    documentDigest: envelope.documentDigest, projectionDigest: envelope.projectionDigest,
    semanticSubgraph: envelope.semanticSubgraph, viewDocument: envelope.viewDocument,
    ranks: diagram.ranks, tuples: envelope.tuples, ledger, placements: placed.placements,
  });
  if (sealed.status !== "ok") return sealed;
  const carrier = sealed.carrier;
  const read = readObservation({
    format: OBSERVATION_FORMAT, codec: DRAWIO_ID, sectionId,
    viewId: carrier.viewId, frame: carrier.frame, objects: envelope.objects,
  });
  if (read.status !== "ok") return read;
  const unfit = checkCellObjects(read.observation.objects);
  if (unfit !== undefined) return unfit;
  const carrierText = tryCanonicalBytes({ carrier, sectionId });
  if (carrierText === null) return refuse([invalid(path, "the carrier metadata is not RFC 8785 JSON")]);
  const keyByForeign = new Map(ledger.map((entry) => [entry.foreignId, entry.key]));
  const cells = read.observation.objects
    .map((object) => cellOf(object, keyByForeign))
    .sort((left, right) => compareCodePoints(left.attributes[0]!.value, right.attributes[0]!.value));
  const model = element("mxGraphModel", [
    ["dx", "0"], ["dy", "0"], ["grid", "1"], ["gridSize", "10"], ["guides", "1"],
    ["tooltips", "1"], ["connect", "1"], ["arrows", "1"], ["fold", "1"], ["page", "1"],
    ["pageScale", "1"], ["pageWidth", "827"], ["pageHeight", "1169"], ["math", "0"], ["shadow", "0"],
  ], [element("root", [], [
    element("mxCell", [["id", "0"]], []),
    element("mxCell", [["id", "1"], ["parent", "0"]], []),
    ...cells,
  ])]);
  const root = element("mxfile", [["format", DRAWIO_FORMAT], ["codec", DRAWIO_ID]], [
    element(DRAWIO_CARRIER_NODE, [["codec", DRAWIO_ID], ["sectionId", sectionId]], [carrierText]),
    element("diagram", [["id", `diagram-${sectionId}`], ["name", sectionId]], [model]),
  ]);
  const written = writeXml(root);
  if (written.status !== "ok") return written;
  const baseline: Baseline = {
    sectionId, viewId: carrier.viewId, documentDigest: carrier.documentDigest,
    projectionDigest: carrier.projectionDigest, semanticDigest: carrier.semanticDigest, viewDigest: carrier.viewDigest,
  };
  return { status: "ok", bytes: written.bytes, carrier, objects: read.observation.objects, baseline };
}
