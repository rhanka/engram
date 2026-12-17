import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import * as state from "../../src/diagram-pivot/sparx-state.js";
import * as writer from "../../src/diagram-pivot/oef/oef-write.js";
import { runOefO6 } from "../../src/diagram-pivot/oef/oef-ea-gate.js";

const file = readFileSync(new URL("./fixtures/oef/sparx-o6-foreign.oef", import.meta.url), "utf8");
const bytes = (xml: string) => new TextEncoder().encode(xml);
const source = { elements: 2, relationships: 1, views: 2, nodes: 3, connections: 1, repeatedOccurrences: 2,
  withinViewRepeatedOccurrences: 0, crossViewRepeatedOccurrences: 2, boxes: 3, waypoints: 2 };
const equal = { elements: true, relationships: true, views: true, nodes: true, connections: true, repeatedOccurrences: true,
  withinViewRepeatedOccurrences: true, crossViewRepeatedOccurrences: true, boxes: true, waypoints: true };
const complete = { source, roundTrip: source, equal, boxes: { preserved: 3, total: 3 }, waypoints: { preserved: 2, total: 2 } };

afterEach(() => { vi.restoreAllMocks(); });

// Change only the bytes crossing the writer/reader boundary. Both projections use the real codec.
function edited(change: (text: string) => string, input = file) {
  const write = writer.writeOefProjection;
  vi.spyOn(writer, "writeOefProjection").mockImplementationOnce(projection => {
    const result = write(projection);
    if (result.status !== "ok") throw new Error("fixture export failed");
    return { ...result, bytes: bytes(change(new TextDecoder().decode(result.bytes))) };
  });
  return runOefO6(bytes(input));
}
function incomplete(...paths: string[]) {
  return { status: "refused", diagnostics: paths.map(path => ({ kind: "refused", code: "codec-projection-incomplete", path })) };
}

it("sparx-o6-counts returns only the measured counts on success", () => {
  expect(runOefO6(bytes(file))).toStrictEqual({ status: "ok", counts: complete });
});

it.each([
  ["box-x", 'x="72"', 'x="73"', "boxes", 2],
  ["box-y", 'y="144"', 'y="141"', "boxes", 2],
  ["box-width", 'width="120"', 'width="121"', "boxes", 2],
  ["box-height", 'height="88"', 'height="89"', "boxes", 2],
  ["waypoint-x", 'x="216"', 'x="215"', "waypoints", 1],
  ["waypoint-y", 'y="176"', 'y="177"', "waypoints", 1],
] as const)("sparx-o6-moved-%s refuses equal counts with a single coordinate change", (_, from, to, field, kept) => {
  expect(edited(xml => xml.replace(from, to))).toMatchObject({
    ...incomplete(field), counts: { ...complete, [field]: { preserved: kept, total: source[field] } },
  });
});

it("sparx-o6-route-order refuses permuted waypoints", () => {
  expect(edited(xml => xml.replace(/(<bendpoint[^>]*\/>)(<bendpoint[^>]*\/>)/, "$2$1"))).toMatchObject({
    ...incomplete("waypoints"), counts: { ...complete, waypoints: { preserved: 0, total: 2 } },
  });
});

it("sparx-o6-box-owner refuses exchanging intact boxes between occurrences", () => {
  const swapped = edited(xml => xml.replace(/(<bounds[^>]*\/>)(.*?)(<bounds[^>]*\/>)/, "$3$2$1"));
  expect(swapped).toMatchObject({ ...incomplete("boxes"), counts: { ...complete, boxes: { preserved: 1, total: 3 } } });
});

it.each([
  ["boxes", /<bounds[^>]*\/>/, 2, ["boxes", "counts"]],
  ["waypoints", /<bendpoint[^>]*y="176"[^>]*\/>/, 1, ["counts", "waypoints"]],
] as const)("sparx-o6-missing-%s refuses loss and records the original denominator", (field, pattern, kept, paths) => {
  expect(edited(xml => xml.replace(pattern, ""))).toMatchObject({
    ...incomplete(...paths), counts: { source, roundTrip: { ...source, [field]: kept },
      equal: { ...equal, [field]: false }, [field]: { preserved: kept, total: source[field] } },
  });
});

it.each([
  ["elements", "</elements>", '<element identifier="e" xsi:type="Node"><name>GAMMA</name></element>'],
  ["relationships", "</relationships>", '<relationship identifier="r" xsi:type="Serving" source="id-00000000-0000-4000-8000-000000000002" target="id-00000000-0000-4000-8000-000000000003"/>'],
  ["waypoints", "</connection>", '<bendpoint x="8" y="9"/>'],
] as const)("sparx-o6-extra-%s fails when every original placement is present", (field, end, extra) => {
  expect(edited(xml => xml.replace(end, extra + end))).toMatchObject({
    ...incomplete("counts"), counts: { ...complete, equal: { ...equal, [field]: false }, roundTrip: { ...source, [field]: source[field] + 1 } },
  });
});

