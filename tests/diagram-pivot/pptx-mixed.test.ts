import assert from "node:assert/strict";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Plan, PlacedFragment, TextBox } from "../../src/diagram-pivot/pptx/contracts.js";
import { slideIds } from "../../src/diagram-pivot/pptx/ids.js";
import * as opc from "../../src/diagram-pivot/pptx/opc.js";
import { readArchive } from "../../src/diagram-pivot/pptx/read-archive.js";
import * as shapes from "../../src/diagram-pivot/pptx/shapes.js";
import * as slides from "../../src/diagram-pivot/pptx/slide-ids.js";
import * as text from "../../src/diagram-pivot/pptx/text.js";
import { key } from "./pptx-binding-fixtures.js";
import { buildDeck, page, prepared } from "./pptx-deck-fixtures.js";
import { metadata, texts } from "./pptx-edge-fixture.js";
import { attr, child, slot, style } from "./pptx-node-fixture.js";

function box(value: string, y: number, x = 0): TextBox {
  return {
    blockId: value, range: [0, value.length], runs: [{ text: value }],
    boxEMU: { x, y, width: 3000000, height: 350000 },
    metrics: { fontSizePt: 11, lineHeightPt: 13, typeface: "Aptos", maxLines: 1 },
  };
}

const sectionId = "story";
const title = { ...box("Title", 0), sectionId, level: 1, kind: "heading" } as const;
const paragraph = { ...box("FirstSecond", 400000), sectionId, kind: "paragraph" } as const;
const item = {
  ...box("ItemDetails", 800000, 3500000), kind: "list-item", sectionId, level: 1, itemIndex: 0,
  listStyle: "ordered", marker: box("1.", 800000),
} as const;
const table = {
  kind: "table", sectionId, blockId: "table", rowRange: [2, 3], headers: [box("H1", 1200000), box("H2", 1200000, 3500000)],
  rows: [[box("C1", 1600000), box("C2", 1600000, 3500000)]], boxEMU: { x: 0, y: 1200000, width: 6500000, height: 750000 },
} as const;
const first = { ...slot, sectionId: "z", boxEMU: { ...slot.boxEMU, y: 2100000 } };
const last = { ...slot, sectionId: "a", boxEMU: { ...slot.boxEMU, y: 2100000, x: 4200000 } };
const diagrams = new Map([["a", prepared("a")], ["z", prepared("z")]]);
const plan: Plan = [
  { ...page([{ ...paragraph, range: [0, 5] }, first, { ...item, range: [0, 4] }, table, last]), title },
  page([
    { ...paragraph, range: [5, 11] }, { ...item, range: [4, 11] },
    { ...box("See ref", 1200000), kind: "reference", ref: "ref", sectionId },
  ], 1),
];

afterEach(() => { vi.restoreAllMocks(); });

