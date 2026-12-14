import { describe, expect, it } from "vitest";
import { occurrenceKey } from "../src/diagram-pivot/keys.js";
import { assembleLayoutKeys, type LayoutKeyAssembly, type LayoutKeyEntry } from "../src/sheet-ontology/layout-key.js";
import { assembleLayoutEdges, layoutEdgeFor, type LayoutEdge, type LayoutEdgeAssembly } from "../src/sheet-ontology/layout-edge.js";
import { assembleViewBuckets, type ViewRow } from "../src/sheet-ontology/view-buckets.js";
// B3 (NOTE §6 row B3, amendment §2): `rocc -> relations[k]` over B1 keys — anchors aligned slot-for-slot (null kept, all-null omitted), bent-route labels on a real segment, exact text, paint independent of dash; a test-side inverse writes the canonical `rocc` back and a keyless entry refuses instead of keying an edge under `undefined`.
const CODES = ["invalid-layout-edge", "unaligned-layout-endpoints"], ENDS = [{ role: "source", occurrence: "o1" }, { role: "target", occurrence: "o2" }], row = (key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type: "view", key, row: at, value });
const keysOf = (rows: readonly ViewRow[]): LayoutKeyAssembly => { const s = assembleViewBuckets(rows); return s.ok ? assembleLayoutKeys(s.views[0]!) : { ok: false, code: "invalid-layout-key", subjectRef: "", row: 0 }; };
const fromRows = (rows: readonly ViewRow[]): LayoutEdgeAssembly => assembleLayoutEdges(keysOf(rows)), rowsOf = (extra: Record<string, unknown>, ends: unknown = ENDS): ViewRow[] => [row("view:v"), row("occ:1:v:o1", { entity: "entity:a" }, 3), row("occ:1:v:o2", { entity: "entity:b" }, 4), row("rocc:1:v:r1", { relation: "relation:r", endpoints: ends, ...extra }, 5)];
const run = (extra: Record<string, unknown>, ends?: unknown): LayoutEdgeAssembly => fromRows(rowsOf(extra, ends)), edgeOf = (a: LayoutEdgeAssembly): LayoutEdge | undefined => (a.ok ? [...a.edges.values()][0] : undefined);
const BENT = { waypoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }, TEXT = "first\n\nthird\\n\n", direct = (value: unknown): string => { const r = layoutEdgeFor(value); return r.ok ? "admitted" : r.code; };
const inverse = (edge: LayoutEdge, ends: readonly Record<string, unknown>[]): Record<string, unknown> => ({ relation: "relation:r", endpoints: ends.map((end, i) => { const a = edge.anchors?.[i]; return a ? { ...end, anchor: { side: a.side, position: a.position } } : { ...end }; }), ...(edge.waypoints ? { waypoints: edge.waypoints.map((p) => ({ x: p.x, y: p.y })) } : {}), ...(edge.strokeStyle ? { strokeStyle: edge.strokeStyle } : {}), ...(edge.strokeColor ? { strokeColor: edge.strokeColor } : {}), ...(edge.labels ? { labels: edge.labels.map((l) => ({ text: l.text, segmentIndex: l.segmentIndex, t: l.t })) } : {}) });
const noKey = (k: LayoutKeyAssembly, key?: unknown): LayoutKeyAssembly => (k.ok ? { ...k, relations: k.relations.map((e) => { const c: Record<string, unknown> = { ...e }; if (key === undefined) delete c["key"]; else c["key"] = key; return c; }) as unknown as readonly LayoutKeyEntry[] } : k);
describe("B3 relation layout lift (`layout-edge`)", () => {
  it("aligns endpoint anchors with their slots, omits all-null anchors and keys edges by the B1 tuple", () => {
    const key = occurrenceKey({ viewId: "v", recordRef: "relation:r", n: 0 }), k = key.status === "ok" ? key.key : "", anchored = [{ ...ENDS[0], anchor: { side: "east", position: 0.5 } }, ENDS[1]], both = [{ ...ENDS[0], anchor: { side: "east", position: 1 } }, { ...ENDS[1], anchor: { side: "north", position: 0 } }], a = run({}, anchored);
    expect([a.ok ? a.edges.get(k)?.anchors : "refused", edgeOf(run({}, both))?.anchors, Object.hasOwn(edgeOf(run({})) ?? {}, "anchors")]).toEqual([[{ side: "east", position: 0.5 }, null], [{ side: "east", position: 1 }, { side: "north", position: 0 }], false]);
    const neg = layoutEdgeFor({ endpoints: [{ anchor: { side: "north", position: -0 } }] }); expect([Object.hasOwn(edgeOf(run({}, [{ ...ENDS[0], anchor: null }, { ...ENDS[1], anchor: null }])) ?? {}, "anchors"), neg.ok && Object.is(neg.edge.anchors?.[0]?.position, 0), fromRows([...rowsOf({}, anchored)].reverse())]).toEqual([false, true, a]);
  });
  it("refuses unaligned endpoints, malformed anchors and keyless entries with closed codes, never throwing", () => {
    const cases: readonly (readonly [string, unknown])[] = [["unaligned-layout-endpoints", { endpoints: "o1" }], ["unaligned-layout-endpoints", { endpoints: [42] }], ["invalid-layout-edge", { endpoints: [{ anchor: { side: "middle", position: 0.5 } }] }],
      ["invalid-layout-edge", { endpoints: [{ anchor: { side: "east", position: 1.5 } }] }], ["invalid-layout-edge", { endpoints: [{ anchor: { side: "east", position: Number.NaN } }] }], ["invalid-layout-edge", { endpoints: [{ anchor: { side: "east", position: 0.5, extra: 1 } }] }]];
    expect(cases.map(([, v]) => direct(v))).toEqual(cases.map(([e]) => e));
    expect([cases.map(([, v]) => direct(v)).every((c) => CODES.includes(c)), run({ strokeStyle: "dotted" }), layoutEdgeFor(null), layoutEdgeFor(42), assembleLayoutEdges(null as never), assembleLayoutEdges(noKey(keysOf(rowsOf({})))), assembleLayoutEdges(noKey(keysOf(rowsOf({})), 42))])
      .toEqual([true, { ok: false, code: "invalid-layout-edge", subjectRef: "r1", row: 5 }, { ok: false, code: "invalid-layout-edge" }, { ok: false, code: "invalid-layout-edge" }, { ok: false, code: "invalid-layout-edge", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-edge", subjectRef: "r1", row: 5 }, { ok: false, code: "invalid-layout-edge", subjectRef: "r1", row: 5 }]);
  });
  it("keeps multiline bent-route label text exact on a real segment through B1 and refuses segment defects", () => {
    const label = (segmentIndex: unknown, t: unknown, text: unknown = TEXT) => ({ ...BENT, labels: [{ text, segmentIndex, t }] }), wire = label(1, 0.25), edge: LayoutEdge = { waypoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], labels: [{ text: TEXT, segmentIndex: 1, t: 0.25 }] };
    expect([edgeOf(run(wire)), layoutEdgeFor(wire), direct(label(0, 0)), direct(label(1, 1)), direct({ ...BENT, labels: [] })]).toEqual([edge, { ok: true, edge }, "admitted", "admitted", "admitted"]);
    const cases: readonly (readonly [string, unknown])[] = [["invalid-layout-edge", label(2, 0.5)], ["invalid-layout-edge", label(-1, 0.5)], ["invalid-layout-edge", label(0.5, 0.5)], ["invalid-layout-edge", label(1, -0.1)],
      ["invalid-layout-edge", label(1, 1.1)], ["invalid-layout-edge", label(1, Number.POSITIVE_INFINITY)], ["invalid-layout-edge", label(1, 0.5, 42)], ["invalid-layout-edge", { labels: [{ text: "x", segmentIndex: 0, t: 0 }] }],
      ["invalid-layout-edge", { ...BENT, labels: [{ text: "x", segmentIndex: 0, t: 0, extra: 1 }] }], ["invalid-layout-edge", { waypoints: [{ x: 0, y: 0 }] }], ["invalid-layout-edge", { waypoints: [{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }] }], ["invalid-layout-edge", { waypoints: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 1 }] }]];
    expect(cases.map(([, v]) => direct(v))).toEqual(cases.map(([e]) => e));
  });
  it("round-trips a canonical rocc through B1 and back to the same rocc", () => {
    const ends = [{ role: "source", occurrence: "o1", anchor: { side: "east", position: 0.5 } }, { role: "target", occurrence: "o2" }], extra = { ...BENT, labels: [{ text: TEXT, segmentIndex: 1, t: 0.25 }], strokeStyle: "dashed", strokeColor: "#00ff0080" }, rocc = { relation: "relation:r", endpoints: ends, ...extra }, edge = edgeOf(run(extra, ends)), back = edge === undefined ? null : inverse(edge, ENDS); expect([back, layoutEdgeFor(back)]).toEqual([rocc, layoutEdgeFor(rocc)]);
  });
  it("carries stroke colour independently of dash and refuses bad paint", () => {
    expect([edgeOf(run({ strokeStyle: "dashed", strokeColor: "#00ff0080" })), edgeOf(run({ strokeStyle: "solid", strokeColor: "#aabbcc" })), edgeOf(run({ strokeColor: "#123456" })), edgeOf(run({ strokeStyle: "dashed" })), edgeOf(run({}))])
      .toEqual([{ strokeStyle: "dashed", strokeColor: "#00ff0080" }, { strokeStyle: "solid", strokeColor: "#aabbcc" }, { strokeColor: "#123456" }, { strokeStyle: "dashed" }, {}]);
    const cases: readonly (readonly [string, unknown])[] = [["invalid-layout-edge", { strokeStyle: "dotted" }], ["invalid-layout-edge", { strokeColor: "#AABBCC" }], ["invalid-layout-edge", { strokeColor: "#abc" }],
      ["invalid-layout-edge", { strokeColor: "aabbcc" }], ["invalid-layout-edge", { strokeColor: "#aabbcc0" }], ["invalid-layout-edge", { strokeColor: 42 }]];
    expect(cases.map(([, v]) => direct(v))).toEqual(cases.map(([e]) => e));
  });
});
