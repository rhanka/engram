import { describe, expect, it } from "vitest";
import { occurrenceKey } from "../src/diagram-pivot/keys.js";
import { assembleLayoutKeys, type LayoutKeyAssembly } from "../src/sheet-ontology/layout-key.js";
import { assembleLayoutEdges, layoutEdgeFor, type LayoutEdge, type LayoutEdgeAssembly } from "../src/sheet-ontology/layout-edge.js";
import { assembleViewBuckets, type ViewRow } from "../src/sheet-ontology/view-buckets.js";
// B3 (NOTE §6 row B3, amendment §2): `rocc -> relations[k]` over B1 keys — anchors aligned slot-for-slot (null kept, all-null omitted), bent-route labels on a real segment, exact text, paint independent of dash.
const CODES = ["invalid-layout-edge", "unaligned-layout-endpoints"], row = (key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type: "view", key, row: at, value });
const ENDS = [{ role: "source", occurrence: "o1" }, { role: "target", occurrence: "o2" }];
const fromRows = (rows: readonly ViewRow[]): LayoutEdgeAssembly => { const s = assembleViewBuckets(rows); if (!s.ok) return { ok: false, code: "invalid-layout-edge", subjectRef: "", row: 0 }; const k: LayoutKeyAssembly = assembleLayoutKeys(s.views[0]!); return assembleLayoutEdges(k); };
const rowsOf = (extra: Record<string, unknown>, ends: unknown = ENDS): ViewRow[] => [row("view:v"), row("occ:1:v:o1", { entity: "entity:a" }, 3), row("occ:1:v:o2", { entity: "entity:b" }, 4), row("rocc:1:v:r1", { relation: "relation:r", endpoints: ends, ...extra }, 5)];
const run = (extra: Record<string, unknown>, ends?: unknown): LayoutEdgeAssembly => fromRows(rowsOf(extra, ends)), code = (a: LayoutEdgeAssembly): string => (a.ok ? "admitted" : a.code), edgeOf = (a: LayoutEdgeAssembly): LayoutEdge | undefined => (a.ok ? [...a.edges.values()][0] : undefined);
const BENT = { waypoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }, TEXT = "first\n\nthird\\n\n", direct = (value: unknown): string => { const r = layoutEdgeFor(value); return r.ok ? "admitted" : r.code; };
describe("B3 relation layout lift (`layout-edge`)", () => {
  it("aligns endpoint anchors with their slots, omits all-null anchors and keys edges by the B1 tuple", () => {
    const key = occurrenceKey({ viewId: "v", recordRef: "relation:r", n: 0 }), k = key.status === "ok" ? key.key : "";
    const anchored = [{ ...ENDS[0], anchor: { side: "east", position: 0.5 } }, ENDS[1]], both = [{ ...ENDS[0], anchor: { side: "east", position: 1 } }, { ...ENDS[1], anchor: { side: "north", position: 0 } }], a = run({}, anchored);
    expect([a.ok ? a.edges.get(k)?.anchors : "refused", edgeOf(run({}, both))?.anchors, Object.hasOwn(edgeOf(run({})) ?? {}, "anchors")]).toEqual([[{ side: "east", position: 0.5 }, null], [{ side: "east", position: 1 }, { side: "north", position: 0 }], false]);
    const neg = layoutEdgeFor({ endpoints: [{ anchor: { side: "north", position: -0 } }] });
    expect([Object.hasOwn(edgeOf(run({}, [{ ...ENDS[0], anchor: null }, { ...ENDS[1], anchor: null }])) ?? {}, "anchors"), neg.ok && Object.is(neg.edge.anchors?.[0]?.position, 0), fromRows([...rowsOf({}, anchored)].reverse())]).toEqual([false, true, a]);
  });
  it("refuses unaligned endpoints and malformed anchors with closed codes, never throwing", () => {
    const cases: readonly (readonly [string, unknown])[] = [["unaligned-layout-endpoints", { endpoints: "o1" }], ["unaligned-layout-endpoints", { endpoints: [42] }],
      ["invalid-layout-edge", { endpoints: [{ anchor: { side: "middle", position: 0.5 } }] }], ["invalid-layout-edge", { endpoints: [{ anchor: { side: "east", position: 1.5 } }] }],
      ["invalid-layout-edge", { endpoints: [{ anchor: { side: "east", position: Number.NaN } }] }], ["invalid-layout-edge", { endpoints: [{ anchor: { side: "east", position: 0.5, extra: 1 } }] }]];
    expect(cases.map(([, v]) => direct(v))).toEqual(cases.map(([e]) => e));
    expect([cases.map(([, v]) => direct(v)).every((c) => CODES.includes(c)), run({ strokeStyle: "dotted" }), layoutEdgeFor(null), layoutEdgeFor(42), assembleLayoutEdges(null as never)])
      .toEqual([true, { ok: false, code: "invalid-layout-edge", subjectRef: "r1", row: 5 }, { ok: false, code: "invalid-layout-edge" }, { ok: false, code: "invalid-layout-edge" }, { ok: false, code: "invalid-layout-edge", subjectRef: "", row: 0 }]);
  });
  it("keeps multiline bent-route label text exact on a real segment and refuses segment defects", () => {
    const label = (segmentIndex: unknown, t: unknown, text: unknown = TEXT) => ({ ...BENT, labels: [{ text, segmentIndex, t }] }), good = layoutEdgeFor(label(1, 0.25));
    expect([good.ok && good.edge.labels?.[0]?.text === TEXT && good.edge.labels?.[0]?.segmentIndex === 1, direct(label(0, 0)), direct(label(1, 1)), direct({ ...BENT, labels: [] })]).toEqual([true, "admitted", "admitted", "admitted"]);
    const cases: readonly (readonly [string, unknown])[] = [["invalid-layout-edge", label(2, 0.5)], ["invalid-layout-edge", label(-1, 0.5)], ["invalid-layout-edge", label(0.5, 0.5)],
      ["invalid-layout-edge", label(1, -0.1)], ["invalid-layout-edge", label(1, 1.1)], ["invalid-layout-edge", label(1, Number.POSITIVE_INFINITY)], ["invalid-layout-edge", label(1, 0.5, 42)],
      ["invalid-layout-edge", { labels: [{ text: "x", segmentIndex: 0, t: 0 }] }], ["invalid-layout-edge", { ...BENT, labels: [{ text: "x", segmentIndex: 0, t: 0, extra: 1 }] }],
      ["invalid-layout-edge", { waypoints: [{ x: 0, y: 0 }] }], ["invalid-layout-edge", { waypoints: [{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }] }], ["invalid-layout-edge", { waypoints: [{ x: 0, y: 0, z: 1 }, { x: 1, y: 1 }] }]];
    expect(cases.map(([, v]) => direct(v))).toEqual(cases.map(([e]) => e));
  });
  it("carries stroke colour independently of dash and refuses bad paint", () => {
    expect([edgeOf(run({ strokeStyle: "dashed", strokeColor: "#00ff0080" })), edgeOf(run({ strokeStyle: "solid", strokeColor: "#aabbcc" })), edgeOf(run({ strokeColor: "#123456" })), edgeOf(run({ strokeStyle: "dashed" })), edgeOf(run({}))])
      .toEqual([{ strokeStyle: "dashed", strokeColor: "#00ff0080" }, { strokeStyle: "solid", strokeColor: "#aabbcc" }, { strokeColor: "#123456" }, { strokeStyle: "dashed" }, {}]);
    const cases: readonly (readonly [string, unknown])[] = [["invalid-layout-edge", { strokeStyle: "dotted" }], ["invalid-layout-edge", { strokeColor: "#AABBCC" }], ["invalid-layout-edge", { strokeColor: "#abc" }],
      ["invalid-layout-edge", { strokeColor: "aabbcc" }], ["invalid-layout-edge", { strokeColor: "#aabbcc0" }], ["invalid-layout-edge", { strokeColor: 42 }]];
    expect(cases.map(([, v]) => direct(v))).toEqual(cases.map(([e]) => e));
  });
});
