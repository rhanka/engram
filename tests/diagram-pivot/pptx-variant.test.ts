import { expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { readVariantShapes } from "../../src/diagram-pivot/pptx/provider.js";
import slide from "./slide-16x9.v1.json";

const { input, expected } = slide;
const projected = toPivot(input.envelope);
if (projected.status !== "ok") throw Error(JSON.stringify(projected));
const pivot = projected.pivot;
const read = (value: unknown, frame = input.frame) => readVariantShapes(value, pivot, frame);
const edge = "occurrence:r.usage", node = "occurrence:e.clerk";
const place = "body.placement", geometry = place + ".geometry";
function refused(path: string, code = "codec-input-invalid") {
  return { status: "refused", diagnostics: [{ kind: "refused", code, path, message: expect.any(String) }] };
}

it("replays the published peer projection, all bends and glue evidence", () => {
  expect(pivot).toStrictEqual(expected.pivot);
  expect(read(input.shapes)).toStrictEqual(expected.reader);
  expect(read(JSON.stringify(input.shapes))).toStrictEqual(expected.reader);
  expect(digestOfPreimage(expected.reader.placement)).toBe("58acc2357116649d59262ed589c05becfd8befe5517e2ad2d8b6db708dc100db");
});

it("distinguishes unsupported contracts, missing data and malformed data", () => {
  expect(read(undefined)).toStrictEqual(refused("shapes", "codec-input-missing"));
  expect(read(input.shapes, "poster")).toStrictEqual(refused("frame", "codec-frame-unsupported"));
  expect(read(expected.reader.placement)).toStrictEqual(refused("shapes.pin", "codec-contract-unsupported"));
  const raw = JSON.stringify(input.shapes);
  expect(read('{"p\\u0069n":0,' + raw.slice(1))).toStrictEqual(refused("shapes"));
  expect(read("{")).toStrictEqual(refused("shapes"));
  expect(read([])).toStrictEqual(refused("shapes"));
  expect(read({ ...input.shapes, contentDigest: "a".repeat(64) })).toStrictEqual(refused("shapes.contentDigest"));
});

// Re-seal both layers so a stale hash cannot mask a missing semantic check.
function change(path: string, value: unknown, stale = false) {
  const shapes = structuredClone(input.shapes);
  const parts = path.split(/(?<!occurrence:[er])\./), key = parts.pop()!;
  const parent = parts.reduce((o, k) => o[k], shapes as any);
  if (value === undefined) delete parent[key];
  else parent[key] = value;
  const { body, pin } = shapes;
  const { digest, ...preimage } = body.placement.geometry;
  if (!stale) body.placement.geometry.digest = digestOfPreimage(preimage);
  shapes.contentDigest = digestOfPreimage({ pin, body });
  return shapes;
}

it("checks the independent geometry and contract digests", () => {
  expect(read(change("pin.contentDigest", "a".repeat(64)))).toStrictEqual(refused("shapes.pin", "codec-contract-unsupported"));
  expect(read(change(geometry + ".origin", "preserved", true))).toStrictEqual(refused("shapes." + geometry + ".digest"));
});

const route = geometry + ".routes." + edge, box = geometry + ".boxes." + node;
const side = place + ".sides." + edge;
const cases: [string, unknown, string?][] = [
  ["body.conformance", "close"], ["body.notationPin.version", "1"], ["body.layout.targetWidth", 0],
  ["body.layout.core", "0.1"], ["body.layout.canvas", 1], ["body.layout", []], ["body.source.entry", undefined],
  ["body.layout.targetWidth", "1"], ["body.layout.extra", true], ["body.nodes. ", {}, "body.nodes"],
  [place + ".erd", { ends: {}, rows: {} }], [place + ".frame", "poster"], [place + ".viewId", "other"],
  [geometry + ".view", "other"], [geometry + ".frame", "px"], [geometry + ".origin", "preserved"],
  ["body.source.entry", "wrong", "body.source"], ["body.nodes." + node + ".layer", "strategy", "body.nodes"],
  ["body.nodes." + node + ".entity", "entity:roster", "body.nodes"], ["body.nodes.extra", input.shapes.body.nodes[node], "body.nodes"],
  ["body.edges." + edge + ".target", node, "body.edges"], ["body.edges." + edge + ".source", node, "body.edges"],
  [side + ".source", "left"], [side + ".target", "bottom"], [side + ".target", "north"],
  [side, undefined, place + ".sides"], [box, undefined, geometry + ".boxes"], [route, undefined, geometry + ".routes"],
  [geometry + ".labels", { [edge]: input.shapes.body.contentBounds }], [geometry + ".zoneBoxes", {}],
  [geometry + ".provenance." + node, undefined, geometry + ".provenance"], [geometry + ".provenance." + node, "author"],
  [route, []], [route, {}], [route + ".0.x", false, route + "[0].x"],
  [route + ".1.x", -1, route], [route + ".3", input.shapes.body.placement.geometry.routes[edge][0], route],
  [route + ".3.x", 270, side + ".target"], [route + ".0.y", 140, side + ".source"],
  [box + ".x", -1, box], [box + ".height", 0], ["body.contentBounds.x", 0.001, "body.contentBounds"],
  [place + ".scene.width", 700, place + ".scene"],
];
it.each(cases)("refuses %s = %j after fresh hashes", (path, value, at = path) => {
  expect(read(change(path, value))).toStrictEqual(refused("shapes." + at));
});

const n = "pivot.nodes." + node, e = "pivot.edges." + edge;
const mutations: [string, (p: any) => void][] = [
  ["pivot", p => p.format = "engram.diagram-pivot/0.1.0"],
  ["pivot", p => p.views[0].nodes = []],
  [n, p => p.views[0].nodes[0].collapsed = true],
  [n, p => p.elements[0].profile = "erd-ie@1"],
  [n, p => p.elements[0].type = "unknown"],
  [n + ".layer", p => p.elements[0].attributes.layer.value = "physical"],
  [n + ".operator", p => p.elements[0].attributes.operator = "or"],
  [n + ".operator", p => { p.elements[0].type = "junction"; p.elements[0].attributes = {}; }],
  [n + ".layer", p => p.elements[0].attributes.layer = {}],
  [e + ".strength", p => p.relations[1].attributes.strength = 3],
  [e, p => p.relations[1].profile = "erd-ie@1"],
  [e, p => p.relations[1].type = "groupingContainment"],
  [e + ".directed", p => p.relations[1].attributes.directed = "true"],
  [e + ".accessMode", p => p.relations[1].attributes.accessMode = "other"],
  [e, p => { p.relations[1].relation = "usage"; p.views[0].edges[1].relation = "usage"; }],
  [n, p => { p.elements[0].entity = "clerk"; p.views[0].nodes[0].entity = "clerk"; }],
  [e + ".target", p => p.relations[1].ends[1].part = "column"],
  [e + ".source", p => p.relations[1].ends[0].entity = "entity:roster"],
  [e + ".target", p => p.views[0].edges[1].ends[1].role = "source"],
  ["shapes." + geometry + ".labels", p => p.relations[1].name = "visible"],
  ["shapes." + geometry + ".labels", p => p.relations[1].attributes.directed = { kind: "boolean", value: true }],
  ["shapes." + geometry + ".boxes." + node, p => p.views[0].nodes[0].parent = "occurrence:e.handling"],
  ["pivot.zones.z", p => p.views[0].zones = [{ zone: "z", members: [] }]],
  ["pivot.zones." + edge, p => p.views[0].zones = [{ zone: edge, members: [node] }]],
  ["shapes." + geometry + ".zoneBoxes", p => p.views[0].zones = [{ zone: "z", members: [node] }]],
];
it.each(mutations)("checks semantic evidence at %s", (path, mutate) => {
  const copy = structuredClone(pivot);
  mutate(copy);
  expect(readVariantShapes(input.shapes, copy, input.frame)).toStrictEqual(refused(path));
});

it("rejects unsafe frame coordinates even when the rounded scene matches", () => {
  const shapes = change("body.contentBounds.x", 2 ** 46);
  shapes.body.placement.scene.x += 2 ** 46;
  shapes.contentDigest = digestOfPreimage({ pin: shapes.pin, body: shapes.body });
  expect(read(shapes)).toStrictEqual(refused("shapes." + place + ".scene"));
});

it("checks zone membership against actual node extents", () => {
  const { pin, body } = structuredClone(input.shapes);
  const { digest, ...base } = body.placement.geometry;
  const data = { ...base, zoneBoxes: { z: { x: 0, y: 0, width: 10, height: 10 } },
    provenance: { ...base.provenance, z: "approximate" } };
  body.placement.geometry = { ...data, digest: digestOfPreimage(data) };
  const view = { ...pivot.views[0]!, zones: [{ zone: "z", members: [node] }] };
  const shapes = { pin, body, contentDigest: digestOfPreimage({ pin, body }) };
  expect(readVariantShapes(shapes, { ...pivot, views: [view] }, input.frame))
    .toStrictEqual(refused("shapes." + geometry + ".zoneBoxes.z"));
});
