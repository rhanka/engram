import { describe, expect, it } from "vitest";
import { liftViewLayout, type LayoutView } from "../src/sheet-ontology/layout-view.js";
import { assembleLayoutKeys, type LayoutKeyEntry } from "../src/sheet-ontology/layout-key.js";
import { assembleLayoutNesting, nestingCarrier, type LayoutNestingAssembly } from "../src/sheet-ontology/layout-nesting.js";
import { assembleViewBuckets, type ViewRow, type ViewScope } from "../src/sheet-ontology/view-buckets.js";
// B5 (NOTE §6 row B5, amendment §2): `occ.parentOccurrence?,positionSpace?` is a same-view entity forest; `parent` space
// resolves by adding the parent's resolved top-left (grandchild included), canvas is the canonical omission, cycles and
// foreign parents refuse closed, and visual parents create no folds (a B4 view's folds pass through untouched).
const CODES = ["invalid-nesting-value", "foreign-parent", "cyclic-parent"];
type Spec = readonly [id: string, x: number, y: number, extra?: Record<string, unknown>];
const row = (key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type: "view", key, row: at, value });
const rowsOf = (specs: readonly Spec[], headerValue: Record<string, unknown> = {}): ViewRow[] => [row("view:v", headerValue, 2), ...specs.map(([id, x, y, extra], i) => row(`occ:1:v:${id}`, { entity: `entity:${id}`, geometry: { x, y, width: 10, height: 10 }, ...extra }, 3 + i))];
const keysOf = (rows: readonly ViewRow[]): readonly LayoutKeyEntry[] => { const s = assembleViewBuckets(rows), k = s.ok ? assembleLayoutKeys(s.views[0] as ViewScope) : null; return k?.ok ? k.entities : []; };
const run = (rows: readonly ViewRow[], view?: LayoutView): LayoutNestingAssembly => assembleLayoutNesting(keysOf(rows), view);
const code = (rows: readonly ViewRow[]): string => { const a = run(rows); return a.ok ? "admitted" : a.code; };
const TREE: readonly Spec[] = [["p", 10, 20], ["c", 5, 6, { parentOccurrence: "p", positionSpace: "parent" }], ["g", 1, 2, { parentOccurrence: "c", positionSpace: "parent" }], ["d", 50, 60, { parentOccurrence: "p" }], ["e", 70, 80, { parentOccurrence: "p", positionSpace: "canvas" }]];
describe("B5 layout nesting (`layout-nesting`)", () => {
  it("resolves a parent-relative grandchild through the chain and inverts the occ carriers, canvas omitted", () => {
    const a = run(rowsOf(TREE)); if (!a.ok) throw new Error(a.code);
    const flat = a.entities.map((e) => [e.id, e.value.depth, e.value.resolvedBox, e.value.parentOccurrence ?? "", e.value.positionSpace ?? ""]);
    expect(flat).toEqual([["c", 1, { x: 15, y: 26, width: 10, height: 10 }, "p", "parent"], ["d", 1, { x: 50, y: 60, width: 10, height: 10 }, "p", ""], ["e", 1, { x: 70, y: 80, width: 10, height: 10 }, "p", ""], ["g", 2, { x: 16, y: 28, width: 10, height: 10 }, "c", "parent"], ["p", 0, { x: 10, y: 20, width: 10, height: 10 }, "", ""]]);
    expect([nestingCarrier(a.byId.get("g")!.value), nestingCarrier(a.byId.get("d")!.value), nestingCarrier(a.byId.get("p")!.value), a.byId.get("g")?.value.resolvedBox, a.byKey.get(a.byId.get("p")!.key)?.id]).toEqual([{ geometry: { x: 1, y: 2, width: 10, height: 10 }, parentOccurrence: "c", positionSpace: "parent" }, { geometry: { x: 50, y: 60, width: 10, height: 10 }, parentOccurrence: "p" }, { geometry: { x: 10, y: 20, width: 10, height: 10 } }, { x: 16, y: 28, width: 10, height: 10 }, "p"]);
  });
  it("creates no folds: a B4 view's folds pass through untouched and no parent is invented as one", () => {
    const brows: ViewRow[] = [{ type: "constraint", key: "layout.folds:v", row: 2, value: { g1: true } }, ...rowsOf(TREE, { presentation: { camera: { x: 0, y: 0, zoom: 1 } } })], s = assembleViewBuckets(brows), lifted = s.ok ? liftViewLayout(s.views[0] as ViewScope, brows) : null;
    if (!lifted?.ok) throw new Error("view refused"); const a = run(brows, lifted.view); if (!a.ok) throw new Error(a.code);
    expect([a.folds === lifted.view.folds, a.folds, Object.hasOwn(run(rowsOf(TREE)), "folds")]).toEqual([true, { g1: true }, false]);
    const bare = liftViewLayout(s.views[0] as ViewScope, rowsOf(TREE, { presentation: { camera: { x: 0, y: 0, zoom: 1 } } })); if (!bare.ok) throw new Error(bare.code);
    expect([Object.hasOwn(run(rowsOf(TREE), bare.view), "folds"), run(brows, { ...lifted.view, folds: "x" as unknown as LayoutView["folds"] })]).toEqual([false, { ok: false, code: "invalid-nesting-value", subjectRef: "", row: 0 }]);
  });
  it("refuses cycles, foreign parents and malformed parent/space shapes with closed codes, never throwing", () => {
    const self: readonly Spec[] = [["a", 0, 0, { parentOccurrence: "a", positionSpace: "parent" }]], cases: readonly (readonly [string, readonly ViewRow[]])[] = [
      ["cyclic-parent", rowsOf(self)], ["cyclic-parent", rowsOf([["a", 0, 0, { parentOccurrence: "b" }], ["b", 0, 0, { parentOccurrence: "a" }]])],
      ["cyclic-parent", rowsOf([["a", 0, 0, { parentOccurrence: "b" }], ["b", 0, 0, { parentOccurrence: "c" }], ["c", 0, 0, { parentOccurrence: "a" }]])],
      ["foreign-parent", rowsOf([["a", 0, 0, { parentOccurrence: "ghost", positionSpace: "parent" }]])], ["foreign-parent", rowsOf([["a", 0, 0], ["b", 1, 1, { parentOccurrence: "r1" }]])],
      ["invalid-nesting-value", rowsOf([["a", 0, 0, { positionSpace: "parent" }]])], ["invalid-nesting-value", rowsOf([["a", 0, 0, { parentOccurrence: "" }]])],
      ["invalid-nesting-value", rowsOf([["a", 0, 0, { parentOccurrence: 42 }]])], ["invalid-nesting-value", rowsOf([["p", 0, 0], ["a", 1, 1, { parentOccurrence: "p", positionSpace: "floating" }]])],
      ["invalid-nesting-value", rowsOf([["p", 0, 0], ["a", 1, 1, { parentOccurrence: "p", positionSpace: 7 }]])], ["admitted", rowsOf([["a", 0, 0]])]];
    expect(cases.map(([, r]) => code(r))).toEqual(cases.map(([expected]) => expected));
    expect(cases.map(([, r]) => code(r)).every((c) => c === "admitted" || CODES.includes(c))).toBe(true);
    expect([run(rowsOf(self)), assembleLayoutNesting(null as unknown as readonly LayoutKeyEntry[])]).toEqual([{ ok: false, code: "cyclic-parent", subjectRef: "a", row: 3 }, { ok: false, code: "invalid-nesting-value", subjectRef: "", row: 0 }]);
  });
});
