import { tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { sealCarrier, type PivotCarrier, type CarrierViewDocument } from "../carrier.js";
import { invalid, refuse } from "../check-internal.js";
import { PIVOT_PLACEMENT_FRAME } from "../contract-fields.js";
import { readFacts } from "../diff-facts.js";
import type { KeyedTuple } from "../keys.js";
import type { XmlElement } from "../xml-read.js";
import { originalBaseline } from "./baseline.js";
import { compact } from "./compact.js";
import type { Bindings, BoundCarrier, Drawing, Pptx, SectionRecord } from "./contracts.js";
import { tagDrawing } from "./tag-values.js";
import { fromEMU, sceneTransform } from "./transform.js";

const bad = (path: string, message: string) => refuse([invalid(path, message)]);

function child(item: XmlElement | undefined, name: string) {
  return item?.children.find((value): value is XmlElement => typeof value !== "string" && value.name === name);
}

function bound(carrier: PivotCarrier): carrier is BoundCarrier {
  return carrier.ledger !== undefined && carrier.placements !== undefined;
}

/** tagDrawing checks every emitted shape. Also require the converse for primaries. */
function complete(bindings: Bindings, drawing: Drawing, tuples: readonly KeyedTuple[], view: CarrierViewDocument): boolean {
  const { ids, slideId, ledger } = bindings;
  const edges = new Set(view.edges?.map(edge => edge.relation));
  const rows = new Map(ledger.map(row => [row.key, row]));
  const shapes = new Map<number, string>();
  for (const object of drawing.objects) {
    const nv = child(object, object.name === "p:cxnSp" ? "p:nvCxnSpPr" : "p:nvSpPr");
    const id = child(nv, "p:cNvPr")?.attributes.find(a => a.name === "id");
    shapes.set(Number(id?.value), object.name);
  }
  if (ledger.length !== tuples.length || Object.keys(ids.primary).length !== tuples.length
    || Object.keys(drawing.writtenEMU).length !== tuples.length) return false;
  if (Object.keys(drawing.styles).some(key => !rows.has(key))) return false;
  for (const { key, viewId, recordRef, n } of tuples) {
    const row = rows.get(key);
    const id = ids.primary[key];
    const written = drawing.writtenEMU[key];
    if (!row || row.retired || row.viewId !== viewId || row.recordRef !== recordRef || row.n !== n
      || !id || row.foreignId !== `${slideId}:${id}` || !written) return false;
    const edge = edges.has(recordRef);
    if (edge !== Object.hasOwn(ids.edgeLabels, key)) return false;
    if (edge !== ("waypoints" in written) || shapes.get(id) !== (edge ? "p:cxnSp" : "p:sp")) return false;
  }
  return true;
}

export const attach: Pptx["attach"] = (drawing, bindings, diagram) => {
  const { slot, slideKey, slideId, ledger, ids } = bindings;
  const { sectionId, frame } = slot;
  const { pivot, viewId, scene, ranks, erd, geometry } = diagram;
  const { forward, inverse, writtenEMU, parents, styles, approximations } = drawing;
  if (frame !== diagram.frame || geometry.frame !== PIVOT_PLACEMENT_FRAME || geometry.view !== viewId) {
    return bad("frame", "expected the requested frame and scene-pixel geometry for its view");
  }
  const transform = sceneTransform(scene, slot.boxEMU);
  if (transform.status !== "ok") return transform;
  if (tryCanonicalBytes([forward, inverse]) !== tryCanonicalBytes([transform.forward, transform.inverse])) {
    return bad("transform", "drawing transform disagrees with the scene and slot");
  }
  const projection = compact(pivot, viewId, ranks, ids.keyOf);
  if (projection.status !== "ok") return projection;
  const { tuples, semanticSubgraph, viewDocument } = projection;
  if (!complete(bindings, drawing, tuples, viewDocument)) return bad("bindings", "expected one live primary per drawn tuple");
  if (tryCanonicalBytes(parents) !== tryCanonicalBytes(projection.parents)) {
    return bad("parents", "drawing parents disagree with the projected nesting");
  }
  const baseline = originalBaseline(sectionId, diagram);
  if (baseline.status !== "ok") return baseline;
  const { original, context } = baseline;
  const { documentDigest, projectionDigest } = original;

  // P5 compares exact scene bytes. Quantisation has already happened at the drawing boundary.
  const restored = fromEMU(inverse, writtenEMU);
  if (restored.status !== "ok") return restored;
  const sealed = sealCarrier({
    codec: "pptx", viewId, frame, documentDigest, projectionDigest, semanticSubgraph, viewDocument,
    ranks, tuples, ledger, placements: restored.placements,
  });
  if (sealed.status !== "ok") return sealed;
  const { carrier } = sealed;
  if (!bound(carrier)) return bad("carrier", "missing sealed ledger or placements");
  const facts = readFacts(carrier, carrier.ledger);
  if (facts.status !== "ok") return bad("carrier", facts.diagnostics[0]!.message);
  const tagged = tagDrawing(drawing, bindings, diagram, carrier.carrierDigest);
  if ("status" in tagged) return tagged;
  const record: SectionRecord = {
    slideKey, slideId, sectionId, slot, scene, ids, ...(erd === undefined ? {} : { erd }),
    forward, inverse, writtenEMU, parents, styles, approximations, original, context, carrier,
  };
  return { ...tagged, record };
};
