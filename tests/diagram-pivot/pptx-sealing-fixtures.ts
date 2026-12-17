import assert from "node:assert/strict";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { bind } from "../../src/diagram-pivot/pptx/bindings.js";
import { attach } from "../../src/diagram-pivot/pptx/carriers.js";
import type { Diagram, Drawing } from "../../src/diagram-pivot/pptx/contracts.js";
import { sceneTransform, toEMU } from "../../src/diagram-pivot/pptx/transform.js";
import { element as el } from "../../src/diagram-pivot/pptx/xml.js";
import { geometry, slot } from "./pptx-node-fixture.js";
import { slide } from "./pptx-binding-fixtures.js";

const profile = "archimate@2";
const entity = (id: string, type: string) => ({
  id, profile, type, attributes: { name: { kind: "text", value: id } },
});
const relation = (id: string, type: string, target: string) => ({
  id, profile, type, attributes: { name: { kind: "text", value: id } },
  endpoints: [{ role: "source", target: "host" }, { role: "target", target }],
});
function shape(id: number, edge = false) {
  return el(edge ? "p:cxnSp" : "p:sp", {}, [
    el(edge ? "p:nvCxnSpPr" : "p:nvSpPr", {}, [
      el("p:cNvPr", { id, name: "fixture" }), el(edge ? "p:cNvCxnSpPr" : "p:cNvSpPr"), el("p:nvPr"),
    ]), el("p:spPr"),
  ]);
}

export function fixture(sectionId = "s", slideId = 321, collapsed = false) {
  const viewId = "view-" + sectionId;
  const commitOid = "sha1:" + "d".repeat(40);
  const metadata = { label: "Équipe & <東京> " + sectionId, kind: "structural" };
  const semanticSubgraph = {
    documentId: "doc-" + sectionId, revision: 7, typeDefinitions: {},
    entities: { host: entity("host", "node"), app: entity("app", "system-software"), other: entity("other", "node") },
    relations: { contains: relation("contains", "composition", "app"), hidden: relation("hidden", "association", "other") },
    extensions: [{ note: "outside P5" }],
  };
  const viewDocument = {
    viewId, presentation: { camera: { zoom: 1.25 } },
    entityOccurrences: {
      a: { id: "a", entity: "host" }, b: { id: "b", entity: "app", group: "group" },
    },
    relationOccurrences: {
      e: { id: "e", relation: "contains", endpoints: [{ role: "source", occurrence: "a" }, { role: "target", occurrence: "b" }] },
    },
    groups: { group: { id: "group", occurrence: "a", collapsed } },
    zones: [{ zone: "region", members: ["b", "a"], label: "West" }],
  };
  const pin = { sourcePin: { commitOid, sourceGraphDigestSha256: (slideId === 321 ? "1" : "3").repeat(64) } };
  const projected = toPivot({ pin, metadata, semanticSubgraph, viewDocument, projectionDigestSha256: (slideId === 321 ? "2" : "4").repeat(64) });
  assert(projected.status === "ok", JSON.stringify(projected));
  const scene = { x: -8.2, y: 3.4, width: 411.235, height: 184.927 };
  const boxes = {
    a: { x: 9.3271, y: 11.3541, width: 202.929, height: 101.237 },
    b: { x: 18.351, y: 50.5, width: 60.734, height: 32.255 },
  };
  const routes = { e: [{ x: 9.3271, y: 74.136 }, { x: 18.351, y: 74.136 }] };
  const diagram: Diagram = {
    pivot: projected.pivot, viewId, frame: slot.frame, scene, sides: {},
    geometry: geometry({ view: viewId, boxes, routes, zoneBoxes: { region: scene },
      provenance: { a: "approximate", b: "approximate", e: "approximate", region: "approximate" } }),
    ranks: [{ recordRef: "other", live: [], highWater: -1 }],
    source: { commitOid, ...metadata, semantic: canonicalBytes(semanticSubgraph), view: canonicalBytes(viewDocument) },
  };
  const bindings = bind({ ...slide, slideId, slideKey: canonicalBytes([sectionId, 0]) },
    { ...slot, sectionId }, diagram, [], new Set());
  assert(!("status" in bindings));
  const { keyOf, primary, zones } = bindings.ids;
  const a = keyOf.a!, b = keyOf.b!, e = keyOf.e!;
  const transform = sceneTransform(scene, slot.boxEMU);
  assert(transform.status === "ok");
  const box = ({ x, y, width, height }: typeof boxes.a) => ({ box: [x, y, width, height] as const });
  const inputs = { [a]: box(boxes.a), [b]: box(boxes.b), [e]: { waypoints: routes.e.map(p => [p.x, p.y] as const) } };
  const written = toEMU(transform.forward, inputs);
  assert(written.status === "ok");
  const drawing: Drawing = {
    forward: transform.forward, inverse: transform.inverse, writtenEMU: written.writtenEMU,
    objects: [shape(zones.region!), shape(primary[a]!), shape(primary[b]!), shape(primary[e]!, true)],
    styles: { [a]: "rect", [b]: "roundRect", [e]: "solid" }, parents: { [b]: a }, approximations: {},
  };
  return { diagram, drawing, bindings, inputs, a, b, e };
}

export function tagged(f = fixture()) {
  const result = attach(f.drawing, f.bindings, f.diagram);
  assert(!("status" in result), "status" in result ? JSON.stringify(result.diagnostics) : "");
  return result;
}