describe("pptx-mixed", () => {
  it("packs one deck in plan order, including every title, slice, marker and selected cell exactly once", () => {
    const pack = vi.spyOn(opc, "pack");
    const narrative = vi.spyOn(text, "textShape");
    const built = buildDeck(plan, diagrams, style, false);
    expect(narrative).toHaveBeenCalledTimes(11);
    for (const [placed, metrics, id, name] of narrative.mock.calls) {
      expect(name).toBe("deck-" + id);
      expect(metrics.boxEMU).toEqual(placed.boxEMU);
    }
    assert(built.status === "ok", JSON.stringify(built.status === "refused" && built.diagnostics));
    expect(pack).toHaveBeenCalledTimes(1);
    const graph = readArchive(built.bytes);
    assert(graph.status === "ok");
    const ids = slideIds(plan);
    assert(ids.status === "ok");
    expect(graph.slides.map(s => s.id)).toEqual(ids.identities.map(i => i.slideId));
    expect([...graph.parts.keys()].filter(p => p.startsWith("customXml/"))).toEqual(["customXml/item1.xml"]);
    const order = graph.slides.map(({ name }) => {
      const root = graph.parts.get(name)!.root!;
      const tree = child(child(root, "p:cSld"), "p:spTree");
      return tree.children.flatMap(shape => {
        if (typeof shape === "string" || !["p:sp", "p:cxnSp"].includes(shape.name)) return [];
        const nv = metadata(shape), name = attr(nv, "name")!;
        if (name.startsWith("engram-")) return [name.slice(7)];
        expect(name).toBe("deck-" + attr(nv, "id"));
        return texts(shape);
      });
    });
    function drawn(id: string) {
      const k = (ref: string) => key(ref, "view-" + id);
      return ["area:zone", k("Beta"), k("Alpha"), k("r"), k("r") + ":edge-label"];
    }
    expect(order).toEqual([
      ["Title", "First", ...drawn("z"), "1.", "Item", "H1", "H2", "C1", "C2", ...drawn("a")],
      ["Second", "Details", "See ref"],
    ]);
    expect(order[1]).not.toContain("1.");
    const { read } = built;
    expect(read.sections.map(s => [s.section.sectionId, s.observation.objects.length, s.found.length]))
      .toEqual([["a", 3, 3], ["z", 3, 3]]);
  });

  it("uses the planned metrics of each cell and reserves prior local IDs before drawing text", () => {
    const ids = slideIds(plan);
    assert(ids.status === "ok");
    const slideId = ids.identities[0]!.slideId;
    const prior = [{ viewId: "view-z", recordRef: "Alpha", key: key("Alpha", "view-z"),
      foreignId: slideId + ":2", n: 0, retired: false }];
    const cell = { ...box("Value", 1600000), metrics: { ...title.metrics, typeface: "Arial", fontSizePt: 14 } };
    const grid = { ...table, rows: [[cell, table.rows[0][1]]] };
    const narrative = vi.spyOn(text, "textShape");
    const built = buildDeck([{ ...page([first, grid, last]), title }], diagrams, style, false, prior);
    assert(built.status === "ok");
    expect(narrative.mock.calls.map(call => call[2])).toEqual([3, 4, 5, 6, 7]);
    expect(narrative).toHaveBeenCalledWith(cell, { ...cell.metrics, boxEMU: cell.boxEMU }, 6, "deck-6");
    expect(built.read.sections.flatMap(s => s.section.carrier.ledger)).toContainEqual(prior[0]);
  });

  it("checks every slot, frame and global occurrence key before drawing even the title", () => {
    const narrative = vi.spyOn(text, "textShape"), diagram = vi.spyOn(shapes, "render");
    for (const fragments of [[first], [first, first], [first, slot], [first, { ...last, frame: "other" }]]) {
      expect(buildDeck([{ ...page(fragments), title }], diagrams, style, false)).toHaveProperty("status", "refused");
    }
    const shared = new Map([["a", prepared("a")], ["z", prepared("a")]]);
    expect(buildDeck(plan, shared, style, false)).toHaveProperty("status", "refused");
    expect(narrative).not.toHaveBeenCalled();
    expect(diagram).not.toHaveBeenCalled();
  });

  it("rejects invalid draw ranks before allocating slide IDs", () => {
    const bind = vi.spyOn(slides, "bindDeck");
    const diagram = diagrams.get("z")!, view = diagram.pivot.views[0]!;
    for (const [n, code] of [[1, "codec-occurrence-repeated"], ["1", "codec-input-invalid"]] as const) {
      const nodes = view.nodes.map(node => ({ ...node, n }));
      const pivot = { ...diagram.pivot, views: [{ ...view, nodes }] };
      const request = new Map(diagrams).set("z", { ...diagram, pivot });
      expect(buildDeck(plan, request, style, false)).toMatchObject({ status: "refused", diagnostics: [{ code }] });
    }
    expect(bind).not.toHaveBeenCalled();
  });

  it("rejects overflow at the individual block without packing a partial slide", () => {
    const pack = vi.spyOn(opc, "pack");
    const tiny = { ...box("overflow", 0), boxEMU: { ...paragraph.boxEMU, width: 1 } };
    const fragments: PlacedFragment[] = [
      { ...paragraph, ...tiny }, { ...item, marker: tiny }, { ...table, rows: [[tiny]] },
    ];
    for (const fragment of fragments) {
      expect(buildDeck([page([first, last, fragment])], diagrams, style, false)).toMatchObject({
        status: "refused", diagnostics: [{ code: "codec-content-unfit", path: "overflow" }],
      });
    }
    expect(pack).not.toHaveBeenCalled();
  });
});
