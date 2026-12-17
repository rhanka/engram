import { expect, it } from "vitest";
import type { ErdEnd, ErdRow, Placed, ShapeIds } from "../../src/diagram-pivot/pptx/contracts.js";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { draw, edgeIds, edgePage, glue, idOf, layout, metadata, texts, update } from "./pptx-edge-fixture.js";
import { attr, child, children, slot, style } from "./pptx-node-fixture.js";

const ids: ShapeIds = {
  ...edgeIds, erdRows: { from: { a1: 45, a2: 46 }, to: { b1: 47, b2: 48 } },
  erdMarkers: { edge: { source: 51, target: 52 } },
};
const row = (partId: string, x: number, y: number): ErdRow => ({
  partId, box: { x, y, width: 50, height: 15 }, sites: { right: 3, left: 1 },
});
const a1 = row("a1", 0, 40), a2 = row("a2", 0, 55);
const b1 = row("b1", 140, 60), b2 = row("b2", 140, 75);
const rows = { n: [a1, a2], m: [b1, b2] };
const source: ErdEnd = { partId: "a2", cardinality: "0..n", markerBox: { x: 50, y: 55, width: 15, height: 15 } };
const target: ErdEnd = { partId: "b1", cardinality: "1", markerBox: { x: 125, y: 60, width: 15, height: 15 } };
const link = { source, target };
const pairs = [["a1", "b2"], ["a2", "b1"]];

function erd(): Placed {
  const p = edgePage("foreign-key");
  const profile = "erd-ie@1";
  const part = ({ partId }: ErdRow) => ({ id: partId, name: "Column " + partId, attributes: {} });
  const elements = p.pivot.elements.map((e, i) => ({
    ...e, profile, type: "entity", parts: (i === 0 ? rows.n : rows.m).map(part),
  }));
  const placed = update(p, { profile, attributes: { pairs } }, { kind: profile });
  return {
    ...placed, pivot: { ...placed.pivot, elements, profiles: [{ id: profile, pin: profile }] },
    geometry: layout({ routes: { link: [{ x: 50, y: 62.5 }, { x: 140, y: 67.5 }] } }),
    erd: { rows, ends: { link } },
  };
}

it("glues an explicit composite pair to ordered row shapes, without promoting helpers", () => {
  const result = draw(erd(), ids);
  const line = result.objects.find(o => o.name === "p:cxnSp")!;
  expect(glue(line)).toEqual([["46", "3"], ["47", "1"]]);
  const stroke = child(child(line, "p:spPr"), "a:ln");
  expect(["a:headEnd", "a:tailEnd"].map(n => attr(child(stroke, n), "type"))).toEqual(["none", "none"]);
  const shapes = result.objects.filter(o => o.name === "p:sp" && Number(idOf(o)) >= 45 && Number(idOf(o)) <= 48);
  expect(shapes.map(idOf)).toEqual(["45", "46", "47", "48"]);
  expect(shapes.map(texts)).toEqual([["Column a1"], ["Column a2"], ["Column b1"], ["Column b2"]]);
  for (const [index, shape] of shapes.entries()) {
    const key = index < 2 ? "from" : "to";
    expect(attr(metadata(shape), "name")).toBe(`engram-${key}:erd-row`);
    expect(attr(metadata(shape), "descr")).toBe(`[engram:${key}:erd-row]`);
    expect(attr(child(child(shape, "p:spPr"), "a:prstGeom"), "prst")).toBe("rect");
  }
  const rowTransform = child(child(shapes[1]!, "p:spPr"), "a:xfrm");
  expect(attr(child(rowTransform, "a:off"), "y")).toBe("1060040");
  expect(Object.keys(result.writtenEMU).sort()).toEqual(["edge", "from", "to"]);
  expect(result.approximations.edge).toEqual([]);
});

it("packs an unnamed ERD column with an empty paragraph", () => {
  const p = erd();
  const elements = p.pivot.elements.map(e => ({
    ...e, parts: e.parts.map(part => part.id === "a1" ? { ...part, name: "" } : part),
  }));
  const { objects } = draw({ ...p, pivot: { ...p.pivot, elements } }, ids);
  expect(pack(style.sizeEMU, style.theme, [{ id: 256, objects, tagParts: [] }])).toBeInstanceOf(Uint8Array);
  const column = objects.find(o => idOf(o) === "45")!;
  expect(children(child(child(column, "p:txBody"), "a:p"), "a:r")).toHaveLength(0);
});

it("places four distinct visible markers by edge occurrence and role, without model multiplicity", () => {
  for (const [s, t] of [["0..n", "1"], ["1..n", "0..1"]] as const) {
    const ends = { link: { source: { ...source, cardinality: s }, target: { ...target, cardinality: t } } };
    const { objects } = draw({ ...erd(), erd: { rows, ends } }, ids);
    const markers = ["51", "52"].map(id => objects.find(o => idOf(o) === id)!);
    expect(markers.map(texts)).toEqual([[s], [t]]);
    expect(markers.map(o => attr(child(child(child(o, "p:spPr"), "a:xfrm"), "a:off"), "x")))
      .toEqual(["1020030", "2520030"]);
    for (const o of markers) {
      expect(o.name).toBe("p:sp");
      expect(attr(metadata(o), "name")).toBe("engram-edge:erd-marker");
      expect(attr(metadata(o), "descr")).toBe("[engram:edge:erd-marker]");
    }
  }
});

it("refuses missing, ambiguous or inconsistent anchors, sites, IDs and pairs", () => {
  const p = erd();
  const ends = { link };
  const refuse = (value: Placed, bound = ids) => expect(render(slot, value, bound, style)).toMatchObject({
    status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope" }],
  });
  refuse({ ...p, erd: undefined });
  for (const n of [[], [a1], [a2, a2], [a1, { ...a2, sites: {} }], [a1, { ...a2, sites: { right: 1 } }]]) {
    refuse({ ...p, erd: { rows: { ...rows, n }, ends } });
  }
  const badEnds: Record<string, ErdEnd>[] = [{}, { target }, { target, source: { ...source, partId: "a1" } },
    { target, source: { ...source, partId: "absent" } }, { target, source: { ...source, cardinality: "many" as never } }];
  for (const anchors of badEnds) {
    refuse({ ...p, erd: { rows, ends: { link: anchors } } });
  }
  for (const value of [[], [pairs[1], pairs[1]], [["a2", "b1"], ["a1", "bad"]], [["a2", "b1", "b2"]]]) {
    refuse(update(p, { attributes: { pairs: value } }));
  }
  refuse(p, { ...ids, erdRows: {} });
  refuse(p, { ...ids, erdMarkers: { edge: { source: 45, target: 52 } } });
});

it("requires declared row sites and agrees with any explicit model part or multiplicity", () => {
  const p = erd();
  const [from, to] = p.pivot.relations[0]!.ends;
  for (const value of [
    update(p, { ends: [{ ...from, part: "a1" }, to] }),
    update(p, { ends: [from, { ...to, multiplicity: "0..1" }] }),
    { ...p, sides: { link: { source: "right" as const, target: "top" as const } } },
  ]) {
    expect(render(slot, value, ids, style)).toMatchObject({
      status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope" }],
    });
  }
});
