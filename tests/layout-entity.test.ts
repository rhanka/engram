import { describe, expect, it } from "vitest";
import { assembleLayoutKeys, type LayoutKeyEntry } from "../src/sheet-ontology/layout-key.js";
import { assembleLayoutEntities, entityCarrier, LEGEND_TEXT_BOUNDS, type LayoutEntity, type LayoutEntityAssembly } from "../src/sheet-ontology/layout-entity.js";
import { assembleViewBuckets, type ViewRow, type ViewScope } from "../src/sheet-ontology/view-buckets.js";
// B2 (NOTE §6 row B2, amendment §2): `occ.geometry` lifts to `box` in finite view units (fractions kept, -0 normalized,
// positive dimensions), `occ.legendText` to canvas-space Points on POPULATED slots only, and `presentation` keeps the
// pinned `{form,text,icon?,categoryRef?}` with byte-exact text (LF, blank lines, final LF, literal backslash-n).
const CODES = ["invalid-entity-box", "invalid-entity-value", "invalid-entity-text", "unknown-legend-slot", "unpopulated-legend-slot"], GEO = { x: -0, y: 12.5, width: 460, height: 200 }, BOX = { x: 0, y: 12.5, width: 460, height: 200 };
const row = (key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type: "view", key, row: at, value });
const occ = (value: Record<string, unknown>): readonly ViewRow[] => [row("view:view-a"), row("occ:6:view-a:o1", { entity: "entity:a", ...value }, 3)];
const run = (rows: readonly ViewRow[]): LayoutEntityAssembly => { const s = assembleViewBuckets(rows), k = assembleLayoutKeys((s.ok ? s.views[0] : null) as ViewScope); return assembleLayoutEntities(k.ok ? k.entities : []); };
const code = (rows: readonly ViewRow[]): string => { const a = run(rows); return a.ok ? "admitted" : a.code; };
const valueOf = (rows: readonly ViewRow[]): LayoutEntity => (run(rows) as { entities: readonly { value: LayoutEntity }[] }).entities[0]!.value;
const tabulated = (rows: readonly (readonly [string, readonly ViewRow[]])[]): readonly string[] => rows.map(([, r]) => code(r));
describe("B2 entity layout values (`layout-entity`)", () => {
  it("lifts geometry to a box and inverts it, keeping fractions and normalizing negative zero", () => {
    const a = run(occ({ geometry: GEO, z: 3 })), value = valueOf(occ({ geometry: GEO, z: 3 }));
    expect([value, Object.is(value.box.x, -0), a.ok ? [...a.byKey.keys()] : [], entityCarrier(value)]).toEqual([{ box: BOX, z: 3 }, false, a.ok ? a.entities.map((e) => e.key) : [], { geometry: BOX, z: 3 }]);
  });
  it("carries a Point only for a populated slot and inverts it to the same occ fields", () => {
    const presentation = { form: "legend-key", text: { title: "Key", body: "a\n\nb\n" }, icon: "actor" }, legendText = { title: { x: 4, y: 6 }, body: { x: 4.5, y: -0 } };
    const value = valueOf(occ({ geometry: GEO, presentation, legendText })), back = entityCarrier(value), shown = { title: { x: 4, y: 6 }, body: { x: 4.5, y: 0 } };
    expect([value, back, back.legendText === value.legendText, back.presentation === value.presentation]).toEqual([{ box: BOX, presentation, legendText: shown }, { geometry: BOX, presentation, legendText: shown }, false, false]);
  });
  it("refuses a Point on an unpopulated or unknown slot and a malformed Point", () => {
    const at = (legendText: Record<string, unknown>, text: Record<string, string> = { title: "Key" }) => occ({ geometry: GEO, presentation: { form: "legend-key", text }, legendText });
    const rows: readonly (readonly [string, readonly ViewRow[]])[] = [["unpopulated-legend-slot", at({ body: { x: 1, y: 2 } })], ["unpopulated-legend-slot", at({ title: { x: 1, y: 2 } }, { title: "   " })],
      ["unknown-legend-slot", at({ caption: { x: 1, y: 2 } })], ["invalid-entity-value", at({ title: { x: 1 } })], ["invalid-entity-value", at({ title: { x: "1", y: 2 } })], ["admitted", at({})]];
    expect(tabulated(rows)).toEqual(rows.map(([expected]) => expected));
  });
  it("keeps text byte-exact and refuses a slot over its pinned code-point bound", () => {
    const text = { title: "T", kicker: "k", body: "l1\n\nl2\n", detail: "a\\nb", subtitle: "s", footer: "f" }, value = valueOf(occ({ geometry: GEO, presentation: { form: "card", text } }));
    const body = (n: number) => occ({ geometry: GEO, presentation: { form: "card", text: { body: "🙂".repeat(n) } } }), legend = occ({ geometry: GEO, presentation: { form: "legend-key", text: { title: "x".repeat(121) } } });
    expect([entityCarrier(value).presentation, text.body, text.detail, [...text.body].length, code(body(LEGEND_TEXT_BOUNDS.body)), code(body(LEGEND_TEXT_BOUNDS.body + 1)), code(legend)])
      .toEqual([{ form: "card", text }, "l1\n\nl2\n", "a\\nb", 7, "admitted", "invalid-entity-text", "invalid-entity-text"]);
  });
  it("refuses a bad box, a bad z and a bad form, and refuses a shape with no entries without throwing", () => {
    const rows: readonly (readonly [string, readonly ViewRow[]])[] = [["invalid-entity-box", occ({})], ["invalid-entity-box", occ({ geometry: { ...GEO, width: 0 } })],
      ["invalid-entity-box", occ({ geometry: { ...GEO, height: "200" } })], ["invalid-entity-value", occ({ geometry: GEO, z: Number.NaN })],
      ["invalid-entity-value", occ({ geometry: GEO, presentation: { form: "banner", text: {} } })], ["admitted", occ({ geometry: GEO })]];
    expect([...tabulated(rows), rows.every(([, r]) => CODES.includes(code(r)) || code(r) === "admitted"), assembleLayoutEntities(null as unknown as readonly LayoutKeyEntry[])])
      .toEqual([...rows.map(([expected]) => expected), true, { ok: false, code: "invalid-entity-box", subjectRef: "", row: 0 }]);
  });
});
