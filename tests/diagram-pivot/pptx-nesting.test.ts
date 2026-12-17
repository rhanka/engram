import { expect, it } from "vitest";
import type { Placed } from "../../src/diagram-pivot/pptx/contracts.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { boxes, draw, edgeIds, edgePage, idOf, layout, update } from "./pptx-edge-fixture.js";
import { slot, style } from "./pptx-node-fixture.js";

function nested(): Placed {
  const p = edgePage("composition");
  const view = p.pivot.views[0]!;
  const elements = p.pivot.elements.map(e => ({ ...e, type: "application-component" }));
  const nodes = [{ ...view.nodes[1]!, parent: "n", nestedBy: "r" }, view.nodes[0]!];
  const zones = [{ zone: "area", members: ["m"], label: "Area B" }];
  return {
    ...p, pivot: { ...p.pivot, elements, views: [{ ...view, nodes, zones }] },
    geometry: layout({ boxes: { n: p.scene, m: boxes.m } }),
  };
}

it("paints the zone, declared parent and child before the explicit connector without changing projection", () => {
  const p = nested();
  const before = structuredClone(p);
  const result = draw(p);
  expect(result.objects.map(idOf)).toEqual(["9", "17", "31", "12"]);
  expect(result.parents).toEqual({ to: "from" });
  expect(p).toEqual(before);
  expect(p.pivot.views[0]!.nodes[0]).toMatchObject({ parent: "n", nestedBy: "r" });
  expect(p.pivot.views[0]!.zones).toEqual([{ zone: "area", members: ["m"], label: "Area B" }]);
});

it("keeps groupingContainment implicit without inferring a parent from membership or overlapping boxes", () => {
  const p = edgePage("groupingContainment");
  const implicit = update(p, {}, { edges: [], zones: [{ zone: "area", members: ["n", "m"] }] });
  const geometry = layout({ routes: {}, boxes: { n: p.scene, m: boxes.m },
    provenance: { n: "approximate", m: "approximate", area: "approximate" } });
  const result = draw({ ...implicit, geometry });
  expect(result.objects.map(o => o.name)).toEqual(["p:sp", "p:sp", "p:sp"]);
  expect(result.parents).toEqual({});
  expect(Object.keys(result.writtenEMU).sort()).toEqual(["from", "to"]);
});

it("refuses explicitly requested containment, unknown edges and collapsed hidden children", () => {
  const p = nested();
  const [inner, outer] = p.pivot.views[0]!.nodes;
  const collapsed = update(p, {}, { nodes: [inner!, { ...outer!, collapsed: true }] });
  for (const value of [edgePage("groupingContainment"), edgePage("unknown"), collapsed]) {
    expect(render(slot, value, edgeIds, style)).toMatchObject({
      status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope" }],
    });
  }
});