const oneView = file.replace(/<diagrams>[\s\S]*?<\/diagrams>/, "");
const extraNode = '<node identifier="n" elementRef="id-00000000-0000-4000-8000-000000000002"/>';

it("sparx-o6-no-repeat refuses a file that cannot witness X1-d", () => {
  const none = { views: 1, repeatedOccurrences: 0, withinViewRepeatedOccurrences: 0, crossViewRepeatedOccurrences: 0 };
  expect(runOefO6(bytes(oneView))).toMatchObject({ ...incomplete("repeatedOccurrences"), counts: { source: none, roundTrip: none } });
});

it.each([
  [1, oneView, 3, 2, 0],
  [2, file, 4, 3, 3],
] as const)("sparx-o6-within-view counts each drawing once (view count %i)", (views, xml, nodes, total, across) => {
  const input = xml.replace("<connection ", extraNode + "<connection ");
  const expected = { ...source, views, nodes, boxes: nodes - 1, repeatedOccurrences: total,
    withinViewRepeatedOccurrences: 2, crossViewRepeatedOccurrences: across };
  expect(runOefO6(bytes(input))).toMatchObject({ status: "ok", counts: { source: expected, roundTrip: expected, equal } });
});

it("sparx-o6-within-view refuses a different repeated element in one view even with identical counts and geometry", () => {
  const input = oneView.replace("<connection ", extraNode + "<connection ");
  const changed = edited(xml => xml.replace(/<node[^>]*identifier="n"[^>]*>/, node =>
    node.replace('identifier="n"', 'identifier="other"').replace("000000000002", "000000000003")), input);
  expect(changed).toMatchObject({ ...incomplete("repeatedOccurrences"), counts: { equal } });
});

it("sparx-o6-replaced-repeat refuses a different repeated element even without boxes", () => {
  const unboxed = file.replace(/<bounds[^>]*\/>/g, "");
  const changed = edited(xml => xml.replace(/<node[^>]*000000000010[^>]*>/, node =>
    node.replace("000000000010", "000000000012").replace("000000000002", "000000000003")), unboxed);
  expect(changed).toMatchObject({ ...incomplete("repeatedOccurrences"), counts: {
    equal, source: { ...source, boxes: 0 }, roundTrip: { ...source, boxes: 0 }, boxes: { preserved: 0, total: 0 },
  } });
});

it("sparx-o6-lost-view refuses the loss of an entire diagram and its repeated node", () => {
  expect(edited(xml => xml.replace(/<diagram [^>]*viewpoint="Business"[\s\S]*?<\/diagram>/, ""))).toMatchObject({
    ...incomplete("boxes", "counts", "repeatedOccurrences"), counts: {
      source, roundTrip: { ...source, views: 1, nodes: 2, repeatedOccurrences: 0, crossViewRepeatedOccurrences: 0, boxes: 2 },
      equal: { ...equal, views: false, nodes: false, repeatedOccurrences: false, crossViewRepeatedOccurrences: false, boxes: false },
      boxes: { preserved: 2, total: 3 }, waypoints: { preserved: 2, total: 2 },
    },
  });
});

it("sparx-o6-state propagates a refusal from the state sealer", () => {
  const fault = state.sealSparxState({ codec: "oef", version: "", bindings: [], baselines: [] });
  vi.spyOn(state, "sealSparxState").mockReturnValueOnce(fault);
  expect(runOefO6(bytes(file))).toMatchObject({ status: "refused", diagnostics: [{ kind: "refused", code: "codec-state-invalid" }], counts: {} });
});

it("sparx-o6-input propagates closed admission failure", () => {
  expect(runOefO6(bytes("<ALPHA/>"))).toMatchObject({ status: "refused", counts: {},
    diagnostics: [{ kind: "refused", code: "graph-codec-out-of-scope", path: "oef.namespace" }] });
});

it("sparx-o6-export preserves source counts on a writer refusal", () => {
  expect(runOefO6(bytes(file.replace('width="120"', 'width="-1"')))).toMatchObject({
    status: "refused", diagnostics: [{ kind: "refused", code: "codec-input-invalid" }], counts: { source },
  });
});

it("sparx-o6-reimport propagates failure on invalid export bytes", () => {
  expect(edited(() => "<")).toMatchObject({ status: "refused", counts: { source },
    diagnostics: [{ kind: "refused", code: "codec-read-malformed" }] });
});
