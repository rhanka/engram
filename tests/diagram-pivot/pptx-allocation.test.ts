import { describe, expect, it, vi } from "vitest";
import * as ledger from "../../src/diagram-pivot/ledger.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import { bind, bindSlots, preparePools } from "../../src/diagram-pivot/pptx/bindings.js";
import type { Bindings, Diagram, Pptx, ShapeIds } from "../../src/diagram-pivot/pptx/contracts.js";
import { ShapePool } from "../../src/diagram-pivot/pptx/shape-ids.js";
import { diagram, key, slide, slot, view, withHelpers } from "./pptx-binding-fixtures.js";

const single: Pptx["bind"] = bind;
const a = key("ent-1"), b = key("ent-2"), e = key("rel-1");
const row = (recordRef: string, foreignId: string, retired = false): LedgerEntry =>
  ({ recordRef, viewId: view.view, key: key(recordRef), foreignId, retired, n: 0 });

function bound(d: Diagram, prior: LedgerEntry[] = [], reserved = new Set<number>()): Bindings {
  const value = single(slide, slot, d, prior, reserved);
  if ("status" in value) throw Error(JSON.stringify(value));
  return value;
}

function numbers(ids: ShapeIds) {
  return [ids.primary, ids.edgeLabels, ids.zones, ...Object.values(ids.erdRows), ...Object.values(ids.erdMarkers)]
    .flatMap(map => Object.values(map)).sort((x, y) => x - y);
}

