import { expect, it } from "vitest";
import { validatePivotPlacements, type PivotGeometry } from "../../src/diagram-pivot/contract.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { attr, child, children, geometry, ids, page, slot, style } from "./pptx-node-fixture.js";

const draw = (entry: PivotGeometry) => render(slot, { ...page(), geometry: entry }, ids, style);
const validate = (entry: PivotGeometry) => validatePivotPlacements({ ...page().pivot, geometry: [entry] });

it("passes through missing provenance for either kind of placement", () => {
  for (const key of ["area", "n"]) {
    const entry = geometry({ provenance: { [key]: "approximate" } });
    expect(draw(entry)).toEqual(validate(entry));
    expect(draw(entry)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-placement-provenance-missing" }],
    });
  }
});

it("passes through unverified on stale geometry without resealing changed bytes", () => {
  const stale = { ...geometry(), digest: "0".repeat(64) };
  expect(draw(stale)).toEqual(validate(stale));
  expect(draw(stale)).toMatchObject({
    status: "unverified", diagnostics: [{ code: "codec-carrier-mismatch", path: "geometry[0].digest" }],
  });
});

it("requires preserved for any author and scene for all approximate placements", () => {
  for (const key of ["n", "area", "neither"]) {
    const provenance = { ...geometry().provenance, ...(key === "neither" ? {} : { [key]: "author" as const }) };
    const origin = key === "neither" ? "scene" : "preserved";
    expect(draw(geometry({ provenance, origin }))).toHaveProperty("objects");
    const wrong = geometry({ provenance, origin: origin === "scene" ? "preserved" : "scene" });
    expect(draw(wrong)).toEqual(validate(wrong));
    expect(draw(wrong)).toMatchObject({ status: "refused", diagnostics: [{ path: "geometry[0].origin" }] });
  }
});

it("rejects incomplete layouts even when the joined pivot validates", () => {
  for (const [entry, path] of [
    [geometry({ boxes: {}, provenance: { area: "approximate" } }), "boxes.n"],
    [geometry({ zoneBoxes: {}, provenance: { n: "approximate" } }), "zoneBoxes.area"],
    [geometry({ boxes: {}, labels: geometry().boxes }), "boxes.n"],
  ] as const) {
    expect(validate(entry).status).toBe("ok");
    expect(draw(entry)).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-missing", path }] });
  }
});

it("requires a 0.2.0 view, the requested frame and the selected view's own geometry", () => {
  const p = page();
  const views = [...p.pivot.views, { ...p.pivot.views[0]!, view: "other" }];
  expect(render(slot, { ...p, pivot: { ...p.pivot, views }, viewId: "other" }, ids, style)).toHaveProperty("status", "refused");
  expect(render(slot, { ...p, frame: "other" }, ids, style)).toHaveProperty("status", "refused");
  const pivot = { ...p.pivot, format: "engram.diagram-pivot/0.1.0" as const };
  expect(render(slot, { ...p, pivot }, ids, style)).toHaveProperty("status", "refused");
});

it("writes zones first, reserves bare markers and evidence for primaries and packs native shapes", () => {
  const p = page();
  const result = render(slot, p, ids, style);
  if ("status" in result) throw Error(JSON.stringify(result));
  expect(p.pivot).not.toHaveProperty("geometry");
  expect(result.objects.map(o => o.name)).toEqual(["p:sp", "p:sp"]);
  const [area, node] = result.objects;
  const markers = result.objects.map(o => child(child(o, "p:nvSpPr"), "p:cNvPr"));
  expect(markers.map(m => ["id", "name", "descr"].map(k => attr(m, k)))).toEqual([
    ["9", "engram-area:zone", "[engram:area:zone]"], ["7", "engram-key", "[engram:key]"],
  ]);
  expect(JSON.stringify(child(area!, "p:txBody"))).toContain("Area A");
  expect(result.parents).toEqual({});
  expect(result.writtenEMU).toEqual({ key: { box: { x: 44721, y: 360040, width: 3500000, height: 1400000 } } });
  for (const [shape, coords] of [[area!, [30, 40, 4000000, 2000000]], [node!, [44721, 360040, 3500000, 1400000]]] as const) {
    const transform = child(child(shape, "p:spPr"), "a:xfrm");
    const off = child(transform, "a:off"), ext = child(transform, "a:ext");
    expect([attr(off, "x"), attr(off, "y"), attr(ext, "cx"), attr(ext, "cy")].map(Number)).toEqual(coords);
  }
  expect(pack(style.sizeEMU, style.theme, [{ id: 256, objects: result.objects, tagParts: [] }])).toBeInstanceOf(Uint8Array);
});

