import { describe, expect, it } from "vitest";
import { assembleLayoutEdges } from "../src/sheet-ontology/layout-edge.js";
import { assembleLayoutKeys, type LayoutKeyAssembly } from "../src/sheet-ontology/layout-key.js";
import { assembleLayoutNesting } from "../src/sheet-ontology/layout-nesting.js";
import { assembleManualLayout, type ManualAssembly, type ManualRequest, type ManualSource } from "../src/sheet-ontology/layout-manual.js";
import { assembleViewBuckets, type ViewRow } from "../src/sheet-ontology/view-buckets.js";
// B6 (NOTE §6 row B6, amendment §3): manual bypasses auto (the engine is never called), applies the stored pre-camera frame
// at (0,0) before the camera and resolves parent space through B5; a missing box, a route that cannot run endpoint 0 → 1 and
// an end off its anchor terminal refuse with closed codes, never a throw. B3 already refuses a label without a route.
const PRESENTATION = { layoutMode: "manual", canvas: { width: 100, height: 100 }, camera: { x: 40, y: 10, zoom: 2 } }, MANUAL: ManualRequest = { presentation: PRESENTATION }, SHIFTED: ManualRequest = { presentation: { layoutMode: "manual", camera: { x: 1000, y: 1000, zoom: 1 } } };
type Spec = readonly [id: string, x: number, y: number, extra?: Record<string, unknown>];
const row = (key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type: "view", key, row: at, value });
const TREE: readonly Spec[] = [["p", 10, 20], ["c", 5, 6, { parentOccurrence: "p", positionSpace: "parent" }], ["g", 1, 2, { parentOccurrence: "c", positionSpace: "parent" }]];
const treeRows = (specs: readonly Spec[] = TREE): ViewRow[] => [row("view:v"), ...specs.map(([id, x, y, more], i) => row(`occ:1:v:${id}`, { entity: `entity:${id}`, geometry: { x, y, width: 10, height: 10 }, ...more }, 3 + i))];
const ENDS = [{ role: "source", occurrence: "o1" }, { role: "target", occurrence: "o2" }];
const edgeRows = (extra: Record<string, unknown> = {}, ends: unknown = ENDS): ViewRow[] => [row("view:v"), row("occ:1:v:o1", { entity: "entity:a", geometry: { x: 0, y: 0, width: 10, height: 10 } }, 3), row("occ:1:v:o2", { entity: "entity:b", geometry: { x: 20, y: 0, width: 10, height: 10 } }, 4), row("rocc:1:v:r1", { relation: "relation:r", endpoints: ends, ...extra }, 5)];
const source = (rows: readonly ViewRow[]): ManualSource => { const s = assembleViewBuckets(rows), keys: LayoutKeyAssembly = s.ok ? assembleLayoutKeys(s.views[0]!) : { ok: false, code: "invalid-layout-key", subjectRef: "", row: 0 }; return { keys, edges: assembleLayoutEdges(keys), nesting: assembleLayoutNesting(keys.ok ? keys.entities : []) }; };
const run = (rows: readonly ViewRow[], request: ManualRequest = MANUAL): ManualAssembly => assembleManualLayout(source(rows), request), code = (a: ManualAssembly): string => (a.ok ? "admitted" : a.code), at = (rows: readonly ViewRow[], request: ManualRequest = MANUAL): string => code(run(rows, request));
const boxes = (a: ManualAssembly): unknown => (a.ok ? a.draws.filter((d) => d.kind === "entity").map((d) => [d.kind === "entity" ? d.id : "", d.kind === "entity" ? d.box : null]) : a), routes = (a: ManualAssembly): unknown => (a.ok ? a.draws.filter((d) => d.kind === "edge").map((d) => (d.kind === "edge" ? [d.route, d.labels] : null)) : a);
describe("B6 manual layout (`layout-manual`)", () => {
  it("applies the stored pre-camera frame at (0,0) before the camera and resolves parent space", () => {
    const a = run(treeRows()), b = run(treeRows(), { presentation: { ...PRESENTATION, camera: { x: -5, y: -7, zoom: 0.5 } } }), NEG = treeRows([["a", -1, 0]]), WIDE = treeRows([["a", 95, 0]]);
    expect([code(a), a.ok && a.mode, boxes(a), a.ok && a.frame, a.ok && a.camera, JSON.stringify(boxes(b)) === JSON.stringify(boxes(a)), boxes(run(treeRows(), SHIFTED))])
      .toEqual(["admitted", "manual", [["c", { x: 15, y: 26, width: 10, height: 10 }], ["g", { x: 16, y: 28, width: 10, height: 10 }], ["p", { x: 10, y: 20, width: 10, height: 10 }]], { width: 100, height: 100 }, { x: 40, y: 10, zoom: 2 }, true, [["c", { x: 15, y: 26, width: 10, height: 10 }], ["g", { x: 16, y: 28, width: 10, height: 10 }], ["p", { x: 10, y: 20, width: 10, height: 10 }]]]);
    expect([at(NEG), at(NEG, { ...MANUAL, di: true }), at(NEG, SHIFTED), at(WIDE), at(WIDE, { ...MANUAL, di: true }), at(treeRows(), { presentation: { layoutMode: "manual", canvas: { width: 0, height: 10 } } }), at(treeRows(), { presentation: { layoutMode: "manual", camera: { x: 0, y: 0 } } }), at(treeRows(), { presentation: { layoutMode: "floating" } })])
      .toEqual(["invalid-manual-frame", "admitted", "invalid-manual-frame", "invalid-manual-frame", "admitted", "invalid-manual-frame", "invalid-manual-frame", "invalid-manual-mode"]);
  });
  it("calls no auto engine in manual mode and delegates exactly once when the mode is auto or omitted", () => {
    let calls = 0; const auto = (): string => { calls += 1; return "placed"; };
    const manual = run(treeRows(), { ...MANUAL, auto }), after = calls, delegated = assembleManualLayout(source(treeRows()), { auto }), omitted = assembleManualLayout(source(treeRows()), {}), bare = run(treeRows(), { presentation: { layoutMode: "manual" } });
    expect([code(manual), after, code(delegated), delegated.ok && delegated.mode, delegated.ok && delegated.auto, code(omitted), omitted.ok && omitted.draws.length, calls, code(bare), bare.ok && bare.frame, bare.ok && bare.camera])
      .toEqual(["admitted", 0, "admitted", "auto", "placed", "admitted", 0, 1, "admitted", undefined, undefined]);
  });
  it("refuses a missing box and an incomplete legend origin with closed codes, never throwing", () => {
    const noBox = treeRows().map((r) => (r.key.endsWith(":g") ? { ...r, value: { entity: "entity:g" } } : r)), text = { presentation: { form: "legend-key", text: { title: "T" } } }, real = source(edgeRows());
    const pruned: ManualSource = { ...real, nesting: real.nesting.ok ? { ...real.nesting, byId: new Map([...real.nesting.byId].filter(([id]) => id !== "o2")) } : real.nesting };
    expect([run(noBox), run(treeRows([["l", 0, 0, text]])), code(run(treeRows([["l", 0, 0, { ...text, legendText: { title: { x: 1, y: 2 } } }]]))), assembleManualLayout(pruned, MANUAL), assembleManualLayout(null as never, MANUAL), assembleManualLayout({ ...real, keys: { ok: false, code: "invalid-layout-key", subjectRef: "k", row: 7 } }, MANUAL)])
      .toEqual([{ ok: false, code: "invalid-entity-box", subjectRef: "g", row: 5 }, { ok: false, code: "manual-legend-incomplete", subjectRef: "l", row: 0 }, "admitted", { ok: false, code: "manual-missing-box", subjectRef: "r1", row: 5 }, { ok: false, code: "invalid-manual-mode", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-key", subjectRef: "k", row: 7 }]);
  });
  it("requires declared routes and matches anchor terminals exactly, else draws centre-to-centre", () => {
    const ends = (head: unknown, tail: unknown): unknown => [{ role: "source", occurrence: "o1", anchor: head }, { role: "target", occurrence: "o2", anchor: tail }], east = { side: "east", position: 0.5 }, west = { side: "west", position: 0.5 }, exact = [{ x: 10, y: 5 }, { x: 20, y: 5 }];
    expect([routes(run(edgeRows({ waypoints: exact }, ends(east, west)))), routes(run(edgeRows({}))), code(run(edgeRows({ waypoints: [{ x: 10, y: 5 }, { x: 20, y: 6 }] }, ends(east, west)))), code(run(edgeRows({ waypoints: [{ x: 10, y: 6 }, { x: 20, y: 5 }] }, ends(east, west)))), code(run(edgeRows({ waypoints: [{ x: 25, y: 5 }, { x: 5, y: 5 }] }))), code(run(edgeRows({ waypoints: [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 25, y: 5 }] }))), code(run(edgeRows({}, ends(east, west)))), code(run(edgeRows({ labels: [{ text: "x", segmentIndex: 0, t: 0.5 }] }))), code(run(edgeRows({}, ENDS), { ...MANUAL, frozen: true })), code(run(edgeRows({ waypoints: exact }, ENDS), { ...MANUAL, frozen: true })), routes(run(edgeRows({ waypoints: [{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 25, y: 5 }], labels: [{ text: "x", segmentIndex: 1, t: 0.5 }] })))])
      .toEqual([[[[{ x: 10, y: 5 }, { x: 20, y: 5 }], undefined]], [[[{ x: 5, y: 5 }, { x: 25, y: 5 }], undefined]], "manual-terminal-mismatch", "manual-terminal-mismatch", "invalid-manual-route", "invalid-manual-route", "invalid-manual-route", "invalid-layout-edge", "invalid-manual-route", "admitted", [[[{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 25, y: 5 }], [{ text: "x", segmentIndex: 1, t: 0.5 }]]]]);
  });
});
