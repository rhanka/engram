import assert from "node:assert/strict";
import { expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { verifyCarrier } from "../../src/diagram-pivot/carrier.js";
import { readFacts } from "../../src/diagram-pivot/diff-facts.js";
import { attach } from "../../src/diagram-pivot/pptx/carriers.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { attr, children } from "./pptx-node-fixture.js";
import { fixture, tagged } from "./pptx-sealing-fixtures.js";

it("seals compact P5 records, including undrawn entities and relations, with only live drawn tuples", () => {
  const f = fixture();
  const { record, tagParts } = tagged(f);
  const { carrier } = record;
  expect(verifyCarrier(carrier).status).toBe("ok");
  expect(readFacts(carrier, carrier.ledger).status).toBe("ok");
  expect(JSON.parse(carrier.semantic)).toEqual({
    entities: ["app", "host", "other"].map(id => ({ id, name: id })),
    relations: [["contains", "composition", "app"], ["hidden", "association", "other"]].map(([id, type, entity]) => ({
      id, name: id, profile: "archimate@2", type, ends: [{ role: "source", entity: "host" }, { role: "target", entity }],
    })),
  });
  expect(carrier.ledger).toEqual(f.bindings.ledger);
  expect(carrier.ranks).toEqual(f.diagram.ranks);
  expect(carrier.tuples).toHaveLength(3);
  expect(carrier.tuples).toEqual(expect.arrayContaining(f.bindings.ledger.map(({ key, viewId, n, recordRef }) =>
    ({ key, viewId, n, recordRef }))));
  expect(tagParts).toHaveLength(4);
  for (const part of tagParts) {
    const xml = readXml(part.bytes);
    assert(xml.status === "ok");
    const tag = children(xml.root, "p:tag").find(t => attr(t, "name") === "CARRIER_DIGEST");
    assert(tag);
    const bits = Array.from(attr(tag, "val")!, c =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
    const decoded = bits.match(/.{8}/g)!.map(byte => String.fromCharCode(parseInt(byte, 2))).join("");
    expect(decoded).toBe(carrier.carrierDigest);
  }
});

it("rewrites all occurrences including nesting and zones, preserving relation and zone IDs and collapse", () => {
  const f = fixture("s", 321, true);
  const { record } = tagged(f);
  const [a, b, e] = [f.a, f.b, f.e].map(key => "occurrence:" + key);
  const view = JSON.parse(record.carrier.view);
  expect(view).toEqual({
    viewId: f.diagram.viewId, nodes: [a, b],
    edges: [{ occurrence: e, relation: "contains", ends: [
      { role: "source", occurrence: a }, { role: "target", occurrence: b },
    ] }],
    nesting: expect.arrayContaining([{ occurrence: a, collapsed: true }, { occurrence: b, parent: a, nestedBy: "contains" }]),
    zones: [{ zone: "region", members: [b, a], label: "West" }],
  });
  expect(view.nesting).toHaveLength(2);
  expect(record.parents).toEqual({ [f.b]: f.a });
  expect(record.styles).toEqual(f.drawing.styles);
});

it("refuses swapped occurrence keys and valid tuples assigned to each other's foreign IDs", () => {
  const { drawing, diagram, bindings, a, b } = fixture();
  const ids = { ...bindings.ids, keyOf: { ...bindings.ids.keyOf, a: b, b: a } };
  expect(attach(drawing, { ...bindings, ids }, diagram)).toMatchObject({ status: "refused" });
  const [one, two, three] = bindings.ledger;
  const ledger = [{ ...two!, foreignId: one!.foreignId }, { ...one!, foreignId: two!.foreignId }, three!];
  expect(attach(drawing, { ...bindings, ledger }, diagram)).toMatchObject({ status: "refused" });
});

it("refuses swapped parent and child keys and a substituted nesting relation", () => {
  const { drawing, diagram, bindings, a, b } = fixture();
  const swapped = { ...drawing, parents: { [a]: b } };
  expect(attach(swapped, bindings, diagram)).toMatchObject({ status: "refused" });
  const view = diagram.pivot.views[0]!;
  const nodes = view.nodes.map(n => n.parent ? { ...n, nestedBy: "hidden" } : n);
  const pivot = { ...diagram.pivot, views: [{ ...view, nodes }] };
  expect(attach(drawing, bindings, { ...diagram, pivot })).toMatchObject({ status: "refused" });
});

it("refuses missing undrawn records or a source with swapped nesting and zone IDs", () => {
  const { drawing, diagram, bindings } = fixture();
  const pivot = { ...diagram.pivot, elements: diagram.pivot.elements.filter(e => e.entity !== "other") };
  expect(attach(drawing, bindings, { ...diagram, pivot })).toMatchObject({ status: "refused" });
  const view = JSON.parse(diagram.source.view);
  for (const fields of [
    { groups: { group: { id: "group", occurrence: "b" } } },
    { zones: [{ ...view.zones[0], members: ["a", "b"] }] },
  ]) {
    const source = { ...diagram.source, view: canonicalBytes({ ...view, ...fields }) };
    expect(attach(drawing, bindings, { ...diagram, source })).toMatchObject({ status: "refused" });
  }
});

it("refuses a missing, retired or unplaced primary", () => {
  const { drawing, diagram, bindings, a } = fixture();
  const ledger = bindings.ledger.map(row => ({ ...row, retired: row.key === a }));
  expect(attach(drawing, { ...bindings, ledger }, diagram)).toMatchObject({ status: "refused" });
  expect(attach({ ...drawing, objects: drawing.objects.slice(0, -1) }, bindings, diagram)).toMatchObject({ status: "refused" });
  expect(attach({ ...drawing, writtenEMU: {} }, bindings, diagram)).toMatchObject({ status: "refused" });
});
