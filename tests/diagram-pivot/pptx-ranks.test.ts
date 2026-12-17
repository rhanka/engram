import { describe, expect, it } from "vitest";
import { bind } from "../../src/diagram-pivot/pptx/bindings.js";
import type { Diagram } from "../../src/diagram-pivot/pptx/contracts.js";
import { diagram, key, slide, slot, view } from "./pptx-binding-fixtures.js";

const run = (d: Diagram) => bind(slide, slot, d, [], new Set());
const refused = (code: string) => ({ status: "refused", diagnostics: [{ code }] });
const repeated = refused("codec-occurrence-repeated");

describe("pptx-ranks", () => {
  it("derives each key from the selected view and record, ignoring key-like occurrence IDs", () => {
    const fake = key("other");
    const v = { ...view, view: "V2", nodes: [{ ...view.nodes[0]!, occurrence: fake }, view.nodes[1]!] };
    const d = diagram(v);
    const result = run({ ...d, pivot: { ...d.pivot, views: [view, v] } });
    if ("status" in result) throw Error("expected bindings");
    expect(result.ids.keyOf).toEqual({
      [fake]: key("ent-1", "V2"), "occ-2": key("ent-2", "V2"), "occ-e1": key("rel-1", "V2"),
    });
  });

  it.each([-1, 0])("refuses a non-live draw at highWater %i but accepts an undrawn one", highWater => {
    const ranks = [{ recordRef: "rel-1", live: [], highWater }];
    expect(run({ ...diagram(), ranks })).toMatchObject(refused("codec-occurrence-unresolved"));
    expect(run({ ...diagram({ ...view, edges: [] }), ranks })).toHaveProperty("ids");
  });

  it("checks explicit defaults and noncanonical order even on undrawn records", () => {
    const row = { recordRef: "z", live: [], highWater: 0 };
    for (const ranks of [[{ ...row, live: [0] }], [row, { ...row, recordRef: "a" }]]) {
      expect(run({ ...diagram(), ranks })).toMatchObject(refused("codec-input-invalid"));
    }
  });

  it.each([{ live: [1], highWater: 1 }, { live: [], highWater: 1 }])("refuses positive facts %j", facts => {
    expect(run({ ...diagram(), ranks: [{ recordRef: "undrawn", ...facts }] })).toMatchObject(repeated);
  });

  it("treats explicit undefined ranks on nodes and edges as omitted rank zero", () => {
    const nodes = view.nodes.map(node => ({ ...node, n: undefined }));
    const edges = view.edges.map(edge => ({ ...edge, n: undefined }));
    const result = run(diagram({ ...view, nodes, edges }));
    if ("status" in result) throw Error(JSON.stringify(result));
    expect(result.ledger.map(row => row.n)).toEqual([0, 0, 0]);
    expect(result).toEqual(run(diagram()));
  });

  it("refuses positive n on either kind of draw and in the prior ledger", () => {
    const node = { ...view.nodes[0]!, n: 1 }, edge = { ...view.edges[0]!, n: 1 };
    expect(run(diagram({ ...view, nodes: [node] }))).toMatchObject(repeated);
    expect(run(diagram({ ...view, edges: [edge] }))).toMatchObject(repeated);
    const prior = { foreignId: "321:2", key: key("ent-1"), viewId: view.view, recordRef: "ent-1", n: 1, retired: false };
    expect(bind(slide, slot, diagram(), [prior], new Set())).toMatchObject(repeated);
  });

  it("rejects repeated node and edge refs and shared local occurrences", () => {
    for (const field of ["nodes", "edges"] as const) {
      const list = view[field];
      expect(run(diagram({ ...view, [field]: [...list, { ...list[0], occurrence: "other" }] }))).toMatchObject(repeated);
    }
    expect(run(diagram({ ...view, edges: [{ ...view.edges[0]!, occurrence: "occ-1" }] }))).toMatchObject(repeated);
  });

  it("requires a unique selected view and matching slot frame", () => {
    expect(run({ ...diagram(), viewId: "unknown" })).toMatchObject({ status: "refused" });
    expect(run({ ...diagram(), frame: "wrong" })).toMatchObject({ status: "refused" });
    const d = diagram();
    expect(run({ ...d, pivot: { ...d.pivot, views: [view, view] } })).toMatchObject({ status: "refused" });
  });
});
