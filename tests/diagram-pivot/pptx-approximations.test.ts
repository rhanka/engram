import { expect, it } from "vitest";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { draw, edgeIds, edgePage, idOf, labels, layout, metadata, route, texts, update } from "./pptx-edge-fixture.js";
import { attr, child, slot, style } from "./pptx-node-fixture.js";

it("keeps both losses once on the connector and one localized textbox with a separate name", () => {
  const p = update(edgePage("realization"), { name: "Plan & <build>" });
  const bend = [route[0]!, { x: 95, y: 40 }, { x: 95, y: 60 }, route[1]!];
  const result = draw({ ...p, geometry: layout({ routes: { link: bend }, labels }) }, edgeIds, "fr");
  expect(Object.keys(result.approximations).sort()).toEqual(["edge", "from", "to"]);
  expect(result.approximations.from).toEqual(["icon-dropped"]);
  expect([...(result.approximations.edge ?? [])].sort()).toEqual([
    "end-approximated", "notation-collision", "route-approximated",
  ]);
  expect(result.writtenEMU.edge).toEqual({ waypoints: [[1020030, 760040], [2820030, 1160040]] });
  expect(result.objects.map(o => o.name)).toEqual(["p:sp", "p:sp", "p:sp", "p:cxnSp", "p:sp"]);
  const label = result.objects[4]!;
  expect(idOf(label)).toBe("20");
  expect(attr(metadata(label), "name")).toBe("engram-edge:edge-label");
  expect(attr(metadata(label), "descr")).toBe("[engram:edge:edge-label]");
  expect(attr(child(child(label, "p:nvSpPr"), "p:cNvSpPr"), "txBox")).toBe("1");
  expect(texts(label)).toEqual(["Réalisation", "Plan & <build>"]);
  const transform = child(child(label, "p:spPr"), "a:xfrm");
  expect(attr(child(transform, "a:off"), "x")).toBe("1120030");
  expect(attr(child(transform, "a:ext"), "cy")).toBe("600000");
});

it("requires placement for a name or a compensating label only", () => {
  for (const p of [update(edgePage(), { name: "owns" }), edgePage("aggregation"),
    edgePage("specialization"), edgePage("association", { directed: true })]) {
    expect(render(slot, p, edgeIds, style)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-missing", path: "labels.link" }],
    });
    const result = draw({ ...p, geometry: layout({ labels }) });
    const relation = p.pivot.relations[0]!;
    expect(texts(result.objects.find(o => idOf(o) === "20")!)).toEqual([
      relation.name ?? relation.type[0]!.toUpperCase() + relation.type.slice(1),
    ]);
  }
  const exact = draw({ ...edgePage("composition"), geometry: layout({ labels }) });
  expect(exact.objects.map(idOf)).not.toContain("20");
  expect(exact.approximations.edge).toEqual([]);
});

it("treats an inherited label key as missing and accepts an own box for the same occurrence", () => {
  const occurrence = "toString";
  const p = edgePage("aggregation");
  const edges = [{ ...p.pivot.views[0]!.edges[0]!, occurrence }];
  const placed = { ...update(p, {}, { edges }), sides: { [occurrence]: p.sides.link! } };
  const ids = { ...edgeIds, keyOf: { ...edgeIds.keyOf, [occurrence]: "edge" } };
  const routes = { [occurrence]: route };
  const provenance = { n: "approximate", m: "approximate", area: "approximate", [occurrence]: "approximate" } as const;
  const geometry = layout({ routes, provenance, labels: {} });
  expect(render(slot, { ...placed, geometry }, ids, style)).toMatchObject({
    status: "refused", diagnostics: [{ code: "codec-input-missing", path: "labels.toString" }],
  });
  const complete = layout({ routes, provenance, labels: { [occurrence]: labels.link } });
  expect(draw({ ...placed, geometry: complete }, ids).objects.map(idOf)).toContain("20");
});

it("writes reversed coordinates with flips and seals just the drawn endpoints", () => {
  const geometry = layout({ routes: { link: [route[1]!, { x: 140, y: 40 }, route[0]!] } });
  const result = draw({ ...edgePage(), geometry });
  const props = child(result.objects.find(o => o.name === "p:cxnSp")!, "p:spPr");
  expect(attr(child(props, "a:prstGeom"), "prst")).toBe("straightConnector1");
  const xfrm = child(props, "a:xfrm");
  expect(["flipH", "flipV"].map(key => attr(xfrm, key))).toEqual(["1", "1"]);
  expect(attr(child(xfrm, "a:off"), "x")).toBe("1020030");
  expect(attr(child(xfrm, "a:ext"), "cy")).toBe("400000");
  expect(result.writtenEMU.edge).toEqual({ waypoints: [[2820030, 1160040], [1020030, 760040]] });
  expect(result.approximations.edge).toEqual(["route-approximated"]);
});

it("keeps labels above later connectors and losses on their respective keys", () => {
  const p = edgePage("aggregation");
  const view = p.pivot.views[0]!;
  const relations = [...p.pivot.relations, { ...p.pivot.relations[0]!, relation: "other", type: "composition" }];
  const edges = [...view.edges, { ...view.edges[0]!, occurrence: "second", relation: "other" }];
  const geometry = layout({
    labels, routes: { link: route, second: [{ x: 25, y: 70 }, { x: 165, y: 30 }] },
    provenance: { ...p.geometry.provenance, second: "approximate" },
  });
  const result = draw({
    ...p, geometry, pivot: { ...p.pivot, relations, views: [{ ...view, edges }] },
    sides: { ...p.sides, second: { source: "bottom", target: "top" } },
  }, {
    ...edgeIds, primary: { ...edgeIds.primary, extra: 13 }, edgeLabels: { ...edgeIds.edgeLabels, extra: 21 },
    keyOf: { ...edgeIds.keyOf, second: "extra" },
  });
  expect(result.objects.slice(-3).map(idOf)).toEqual(["12", "13", "20"]);
  expect(result.approximations.edge).toContain("notation-collision");
  expect(result.approximations.extra).toEqual([]);
  expect(result.styles.edge).toBe(result.styles.extra);
});
