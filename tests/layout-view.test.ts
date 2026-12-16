import { describe, expect, it } from "vitest";
import { layoutViewRows, liftViewLayout, type LayoutView, type LayoutViewLift } from "../src/sheet-ontology/layout-view.js";
import { assembleViewBuckets, type ViewRow, type ViewScope } from "../src/sheet-ontology/view-buckets.js";
// B4 (NOTE §6 row B4, amendment §2): camera-led `presentation`, `pocc.side,order,anchor` into `ports` (port and owner refs
// stay in the view), labelled `groups`, `summary.label,strokeStyle?` and scoped `layout.hints|folds:<viewId>`; explicit `{}` stays explicit.
const row = (type: string, key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type, key, row: at, value }); const scopeOf = (rows: readonly ViewRow[]): ViewScope | undefined => { const a = assembleViewBuckets(rows); return a.ok ? a.views[0] : undefined; };
const lift = (rows: readonly ViewRow[]): LayoutViewLift => liftViewLayout(scopeOf(rows) as ViewScope, rows), code = (rows: readonly ViewRow[]): string => { const a = lift(rows); return a.ok ? "admitted" : a.code; };
const relift = (view: LayoutView): LayoutView | undefined => { const out = layoutViewRows(view); if (!out.ok) return undefined; const back = lift(out.rows); return back.ok ? back.view : undefined; };
const P = { camera: { x: 0, y: 0, zoom: 1 } }, header = (value: Record<string, unknown>, at = 3): ViewRow => row("view", "view:v", value, at), inView = (name: string, value: Record<string, unknown>): readonly ViewRow[] => [header({ presentation: P }), row("view", `${name}:1:v:x`, value, 4)];
const GOOD: readonly ViewRow[] = [row("constraint", "layout.folds:v:1", { g1: true }, 2), row("view", "view:v:1", { presentation: { camera: { x: -0, y: 2.5, zoom: 1 }, grid: { size: 8, snap: true }, theme: "dark" } }, 3),
  row("view", "group:3:v:1:g1", { label: "Zone" }, 4), row("view", "pocc:3:v:1:p1", { port: "port:a", ownerOccurrence: "o1", side: "north", order: 2, anchor: 0.25 }, 5), row("view", "summary:3:v:1:s1", { label: "Total", strokeStyle: "dashed" }, 6)];
