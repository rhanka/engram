import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { runGate } from "../../src/diagram-pivot/gate.js";
import { createOefGateSubject, createOefSyntheticCorpus } from "../../src/diagram-pivot/oef/oef-gate.js";
import { admitOef } from "../../src/diagram-pivot/oef/oef-admit.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { runOefO6 } from "../../src/diagram-pivot/oef/oef-ea-gate.js";
import { writeOefProjection } from "../../src/diagram-pivot/oef/oef-write.js";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { readXml, type XmlElement } from "../../src/diagram-pivot/xml-read.js";

const xml = readFileSync(new URL("./fixtures/oef/sparx-o6b-foreign.oef", import.meta.url));
function ok<T extends { status: string }>(result: T): Extract<T, { status: "ok" }> {
  expect(result).toMatchObject({ status: "ok" });
  return result as Extract<T, { status: "ok" }>;
}
const { state } = ok(sealSparxState({ codec: "oef", version: "0.1.0", baselines: [], bindings: [] }));
const source = () => ok(projectOef(xml, { state }));
const written = () => ok(writeOefProjection(source()));
const counts = { elements: 2, relationships: 1, views: 2, nodes: 4, connections: 2, boxes: 4, waypoints: 4, repeatedOccurrences: 4 };

it("sparx-o6b-admits the foreign document and all its diagram constructs", () => {
  const result = ok(admitOef(xml));
  expect(result.seen).toEqual(expect.arrayContaining(["oef-model-schema-location", "oef-organizations", "oef-item-ref", "oef-views",
    "oef-diagrams", "oef-view", "oef-node-w", "oef-node-h", "oef-lineColor", "oef-fillColor", "oef-bendpoint"]));
  expect(result.extensions.extensions).toEqual([]);
});

it("sparx-o6b-counts both drawings per element and preserves every box and ordered waypoint", () => {
  expect(ok(runOefO6(xml)).counts).toMatchObject({ source: counts, roundTrip: counts,
    boxes: { preserved: 4, total: 4 }, waypoints: { preserved: 4, total: 4 } });
  const out = written();
  for (const { pivot, report, placements } of [source(), ok(projectOef(out.bytes, { state: out.state }))]) {
    expect(report).toMatchObject({ descriptions: 1, properties: 5, definitions: 3, styles: 2, dropped: [] });
    expect(pivot.relations).toMatchObject([{ name: "GAMMA", type: "access", attributes: { accessType: "Read" } }]);
    const actual = pivot.views.map(view => {
      const placement = placements.find(p => p.view === view.view)!;
      const boxes = Object.fromEntries(view.nodes.map(n => [pivot.elements.find(e => e.entity === n.entity)!.name, placement.boxes[n.occurrence]]));
      return [view.name, boxes, placement.routes[view.edges[0]!.occurrence]];
    });
    expect(Object.fromEntries(actual.map(([name, boxes, route]) => [name, { boxes, route }]))).toEqual({
      ALPHA: { boxes: { ALPHA: [12, 24, 120, 56], BETA: [312, 144, 144, 64] }, route: [[216, 52], [216, 176]] },
      BETA: { boxes: { ALPHA: [72, 96, 180, 88], BETA: [392, 216, 100, 70] }, route: [[300, 140], [300, 251]] },
    });
  }
});

// Compare all handwritten paths, attribute names, values, text and sibling order, ignoring indentation.
function tree(node: XmlElement): unknown {
  return [node.name, Object.fromEntries(node.attributes.map(a => [a.name, a.value])),
    node.children.filter(c => typeof c !== "string" || c.trim()).map(c => typeof c === "string" ? c : tree(c))];
}

it("sparx-o6b-organizations keeps ordered nested folders, references, schema hint, properties and RGB channels", () => {
  const out = ok(readXml(written().bytes)).root;
  const org = out.children.find((c): c is XmlElement => typeof c !== "string" && c.name === "organizations")!;
  const ref = (identifierRef: string) => ["item", { identifierRef }, []];
  expect(tree(org)).toEqual(["organizations", {}, [
    ref("a"), ["item", {}, [["label", {}, ["ALPHA"]], ref("b"), ["item", {}, [["label", {}, ["BETA"]], ref("v2")]]]], ref("v1"),
  ]]);
  expect(tree(out)).toEqual(tree(ok(readXml(xml)).root));
});

it("sparx-o6b-unknown refuses an unlisted child even inside a folder", () => {
  const bad = Buffer.from(xml.toString().replace('<item identifierRef="b"/>', "<unknown/>"));
  expect(runOefO6(bad)).toMatchObject({ status: "refused", counts: {},
    diagnostics: [{ kind: "refused", code: "graph-codec-out-of-scope", path: "unknown" }] });
});

it("sparx-o6b-gate exercises the wrapped views through the host port", () => {
  const { corpus } = ok(createOefSyntheticCorpus({ xml, state, boundForeignId: "v2", rows: [] }));
  const subject = createOefGateSubject();
  const gate = runGate({ ...subject, descriptor: { ...subject.descriptor, pivot: "partial" }, ontology: [] }, corpus);
  expect(gate.cases.map(c => [c.case, c.status])).toEqual([["G1", "passed"], ["G2", "passed"], ["G3", "passed"]]);
  expect(gate.status).toBe("ok");
});

it("sparx-o6b-namespaces resolves qualified type values and ignores namespace declarations named like data", () => {
  const qualified = xml.toString().replace("<model ", '<model xmlns:o="http://www.opengroup.org/xsd/archimate/3.0/" ')
    .replaceAll("xsi:", "i:").replace("xmlns:xsi=", "xmlns:i=").replaceAll('i:type="', 'i:type="o:')
    .replace("<node ", '<node xmlns:x="urn:ignore" ').replace("<label>", '<label xml:lang="en">');
  const out = ok(writeOefProjection(ok(projectOef(Buffer.from(qualified), { state }))));
  const expected = xml.toString().replace("<label>", '<label xml:lang="en">');
  expect(tree(ok(readXml(out.bytes)).root)).toEqual(tree(ok(readXml(Buffer.from(expected))).root));
});