it("packs an unlabelled zone and preserves both paragraphs of an unnamed node", () => {
  const p = page();
  const elements = [{ ...p.pivot.elements[0]!, name: "" }];
  const views = [{ ...p.pivot.views[0]!, zones: [{ zone: "area", members: ["n"] }] }];
  const result = render(slot, { ...p, pivot: { ...p.pivot, elements, views } }, ids, style);
  if ("status" in result) throw Error(JSON.stringify(result));
  expect(pack(style.sizeEMU, style.theme, [{ id: 256, objects: result.objects, tagParts: [] }])).toBeInstanceOf(Uint8Array);
  const [zone, node] = result.objects;
  expect(children(child(child(zone!, "p:txBody"), "a:p"), "a:r")).toHaveLength(0);
  const paragraphs = children(child(node!, "p:txBody"), "a:p");
  expect(paragraphs).toHaveLength(2);
  expect(child(child(paragraphs[0]!, "a:r"), "a:t").children).toEqual(["BusinessActor"]);
  expect(children(paragraphs[1]!, "a:r")).toHaveLength(0);
});

it("refuses absent fixture IDs and dimensions that round to zero", () => {
  for (const patch of [{ primary: {} }, { zones: {} }, { keyOf: {} }]) {
    expect(render(slot, page(), { ...ids, ...patch }, style)).toHaveProperty("status", "refused");
  }
  expect(draw(geometry({ boxes: { n: { ...geometry().boxes.n!, width: 1e-10 } } }))).toHaveProperty("status", "refused");
});

it("paints a container before its child and keys only the declared parent", () => {
  const p = page("application-component");
  const view = p.pivot.views[0]!;
  const childNode = { ...view.nodes[0]!, parent: "outer", nestedBy: "r" };
  const container = { occurrence: "outer", entity: "other" };
  const pivot = {
    ...p.pivot, views: [{ ...view, nodes: [childNode, container] }],
    elements: [...p.pivot.elements, { ...p.pivot.elements[0]!, entity: "other", name: "Parent" }],
    relations: [{
      relation: "r", profile: "archimate@2", type: "composition", attributes: {},
      ends: [{ role: "source", entity: "other" }, { role: "target", entity: "e" }] as const,
    }],
  };
  const placed = { ...p, pivot, geometry: geometry({
    boxes: { ...p.geometry.boxes, outer: p.scene }, provenance: { ...p.geometry.provenance, outer: "approximate" },
  }) };
  const bound = { ...ids, primary: { key: 7, parentKey: 8 }, keyOf: { n: "key", outer: "parentKey" } };
  const result = render(slot, placed, bound, style);
  if ("status" in result) throw Error(JSON.stringify(result));
  expect(result.objects.map(o => attr(child(child(o, "p:nvSpPr"), "p:cNvPr"), "id"))).toEqual(["9", "8", "7"]);
  expect(result.parents).toEqual({ key: "parentKey" });
  expect(result.styles.key).toBe('["rect","A01111",false]');
  const views = [{ ...view, nodes: [childNode, { ...container, collapsed: true as const }] }];
  expect(render(slot, { ...placed, pivot: { ...pivot, views } }, bound, style))
    .toMatchObject({ status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope" }] });
});
