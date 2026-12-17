import { expect, it } from "vitest";
import { pack } from "../../src/diagram-pivot/pptx/opc.js";
import { render } from "../../src/diagram-pivot/pptx/shapes.js";
import { draw, edgeIds, edgePage, glue, idOf, labels, layout, metadata, update } from "./pptx-edge-fixture.js";
import { attr, child, slot, style } from "./pptx-node-fixture.js";

// Independent DrawingML expectations in source, target order. The view lists the target first.
const arrows = [
  ["composition", {}, "solid", "diamond", "none"],
  ["aggregation", {}, "solid", "diamond", "none"],
  ["assignment", {}, "solid", "oval", "triangle"],
  ["realization", {}, "dash", "none", "triangle"],
  ["serving", {}, "solid", "none", "arrow"],
  ["access", {}, "sysDot", "none", "none"],
  ["access", { accessMode: "read" }, "sysDot", "arrow", "none"],
  ["access", { accessMode: "write" }, "sysDot", "none", "arrow"],
  ["access", { accessMode: "read-write" }, "sysDot", "arrow", "arrow"],
  ["access", { accessMode: "unspecified" }, "sysDot", "none", "none"],
  ["influence", {}, "dash", "none", "arrow"],
  ["triggering", {}, "solid", "none", "triangle"],
  ["flow", {}, "dash", "none", "triangle"],
  ["association", {}, "solid", "none", "none"],
  ["association", { directed: true }, "solid", "none", "arrow"],
  ["association", { directed: false }, "solid", "none", "none"],
  ["specialization", {}, "solid", "none", "triangle"],
] as const;

it.each(arrows)("glues %s %j by role with its native stroke and ends", (type, attrs, dash, head, tail) => {
  const p = edgePage(type, attrs);
  const { objects } = draw({ ...p, geometry: layout({ labels }) });
  const connectors = objects.filter(o => o.name === "p:cxnSp");
  expect(connectors).toHaveLength(1);
  const line = connectors[0]!;
  expect(idOf(line)).toBe("12");
  expect(attr(metadata(line), "name")).toBe("engram-edge");
  expect(attr(metadata(line), "descr")).toBe("[engram:edge]");
  expect(glue(line)).toEqual([["17", "6"], ["31", "1"]]);
  const ends = glue(line).map(([id]) => objects.find(o => o.name === "p:sp" && idOf(o) === id)!);
  expect(ends.map(o => attr(metadata(o), "name"))).toEqual(["engram-from", "engram-to"]);
  const props = child(child(line, "p:spPr"), "a:ln");
  expect(attr(child(props, "a:prstDash"), "val")).toBe(dash);
  const tips = ["a:headEnd", "a:tailEnd"].map(name => child(props, name));
  expect(tips.map(tip => attr(tip, "type"))).toEqual([head, tail]);
  for (const tip of tips) if (type === "access" && attr(tip, "type") === "arrow") {
    expect([attr(tip, "w"), attr(tip, "len")]).toEqual(["sm", "sm"]);
  }
});

it("uses each slide's local shapes and resolves changed sides with reversed model ends", () => {
  const p = edgePage();
  const [source, target] = p.pivot.relations[0]!.ends;
  const second = update(p, { ends: [target, source] });
  const first = draw(p);
  const next = draw({ ...second, sides: { link: { source: "bottom", target: "top" } } },
    { ...edgeIds, primary: { from: 31, to: 17, edge: 12 } });
  expect(glue(first.objects.find(o => o.name === "p:cxnSp")!)).toEqual([["17", "6"], ["31", "1"]]);
  expect(glue(next.objects.find(o => o.name === "p:cxnSp")!)).toEqual([["31", "4"], ["17", "0"]]);
  expect(pack(style.sizeEMU, style.theme, [first, next].map(({ objects }, i) => ({ id: 256 + i, objects, tagParts: [] }))))
    .toBeInstanceOf(Uint8Array);
});

it("rejects detached, ambiguous, mismatched and foreign occurrences even with a supplied ID", () => {
  const p = edgePage();
  const view = p.pivot.views[0]!;
  const edge = view.edges[0]!;
  const other = { ...view, view: "other", nodes: [{ occurrence: "far", entity: "b" }], edges: [], zones: [] };
  const ids = { ...edgeIds, keyOf: { ...edgeIds.keyOf, far: "other" }, primary: { ...edgeIds.primary, other: 99 } };
  for (const end of [
    { role: "target", occurrence: "missing" }, { role: "target", occurrence: "far" },
    { role: "target", occurrence: "n" }, { role: "source", occurrence: "m" },
  ]) {
    const views = [{ ...view, edges: [{ ...edge, ends: [edge.ends[1], end] as const }] }, other];
    expect(render(slot, { ...p, pivot: { ...p.pivot, views } }, ids, style)).toMatchObject({
      status: "refused", diagnostics: [{ code: "graph-codec-out-of-scope" }],
    });
  }
});

it("requires a route, both valid sides and distinct connector and reserved label IDs", () => {
  const p = edgePage();
  const noRoute = layout({ routes: {}, labels });
  const placements: Partial<typeof p>[] = [
    { geometry: noRoute }, { sides: { link: { source: "left" } } },
    { sides: { link: { source: "bottom", target: "middle" as never } } },
  ];
  for (const patch of placements) {
    expect(render(slot, { ...p, ...patch }, edgeIds, style)).toHaveProperty("status", "refused");
  }
  const bindings: Partial<typeof edgeIds>[] = [
    { edgeLabels: {} }, { edgeLabels: { edge: 31 } }, { primary: { ...edgeIds.primary, edge: 17 } },
  ];
  for (const patch of bindings) {
    expect(render(slot, p, { ...edgeIds, ...patch }, style)).toHaveProperty("status", "refused");
  }
});
