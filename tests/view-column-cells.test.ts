import { describe, expect, it } from "vitest";
import { resolveNativeExactPin } from "../src/sheet-ontology/native-exact-pins.js";
import { NODE_SHEET_CRYPTO_PORT as SYNC } from "../src/sheet-ontology/node-crypto.js";
import { liftViewColumnDecls, type ViewColumnDecl } from "../src/sheet-ontology/view-column-decls.js";
import { reconcileViewColumnCells, viewColumnCells, type ViewColumnCellRow } from "../src/sheet-ontology/view-column-cells.js";
// C2 (NOTE §6 row C2, amendment §4): declared view column CELLS — x/y at /presentation/camera, w/h at /presentation/canvas,
// `view.via` at the whole string array. Absent projects blank, present renders RFC 8785 JSON (quoted strings and `[]`
// included), a nonblank claim must match and stay blank outside header part 1, and the exact native pin still resolves
// with no metamodel tab. Closed codes, never a throw.
const CODES = ["invalid-view-column-leaf", "view-column-cell-mismatch"];
type Value = Readonly<Record<string, unknown>>;
const declsOf = (pairs: readonly (readonly [string, string])[]): readonly ViewColumnDecl[] => {
  const lifted = liftViewColumnDecls(pairs.map(([header, yamlPath]) => ({ header, appliesTo: ["view"], yamlPath, mode: "derived" })));
  if (!lifted.ok) throw new Error(lifted.code);
  return lifted.columns;
};
const VIEW = declsOf([["view.x", "/presentation/camera/x"], ["view.y", "/presentation/camera/y"], ["view.w", "/presentation/canvas/width"], ["view.h", "/presentation/canvas/height"], ["view.via", "/presentation/via"], ["view.theme", "/presentation/theme"]]);
const GRID = declsOf([["view.snap", "/presentation/grid/snap"]]);
const P = { camera: { x: -0, y: 2.5, zoom: 1 }, canvas: { width: 640, height: 360 }, via: ["b,a", "a"], theme: "dark" };
const pairs = (value: Value, decls: readonly ViewColumnDecl[] = VIEW) => { const lifted = viewColumnCells(value, decls); return lifted.ok ? lifted.cells.map((cell) => [cell.header, cell.value] as const) : lifted.code; };
const code = (value: unknown, decls: readonly ViewColumnDecl[] = VIEW): string => { const lifted = viewColumnCells(value as Value, decls); return lifted.ok ? "admitted" : lifted.code; };
const tab = (value: Value, claims: Readonly<Record<string, string>> = {}, cont: readonly Readonly<Record<string, string>>[] = []) => {
  const head = ["type", "key", "value", "part", ...VIEW.map((decl) => decl.header)], line = (claim: Readonly<Record<string, string>>): readonly string[] => ["view", "view:v", "", "", ...VIEW.map((decl) => claim[decl.header] ?? "")];
  return { head, row: { value, cells: line(claims), row: 3, continuations: cont.map((claim, i) => ({ row: 4 + i, cells: line(claim) })) } as ViewColumnCellRow };
};
const read = (value: Value, claims?: Readonly<Record<string, string>>, cont?: readonly Readonly<Record<string, string>>[]): readonly string[] => { const { head, row } = tab(value, claims, cont); return reconcileViewColumnCells(row, VIEW, head).map((failure) => `${failure.code}@${failure.subjectRef}@${failure.row}`); };
const GOOD = { "view.x": "0", "view.y": "2.5", "view.w": "640", "view.h": "360", "view.via": '["b,a","a"]', "view.theme": '"dark"' };
const bare = { camera: P.camera }, empty = { camera: P.camera, via: [] }, mismatch = "view-column-cell-mismatch";
describe("C2 view column cells (`view-column-cells`)", () => {
  it("renders x/y/w/h, the via string array and a scalar leaf as RFC 8785 JSON, in declaration order", () => {
    expect([pairs({ presentation: P }), pairs({ presentation: { ...P, via: [] } })[4], pairs({ presentation: { ...P, via: ["c", "b,a"] } })[4], pairs({ presentation: { ...P, grid: { size: 8, snap: false } } }, GRID)]).toEqual([[["view.x", "0"], ["view.y", "2.5"], ["view.w", "640"], ["view.h", "360"], ["view.via", '["b,a","a"]'], ["view.theme", '"dark"']], ["view.via", "[]"], ["view.via", '["c","b,a"]'], [["view.snap", "false"]]]);
    const lifted = viewColumnCells({ presentation: P }, VIEW);
    expect([lifted.ok, lifted.ok && Object.isFrozen(lifted.cells), lifted.ok && lifted.cells[4]]).toEqual([true, true, { header: "view.via", yamlPath: "/presentation/via", kind: "strings", value: '["b,a","a"]' }]);
  });
  it("projects an absent leaf blank and keeps `[]`, array order and an inner comma literal apart", () => {
    expect(pairs({ presentation: bare })).toEqual([["view.x", "0"], ["view.y", "2.5"], ["view.w", ""], ["view.h", ""], ["view.via", ""], ["view.theme", ""]]);
    expect([read({ presentation: P }, GOOD), read({ presentation: bare }, { "view.via": "[]" }), read({ presentation: empty }, { "view.via": "[]" }), read({ presentation: empty }), read({ presentation: bare }, { "view.via": "b,a" })]).toEqual([[], [`${mismatch}@view.via@3`], [], [], [`${mismatch}@view.via@3`]]);
  });
  it("admits a matching part-1 claim and refuses a disagreeing value or a claim outside header part 1", () => {
    expect([read({ presentation: P }, GOOD, [{ "view.x": "" }]), read({ presentation: P }, { "view.w": "641" }, [{ "view.h": "360" }]), read({ presentation: P }, {}, [{ "view.x": "" }, { "view.h": "360" }]), read({ presentation: P }, { "view.via": '["a","b,a"]' }), read({ presentation: P }, { "view.h": "360" }, [{ "view.h": "" }])]).toEqual([[], [`${mismatch}@view.w@3`, `${mismatch}@view.h@4`], [`${mismatch}@view.h@5`], [`${mismatch}@view.via@3`], []]);
  });
  it("refuses a leaf of the wrong kind with a closed code and never throws", () => {
    const cases: readonly (readonly [string, unknown])[] = [["admitted", { presentation: P }], ["invalid-view-column-leaf", { presentation: { ...P, via: "a,b" } }], ["invalid-view-column-leaf", { presentation: { ...P, via: ["a", 1] } }],
      ["invalid-view-column-leaf", { presentation: { ...P, via: null } }], ["invalid-view-column-leaf", { presentation: { ...P, camera: { x: "1", y: 0, zoom: 1 } } }], ["invalid-view-column-leaf", { presentation: { ...P, canvas: { width: Number.POSITIVE_INFINITY, height: 1 } } }],
      ["invalid-view-column-leaf", null], ["invalid-view-column-leaf", 42], ["invalid-view-column-leaf", { presentation: [] }]];
    expect(cases.map(([, value]) => code(value))).toEqual(cases.map(([expected]) => expected));
    expect(cases.map(([, value]) => code(value)).every((candidate) => candidate === "admitted" || CODES.includes(candidate))).toBe(true);
    expect([code({ presentation: { ...P, grid: { size: 8, snap: "true" } } }, GRID), code({ presentation: P }, GRID), code({ presentation: P }, "nope" as unknown as readonly ViewColumnDecl[]), code({ presentation: P }, [null] as unknown as readonly ViewColumnDecl[])]).toEqual(["invalid-view-column-leaf", "admitted", "invalid-view-column-leaf", "invalid-view-column-leaf"]);
  });
  it("refuses wrong-prefix, ~1-in-token and inherited-name pointers with a closed code, never a throw", () => { const bad = (header: string, yamlPath: string, value: unknown): string => code(value, [{ header, yamlPath, appliesTo: ["view"], mode: "derived" }] as unknown as readonly ViewColumnDecl[]); expect([bad("view.via", "/other/via", { other: { via: ["a"] } }), bad("view.x", "/presentation/camera~1x", { presentation: { "camera/x": 5 } }), bad("view.theme", "/presentation/constructor", { presentation: { constructor: "dark" } })]).toEqual(["invalid-view-column-leaf", "invalid-view-column-leaf", "invalid-view-column-leaf"]); });
  it("reports exact failure shapes and resolves the view's exact native pin beside the cells with no metamodel tab", () => {
    const { head, row } = tab({ metamodel: "generic", ref: "2.0.0", presentation: P });
    expect([reconcileViewColumnCells(null as unknown as ViewColumnCellRow, VIEW, head), reconcileViewColumnCells({ ...row, value: { presentation: { ...P, via: ["a", 1] } } }, VIEW, head), reconcileViewColumnCells(row, VIEW, head)]).toEqual([[{ ok: false, code: "invalid-view-column-leaf", subjectRef: "", row: 0 }], [{ ok: false, code: "invalid-view-column-leaf", subjectRef: "view.via", row: 3 }], []]);
    expect([pairs(row.value).length, resolveNativeExactPin({ metamodel: row.value["metamodel"] as string, ref: row.value["ref"] as string }, SYNC), resolveNativeExactPin({ metamodel: row.value["metamodel"] as string, ref: "2.0.1" }, SYNC), head.some((header) => header.includes("metamodel"))]).toEqual([6, { ok: true, kind: "registry", pin: expect.objectContaining({ metamodel: "generic", ref: "2.0.0", coordinate: "0.2.0" }) }, { ok: false, code: "patch-mismatch" }, false]);
  });
});
