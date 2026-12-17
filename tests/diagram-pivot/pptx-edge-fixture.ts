import type { PivotGeometry, PivotRelation, PivotView } from "../../src/diagram-pivot/contract-fields.js";
import type { Placed, ShapeIds } from "../../src/diagram-pivot/pptx/contracts.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import type { XmlElement } from "../../src/diagram-pivot/xml-read.js";
import { attr, child, children, geometry, page, slot, style } from "./pptx-node-fixture.js";

export const edgeIds: ShapeIds = {
  keyOf: { n: "from", m: "to", link: "edge" }, primary: { from: 17, to: 31, edge: 12 },
  zones: { area: 9 }, edgeLabels: { edge: 20 }, erdRows: {}, erdMarkers: {},
};
export const boxes = {
  n: { x: 0, y: 10, width: 50, height: 60 }, m: { x: 140, y: 30, width: 50, height: 60 },
};
export const labels = { link: { x: 55, y: 35, width: 80, height: 30 } };
export const route = [{ x: 50, y: 40 }, { x: 140, y: 60 }];
export function layout(patch: Partial<PivotGeometry> = {}) {
  return geometry({
    boxes, routes: { link: route },
    provenance: { n: "approximate", m: "approximate", area: "approximate", link: "approximate" }, ...patch,
  });
}

export function edgePage(type = "assignment", attributes: Record<string, unknown> = {}): Placed {
  const p = page("goal");
  const view = p.pivot.views[0]!;
  return {
    ...p, sides: { link: { source: "right", target: "left" } }, geometry: layout(),
    pivot: {
      ...p.pivot, elements: [...p.pivot.elements, { ...p.pivot.elements[0]!, entity: "b", type: "business-actor" }],
      relations: [{
        relation: "r", profile: "archimate@2", type, attributes,
        ends: [{ role: "source", entity: "e" }, { role: "target", entity: "b" }],
      }],
      views: [{
        ...view, nodes: [...view.nodes, { entity: "b", occurrence: "m" }],
        edges: [{ occurrence: "link", relation: "r", ends: [
          { role: "target", occurrence: "m" }, { role: "source", occurrence: "n" },
        ] }],
      }],
    },
  };
}

export function update(p: Placed, relation: Partial<PivotRelation>, view: Partial<PivotView> = {}): Placed {
  return { ...p, pivot: {
    ...p.pivot, relations: [{ ...p.pivot.relations[0]!, ...relation }], views: [{ ...p.pivot.views[0]!, ...view }],
  } };
}
export function draw(p: Placed, ids = edgeIds, locale = style.locale) {
  const result = render(slot, p, ids, { ...style, locale });
  if ("status" in result) throw Error(JSON.stringify(result));
  return result;
}
export function metadata(o: XmlElement) {
  return child(child(o, o.name === "p:cxnSp" ? "p:nvCxnSpPr" : "p:nvSpPr"), "p:cNvPr");
}
export const idOf = (o: XmlElement) => attr(metadata(o), "id");
export const texts = (o: XmlElement) => children(child(o, "p:txBody"), "a:p")
  .flatMap(p => child(child(p, "a:r"), "a:t").children);
export function glue(o: XmlElement) {
  const nv = child(child(o, "p:nvCxnSpPr"), "p:cNvCxnSpPr");
  return ["a:stCxn", "a:endCxn"].map(name => ["id", "idx"].map(k => attr(child(nv, name), k)));
}
