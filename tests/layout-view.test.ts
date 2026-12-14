import { describe, expect, it } from "vitest";
import { layoutViewRows, liftViewLayout, type LayoutView, type LayoutViewLift } from "../src/sheet-ontology/layout-view.js";
import { assembleViewBuckets, type ViewRow, type ViewScope } from "../src/sheet-ontology/view-buckets.js";
// B4 (NOTE §6 row B4, amendment §2): camera-led `presentation`, `pocc.side,order,anchor` into `ports` (port and owner refs
// stay in the view), labelled `groups`, `summary.label,strokeStyle?` and scoped `layout.hints|folds:<viewId>`; explicit `{}` stays explicit.
const CODES = ["invalid-layout-view", "invalid-layout-camera", "unsupported-layout-field", "invalid-layout-port", "invalid-layout-group", "invalid-layout-summary", "invalid-layout-fold"];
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
  });
  it("refuses malformed camera, presentation, port, group, summary and fold shapes with closed codes, never throwing", () => {
    const cases: readonly (readonly [string, readonly ViewRow[]])[] = [["admitted", [header({ presentation: P })]], ["invalid-layout-view", [header({})]], ["invalid-layout-view", [header({ presentation: null })]], ["invalid-layout-view", [header({ presentation: { ...P, shadow: true } })]], ["invalid-layout-view", [header({ presentation: { ...P, grid: { size: Number.POSITIVE_INFINITY, snap: true } } })]],
      ["invalid-layout-camera", [header({ presentation: { camera: { x: 0, y: 0 } } })]], ["invalid-layout-camera", [header({ presentation: { camera: { x: Number.NaN, y: 0, zoom: 1 } } })]], ["invalid-layout-camera", [header({ presentation: { camera: { x: 0, y: 0, zoom: 1, w: 1 } } })]], ["unsupported-layout-field", [header({ presentation: { ...P, canvas: { width: 1, height: 1 } } })]],
      ["invalid-layout-port", inView("pocc", { port: "port:a", ownerOccurrence: "o", side: "up", order: 0, anchor: 0 })], ["invalid-layout-port", inView("pocc", { port: "port:a", ownerOccurrence: "o", side: "east", order: Number.POSITIVE_INFINITY, anchor: 0 })], ["invalid-layout-port", inView("pocc", { port: "port:a", ownerOccurrence: "o", side: "east", order: 0, anchor: 1.5 })], ["invalid-layout-port", inView("pocc", { ownerOccurrence: "o", side: "east", order: 0, anchor: 0 })],
      ["invalid-layout-group", inView("group", {})], ["invalid-layout-group", inView("group", { label: "Z", collapsed: true })], ["invalid-layout-summary", inView("summary", { label: "L", strokeStyle: "dotted" })], ["invalid-layout-summary", inView("summary", { label: "L", targetOccurrence: "o" })],
      ["invalid-layout-fold", [row("constraint", "layout.folds:v", "nope" as unknown as Record<string, unknown>, 2), header({ presentation: P }, 4)]], ["invalid-layout-fold", [row("constraint", "layout.hints:v", {}, 2), row("constraint", "layout.hints:v", {}, 3), header({ presentation: P }, 4)]]];
    expect(cases.map(([, rows]) => code(rows))).toEqual(cases.map(([expected]) => expected));
    expect(cases.map(([, rows]) => code(rows)).every((c) => c === "admitted" || CODES.includes(c))).toBe(true);
    const lifted = lift([header({ presentation: P })]), view = lifted.ok ? lifted.view : (null as unknown as LayoutView);
    expect([liftViewLayout(null as unknown as ViewScope, []), layoutViewRows(null as unknown as LayoutView), layoutViewRows({ ...view, viewId: "" }), layoutViewRows({ ...view, viewId: "x".repeat(200) }), layoutViewRows({ ...view, ports: { p: { side: "east", order: 0, anchor: 0 } } })]).toEqual([{ ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "", row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "x".repeat(200), row: 0 }, { ok: false, code: "invalid-layout-view", subjectRef: "v", row: 0 }]);
  });
});