describe("B4 view layout slice (`layout-view`)", () => {
  it("lifts the camera, ports, labelled group, summary and scoped folds; its inverse re-emits them in rank order", () => {
    const a = lift(GOOD); if (!a.ok) throw new Error(a.code);
    const camera = a.view.presentation["camera"] as Record<string, number>; expect([a.view.viewId, camera["x"], Object.is(camera["x"], -0), a.view.summaryMarker]).toEqual(["v:1", 0, false, false]);
    expect(JSON.stringify(a.view)).toBe('{"viewId":"v:1","presentation":{"camera":{"x":0,"y":2.5,"zoom":1},"grid":{"size":8,"snap":true},"theme":"dark"},"ports":{"p1":{"side":"north","order":2,"anchor":0.25}},"portBindings":{"p1":{"port":"port:a","ownerOccurrence":"o1"}},"groups":{"g1":{"label":"Zone"}},"summaries":{"s1":{"label":"Total","strokeStyle":"dashed"}},"summaryMarker":false,"folds":{"g1":true}}');
    const out = layoutViewRows(a.view); if (!out.ok) throw new Error(out.code);
    expect(out.rows.map((r) => `${r.type} ${r.key}`)).toEqual(["constraint layout.folds:v:1", "view view:v:1", "view group:3:v:1:g1", "view pocc:3:v:1:p1", "view summary:3:v:1:s1"]);
    expect(out.rows.map((r) => JSON.stringify(r.value))).toEqual(['{"g1":true}', '{"presentation":{"camera":{"x":0,"y":2.5,"zoom":1},"grid":{"size":8,"snap":true},"theme":"dark"}}', '{"label":"Zone"}', '{"port":"port:a","ownerOccurrence":"o1","side":"north","order":2,"anchor":0.25}', '{"label":"Total","strokeStyle":"dashed"}']);
    expect([relift(a.view), out.rows.every((r) => r.row === 0 && r.key.length <= 200)]).toEqual([a.view, true]);
  });
  it("keeps an explicit empty map explicit, invents no absent one, emits only its own header carriers, and leaves port binding to B8", () => {
    const a = lift([header({ presentation: P }), row("view", "pocc:1:v:p", { port: "port:a", ownerOccurrence: "ghost", side: "east", order: 0, anchor: 0 }, 4)]), b = lift([header({ presentation: { ...P, theme: "dark" } })]); if (!a.ok || !b.ok) throw new Error("refused");
    expect([Object.hasOwn(b.view, "folds"), Object.hasOwn(b.view, "hints"), b.view.summaryMarker, b.view.summaries, b.view.groups, a.view.ports["p"], a.view.portBindings["p"]]).toEqual([false, false, false, {}, {}, { side: "east", order: 0, anchor: 0 }, { port: "port:a", ownerOccurrence: "ghost" }]);
    expect(layoutViewRows(b.view)).toEqual({ ok: true, rows: [{ type: "view", key: "view:v", row: 0, value: { presentation: { camera: { x: 0, y: 0, zoom: 1 }, theme: "dark" } } }] });
    const c = lift([row("constraint", "layout.hints:v", { seed: 1 }, 2), row("constraint", "layout.folds:v", {}, 3), header({ presentation: P }, 4)]); if (!c.ok) throw new Error(c.code);
    expect([c.view.folds, Object.hasOwn(c.view, "folds"), c.view.hints, relift(c.view)]).toEqual([{}, true, { seed: 1 }, c.view]);
    const marker = lift([row("view", "view:v", { presentation: P, summaryLabels: {} }, 4)]); if (!marker.ok) throw new Error(marker.code);
    expect([marker.view.summaries, marker.view.summaryMarker, layoutViewRows(marker.view)]).toEqual([{}, true, { ok: true, rows: [{ type: "view", key: "view:v", row: 0, value: { presentation: P, summaryLabels: {} } }] }]);
    // An explicit empty `hints` stays explicit and round-trips, while another view's scoped map is neither lifted nor emitted.
    const h = lift([row("constraint", "layout.hints:v", {}, 2), row("constraint", "layout.hints:other", { seed: 1 }, 3), header({ presentation: P }, 4)]); if (!h.ok) throw new Error(h.code);
    expect([h.view.hints, Object.hasOwn(h.view, "folds"), relift(h.view), layoutViewRows(h.view)])
      .toEqual([{}, false, h.view, { ok: true, rows: [{ type: "constraint", key: "layout.hints:v", row: 0, value: {} }, { type: "view", key: "view:v", row: 0, value: { presentation: P } }] }]);
    // `diagram` survives both directions and a summary without `strokeStyle` never gains one.
    const dg = lift([header({ presentation: { ...P, diagram: { page: "1" } } }), row("view", "summary:1:v:s", { label: "Only" }, 4)]); if (!dg.ok) throw new Error(dg.code);
    expect([dg.view.presentation["diagram"], relift(dg.view)?.presentation["diagram"], JSON.stringify(dg.view.summaries), JSON.stringify(layoutViewRows(dg.view))]).toEqual([{ page: "1" }, { page: "1" }, '{"s":{"label":"Only"}}',
      '{"ok":true,"rows":[{"type":"view","key":"view:v","row":0,"value":{"presentation":{"camera":{"x":0,"y":0,"zoom":1},"diagram":{"page":"1"}}}},{"type":"view","key":"summary:1:v:s","row":0,"value":{"label":"Only"}}]}']);
  });
  it("refuses malformed camera, presentation, port, group, summary and fold shapes with closed codes, never throwing", () => {
    const cases: readonly (readonly [string, readonly ViewRow[]])[] = [["admitted", [header({ presentation: P })]], ["invalid-layout-view", [header({})]], ["invalid-layout-view", [header({ presentation: null })]], ["invalid-layout-view", [header({ presentation: { ...P, shadow: true } })]], ["invalid-layout-view", [header({ presentation: { ...P, grid: { size: Number.POSITIVE_INFINITY, snap: true } } })]],
      ["invalid-layout-view", [header({ presentation: { ...P, grid: { size: 8, snap: true, id: "unexpected" } } })]], ["invalid-layout-camera", [header({ presentation: { camera: { x: 0, y: 0 } } })]], ["invalid-layout-camera", [header({ presentation: { camera: { x: Number.NaN, y: 0, zoom: 1 } } })]], ["invalid-layout-camera", [header({ presentation: { camera: { x: 0, y: 0, zoom: 1, w: 1 } } })]], ["unsupported-layout-field", [header({ presentation: { ...P, canvas: { width: 1, height: 1 } } })]],
      ["invalid-layout-port", inView("pocc", { port: "port:a", ownerOccurrence: "o", side: "up", order: 0, anchor: 0 })], ["invalid-layout-port", inView("pocc", { port: "port:a", ownerOccurrence: "o", side: "east", order: Number.POSITIVE_INFINITY, anchor: 0 })], ["invalid-layout-port", inView("pocc", { port: "port:a", ownerOccurrence: "o", side: "east", order: 0, anchor: 1.5 })], ["invalid-layout-port", inView("pocc", { ownerOccurrence: "o", side: "east", order: 0, anchor: 0 })],
      ["invalid-layout-group", inView("group", {})], ["invalid-layout-group", inView("group", { label: "Z", collapsed: true })], ["invalid-layout-summary", inView("summary", { label: "L", strokeStyle: "dotted" })], ["invalid-layout-summary", inView("summary", { label: "L", targetOccurrence: "o" })],
      ["invalid-layout-fold", [row("constraint", "layout.folds:v", "nope" as unknown as Record<string, unknown>, 2), header({ presentation: P }, 4)]], ["invalid-layout-fold", [row("constraint", "layout.hints:v", {}, 2), row("constraint", "layout.hints:v", {}, 3), header({ presentation: P }, 4)]]];
    expect(cases.map(([, rows]) => code(rows))).toEqual(cases.map(([expected]) => expected));
    // Deferred later-lot fields refuse one by one, under the same `unsupported-layout-field` code as `canvas`.
    expect(["layoutMode", "via", "bpmnDi"].map((field) => code([header({ presentation: { ...P, [field]: 1 } })]))).toEqual(Array(3).fill("unsupported-layout-field"));
    const lifted = lift([header({ presentation: P })]), view = lifted.ok ? lifted.view : (null as unknown as LayoutView);
    expect([liftViewLayout(null as unknown as ViewScope, []), layoutViewRows(null as unknown as LayoutView), layoutViewRows({ ...view, viewId: "" }), layoutViewRows({ ...view, viewId: "x".repeat(200) }), layoutViewRows({ ...view, ports: { p: { side: "east", order: 0, anchor: 0 } } })]).toEqual([{ ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "x".repeat(200), row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "v", row: 0 }]);
    // A slice that is not a readable row refuses at the boundary, in every bucket, instead of throwing on `slice.row`.
    const bare = (buckets: Record<string, unknown>): ViewScope => ({ viewId: "v", header: row("view", "view:v", { presentation: P }), summaryMarker: false, buckets: { group: [], occ: [], pocc: [], rocc: [], summary: [], ...buckets } } as unknown as ViewScope);
    expect([bare({ pocc: [null] }), bare({ group: [null] }), bare({ summary: [null] }), bare({ pocc: [{ id: "p", row: null }] })].map((scope) => liftViewLayout(scope, []))).toEqual(Array(4).fill({ ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }));
  });
  it("revalidates every nested inverse record, so nothing unliftable is emitted and nothing is silently dropped", () => {
    const base = lift([header({ presentation: P }), row("view", "group:1:v:g", { label: "Z" }, 4), row("view", "pocc:1:v:p", { port: "port:a", ownerOccurrence: "o", side: "east", order: 0, anchor: 0 }, 5), row("view", "summary:1:v:s", { label: "L" }, 6)]);
    if (!base.ok) throw new Error(base.code);
    const view = base.view, at = (patch: Readonly<Record<string, unknown>>): string => { const out = layoutViewRows({ ...view, ...patch } as LayoutView); return out.ok ? "emitted" : `${out.code}:${out.subjectRef}`; };
    expect([at({ ports: {} }), at({ portBindings: {} }), at({ groups: { g: null } }), at({ ports: { p: { side: "up", order: 0, anchor: 0 } } }), at({ portBindings: { p: { port: "", ownerOccurrence: "o" } } }),
      at({ ports: { p: { side: "east", order: 0, anchor: 2 } } }), at({ groups: { g: { label: "Z", collapsed: true } } }), at({ summaries: { s: { label: "L", strokeStyle: "dotted" } } }), at({ presentation: { camera: { x: 0, y: Number.NaN, zoom: 1 } } }),
      at({ presentation: { ...P, grid: { size: 8, snap: true, id: "unexpected" } } }), at({ presentation: { ...P, via: ["a"] } }), at({ hints: null }), at({ extra: true }), at({})])
      .toEqual(["invalid-layout-view:v", "invalid-layout-view:v", "invalid-layout-group:g", "invalid-layout-port:p", "invalid-layout-port:p", "invalid-layout-port:p", "invalid-layout-group:g", "invalid-layout-summary:s", "invalid-layout-camera:camera",
        "invalid-layout-view:grid", "unsupported-layout-field:via", "invalid-layout-view:v", "invalid-layout-view:extra", "emitted"]);
  });
});