describe("pptx-allocation", () => {
  it("stops scanning reservations at the uint32 limit", () => {
    const pool = new ShapePool(new Set([0xffffffff, 0x100000000]));
    pool["next"] = 0xffffffff; // Skip directly to the last candidate.
    expect(pool.take()).toBeUndefined();
    expect(pool["next"]).toBe(0x100000000);
  });

  it("allocates narrative IDs around all prior reservations before the first slot", () => {
    const prior = [row("gone", "321:2", true), row("ent-1", "321:4"), row("unrelated", "322:3")];
    const prepared = preparePools(prior);
    if (prepared.status !== "ok") throw Error(JSON.stringify(prepared));
    const local = prepared.pool(slide.slideId);
    const narrative = ["title", "text", "list marker", "cell"].map(() => local.take()!);
    expect(narrative).toEqual([3, 5, 6, 7]);
    expect(prepared.pool(322).take()).toBe(2);
    const result = bound(diagram(), prior, new Set(narrative));
    expect(result.ids.primary[a]).toBe(4);
    expect(numbers(result.ids)).toEqual([4, 8, 9, 10, 11]);
  });

  it("reserves one label per drawn edge independently of label placements and relation names", () => {
    const edge = { ...view.edges[0]!, occurrence: "unlabelled", relation: "rel-2" };
    const d = diagram({ ...view, edges: [...view.edges, edge] });
    const relation = { ...d.pivot.relations[0]!, relation: edge.relation, name: undefined };
    const input = { ...d, pivot: { ...d.pivot, relations: [...d.pivot.relations, relation] } };
    const { ids } = bound(input);
    expect(Object.keys(ids.edgeLabels).sort()).toEqual([e, key("rel-2")].sort());
    expect(numbers(ids)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(bound({ ...input, geometry: { ...d.geometry, labels: { "occ-e1": d.scene } } }).ids).toEqual(ids);
  });

  it("allocates by key, role and part in code point order, reserving the unused edge label", () => {
    const reserved = new Set([2, 4, 5, 7]); // title, text, marker and table cell
    const result = bound(withHelpers(), [], reserved);
    const { ids } = result;
    const assignments = new Map([
      [a, [ids.erdRows[a]!["\uE000"], ids.erdRows[a]!["𐀀"], ids.primary[a]]],
      [b, [ids.primary[b]]],
      [e, [ids.edgeLabels[e], ids.erdMarkers[e]!.source, ids.erdMarkers[e]!.target, ids.primary[e]]],
    ]);
    const ordered = [a, b, e].sort().flatMap(k => assignments.get(k)!);
    expect([...ordered, ids.zones["zone-Ab"]]).toEqual([3, 6, 8, 9, 10, 11, 12, 13, 14]);
    expect(reserved).toEqual(new Set([2, 4, 5, 7]));
    const permuted = withHelpers({ ...view, nodes: [...view.nodes].reverse() });
    expect(bound(permuted, [], reserved)).toEqual(result);
  });

  it("emits exactly one sorted ledger entry per primary, including connectors, and none for helpers", () => {
    const { ids, ledger } = bound(withHelpers(), [], new Set([2, 4, 5, 7]));
    const expected = ["ent-1", "ent-2", "rel-1"].map(ref => row(ref, "321:" + ids.primary[key(ref)]));
    expect(ledger).toEqual(expected.sort((l, r) => l.foreignId < r.foreignId ? -1 : 1));
    expect(ledger).toHaveLength(3);
  });

  it("keeps only the exact live owner's ID and skips every local prior reservation", () => {
    const prior = [row("gone", "321:2", true), row("elsewhere", "322:4"), row("other", "321:3"), row("ent-1", "321:4294967295")];
    const result = bound(diagram(), prior, new Set([1, 2, 3, 5, 0xffffffff]));
    expect(result.ids.primary[a]).toBe(0xffffffff);
    expect(numbers(result.ids)).toEqual([4, 6, 7, 8, 0xffffffff]);
    expect(bound(diagram(), [...prior, ...result.ledger.filter(x => x.key !== a)], new Set([5]))).toEqual(result);
  });

  it("refuses retired keys, slide reassignment, foreign ID aliases and mismatched tuples", () => {
    const owner = row("ent-1", "321:2");
    for (const entry of [
      { ...owner, retired: true }, { ...owner, recordRef: "ent-2" },
      ...["322:2", "321:0", "321:1", "321:4294967296", "321:02", "321:2:3", "bad"].map(foreignId => ({ ...owner, foreignId })),
    ]) expect(single(slide, slot, diagram(), [entry], new Set())).toMatchObject({ status: "refused" });
  });

  it("binds slots by section, sharing all reservations per slide and validating the sorted global ledger", () => {
    const request = (sectionId: string, page = slide) => ({
      slide: page, slot: { ...slot, sectionId }, diagram: withHelpers({ ...view, view: sectionId }),
    });
    const inputs = [request("z"), request("b", { slideId: 322, slideKey: '["q",0]' }), request("a")];
    const retired = row("gone", "321:12", true);
    const check = vi.spyOn(ledger, "checkLedger");
    try {
      const result = bindSlots(inputs, [retired]);
      if (result.status !== "ok") throw Error(JSON.stringify(result));
      const [first, other, last] = result.bindings;
      expect(result.bindings.map(x => x.slot.sectionId)).toEqual(["a", "b", "z"]);
      expect(numbers(first!.ids)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(numbers(other!.ids)).toEqual(numbers(first!.ids));
      expect(numbers(last!.ids)).toEqual([11, 13, 14, 15, 16, 17, 18, 19, 20]);
      const all = [...result.bindings.flatMap(x => x.ledger), retired];
      expect(check.mock.calls.at(-1)![0]).toEqual(all.sort((l, r) => l.foreignId < r.foreignId ? -1 : 1));
      expect(bindSlots([...inputs].reverse(), all)).toEqual(result);
    } finally { check.mockRestore(); }
  });

  it("refuses duplicate section keys and global conflicts even when local slots are valid", () => {
    const input = { slide, slot, diagram: diagram() };
    const other = { ...input, slot: { ...slot, sectionId: "x" } };
    expect(bindSlots([input, { ...input, diagram: diagram({ ...view, view: "v2" }) }], [])).toMatchObject({ status: "refused" });
    expect(bindSlots([input, other], [])).toMatchObject({ status: "refused" });
    expect(bindSlots([input, { ...other, slide: { ...slide, slideId: 322 } }], [])).toMatchObject({ status: "refused" });
    expect(bindSlots([input], [row("x", "323:3"), row("y", "323:3")])).toMatchObject({ status: "refused" });
  });
});
