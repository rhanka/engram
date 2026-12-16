import { describe, expect, it } from "vitest";
import { liftViewColumnDecls, normalizeViewColumnHeader, type ViewColumnDecl } from "../src/sheet-ontology/view-column-decls.js";
// C1 (NOTE §6 row C1, amendment §4): /2 `sheetColumns` view declarations — normalized `^view\.[a-z][a-z0-9_.]*$` headers unique across core/metamodel/declared, derived only, every RFC 6901 pointer eagerly valid (first token `presentation`, declared scalar or whole string-array leaf, no array indexes), declaration order preserved.
const CODES = ["invalid-view-column-decl", "duplicate-view-column", "invalid-view-column-pointer", "promoted-view-column"];
const col = (header: unknown, yamlPath: unknown, mode: unknown = "derived", appliesTo: unknown = ["view"]): Record<string, unknown> => ({ header, appliesTo, yamlPath, mode });
const code = (raw: unknown, taken?: readonly string[]): string => { const r = liftViewColumnDecls(raw, taken); return r.ok ? "admitted" : r.code; };
const cols = (raw: unknown, taken?: readonly string[]): readonly ViewColumnDecl[] => { const r = liftViewColumnDecls(raw, taken); if (!r.ok) throw new Error(r.code); return r.columns; };
const PX = "/presentation/camera/x";
describe("C1 view column declarations (`view-column-decls`)", () => {
  it("admits absent and ordered declarations with normalized headers, preserving declaration order", () => {
    expect([liftViewColumnDecls(undefined), liftViewColumnDecls([])]).toEqual([{ ok: true, columns: [] }, { ok: true, columns: [] }]);
    const got = cols([col(" View.Zeta ", "/presentation/theme"), col("view.alpha", PX), col("view.via", "/presentation/via"), col("view.w", "/presentation/canvas/width")]);
    expect(got.map((c) => c.header)).toEqual(["view.zeta", "view.alpha", "view.via", "view.w"]);
    expect([got[0], Object.isFrozen(got), normalizeViewColumnHeader(" View.Status ")]).toEqual([{ header: "view.zeta", appliesTo: ["view"], yamlPath: "/presentation/theme", mode: "derived" }, true, "view.status"]);
  });
  it("refuses normalized duplicates, bad unclaimed pointers, promotion and malformed declarations with closed codes", () => {
    const cases: readonly (readonly [string, unknown, readonly string[]])[] = [
      ["admitted", [col("view.x", PX)], []], ["duplicate-view-column", [col("view.x", PX), col(" View.X ", "/presentation/camera/y")], []], ["duplicate-view-column", [col("view.x", PX)], ["type", "View.X"]],
      ["invalid-view-column-pointer", [col("view.a", "/attributes/name")], []], ["invalid-view-column-pointer", [col("view.a", "presentation/camera/x")], []], ["invalid-view-column-pointer", [col("view.a", "/presentation/cam~2era/x")], []],
      ["invalid-view-column-pointer", [col("view.a", "/presentation/camera/x~")], []], ["invalid-view-column-pointer", [col("view.a", "/presentation/via/0")], []], ["invalid-view-column-pointer", [col("view.a", "/presentation/camera")], []],
      ["invalid-view-column-pointer", [col("view.a", "/presentation/gallery")], []], ["invalid-view-column-pointer", [col("view.a", "/presentation/camera/x/y")], []], ["invalid-view-column-pointer", [col("view.a", "")], []], ["invalid-view-column-pointer", [col("view.a", "/presentation/camera~1x")], []], ["invalid-view-column-pointer", [col("view.a", "/presentation/canvas~1width")], []],
      ["promoted-view-column", [col("view.x", PX, "promoted")], []], ["invalid-view-column-decl", [col("status", "/presentation/theme")], []], ["invalid-view-column-decl", [col("view.1x", "/presentation/theme")], []],
      ["invalid-view-column-decl", [col("view_x", "/presentation/theme")], []], ["invalid-view-column-decl", [col("view.x", PX, "derived", ["entity"])], []], ["invalid-view-column-decl", [col("view.x", PX, "derived", ["view", "entity"])], []],
      ["invalid-view-column-decl", [{ ...col("view.x", PX), part: "1" }], []], ["invalid-view-column-decl", [{ header: "view.x", appliesTo: ["view"], yamlPath: PX }], []], ["invalid-view-column-decl", [col(42, PX)], []],
      ["invalid-view-column-decl", "nope", []], ["invalid-view-column-decl", [null], []], ["invalid-view-column-pointer", [col("view.x", 42)], []]];
    expect(cases.map(([expected, raw, taken]) => code(raw, taken))).toEqual(cases.map(([expected]) => expected));
    expect(cases.map(([, raw, taken]) => code(raw, taken)).every((c) => c === "admitted" || CODES.includes(c))).toBe(true);
  });
  it("reports exact failure shapes and never throws on garbage", () => {
    expect([liftViewColumnDecls([col("view.x", "/presentation/via/0")]), liftViewColumnDecls([col("view.x", PX), col("VIEW.X", PX)])]).toEqual([
      { ok: false, code: "invalid-view-column-pointer", subjectRef: "/presentation/via/0" }, { ok: false, code: "duplicate-view-column", subjectRef: "view.x" }]);
    expect([null, 42, "x", [undefined], [[]], [col("view.x", 42)]].map((raw) => code(raw)).every((c) => CODES.includes(c))).toBe(true);
  });
  it("refuses /presentation/camera~1x: a ~1-flattened token is not the nested camera.x leaf", () => {
    expect(liftViewColumnDecls([col("view.a", "/presentation/camera~1x")])).toEqual({ ok: false, code: "invalid-view-column-pointer", subjectRef: "/presentation/camera~1x" });
  });
  it("refuses /presentation/canvas~1width: a ~1-flattened token is not the nested canvas.width leaf", () => {
    expect(liftViewColumnDecls([col("view.a", "/presentation/canvas~1width")])).toEqual({ ok: false, code: "invalid-view-column-pointer", subjectRef: "/presentation/canvas~1width" });
  });
});
