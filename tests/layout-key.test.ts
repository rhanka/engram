import { describe, expect, it } from "vitest";
import { occurrenceKey } from "../src/diagram-pivot/keys.js";
import { assembleLayoutKeys, layoutKeyFor, type LayoutKeyAssembly } from "../src/sheet-ontology/layout-key.js";
import { assembleViewBuckets, type ViewRow, type ViewScope } from "../src/sheet-ontology/view-buckets.js";
// B1 (NOTE §6 row B1, amendment §2): entity/relation layout keys are recomputed pivot-r5 tuples `occurrenceKey(viewId, recordRef, 0)`
// from the semantic ref the owning occurrence carries, so collisions, ambiguity and orphan bindings refuse closed; ports stay B4's layer.
const CODES = ["invalid-layout-key", "duplicate-layout-key", "ambiguous-layout-key", "orphan-layout-binding"];
const row = (key: string, value: Record<string, unknown> = {}, at = 2): ViewRow => ({ type: "view", key, row: at, value });
const scopeOf = (rows: readonly ViewRow[]): ViewScope | undefined => { const a = assembleViewBuckets(rows); return a.ok ? a.views[0] : undefined; };
const run = (rows: readonly ViewRow[]): LayoutKeyAssembly => assembleLayoutKeys(scopeOf(rows) as ViewScope);
const code = (rows: readonly ViewRow[]): string => { const a = run(rows); return a.ok ? "admitted" : a.code; }, keyOf = (viewId: string, recordRef: string): string => { const k = occurrenceKey({ viewId, recordRef, n: 0 }); return k.status === "ok" ? k.key : "refused"; };
const GOOD: readonly ViewRow[] = [row("view:view-a", {}, 2), row("occ:6:view-a:o1", { entity: "entity:api" }, 3), row("occ:6:view-a:o2", { entity: "entity:db" }, 4), row("rocc:6:view-a:r1", { relation: "relation:uses", endpoints: [{ role: "source", occurrence: "o1" }, { role: "target", occurrence: "o2" }] }, 5), row("pocc:6:view-a:p1", { port: "port:x", ownerOccurrence: "ghost" }, 6)];
describe("B1 recomputed layout keys (`layout-key`)", () => {
  it("recomputes each occ/rocc key from its tuple and indexes it by key, whatever the row order", () => {
    const a = run(GOOD), flat = a.ok ? [...a.entities, ...a.relations].map((e) => `${e.kind}:${e.id}:${e.recordRef}:${e.key}`) : [];
    expect(flat).toEqual([`entity:o1:entity:api:${keyOf("view-a", "entity:api")}`, `entity:o2:entity:db:${keyOf("view-a", "entity:db")}`, `relation:r1:relation:uses:${keyOf("view-a", "relation:uses")}`]);
    expect([a.ok ? a.byKey.get(keyOf("view-a", "entity:api"))?.id : "refused", layoutKeyFor("view-a", "entity:db")]).toEqual(["o1", { ok: true, key: keyOf("view-a", "entity:db") }]);
    expect(run([...GOOD].reverse())).toEqual(a);
  });
  it("refuses duplicate tuples and a key claimed by both kinds, and a reused local id as the scope A3 refuses", () => {
    const dup: readonly ViewRow[] = [row("view:v"), row("occ:1:v:o1", { entity: "entity:a" }, 3), row("occ:1:v:o2", { entity: "entity:a" }, 4)];
    const cases: readonly (readonly [string, readonly ViewRow[]])[] = [["duplicate-layout-key", dup],
      ["ambiguous-layout-key", [row("view:v"), row("occ:1:v:o1", { entity: "entity:a" }, 3), row("rocc:1:v:r1", { relation: "entity:a" }, 4)]]];
    expect(cases.map(([, rows]) => code(rows))).toEqual(cases.map(([expected]) => expected));
    expect(run(dup)).toEqual({ ok: false, code: "duplicate-layout-key", subjectRef: keyOf("v", "entity:a"), row: 4 });
    // A local id reused inside one view wears the same full key, so the reviewed A3 refuses it as `duplicate-view-row` before B1 sees a scope.
    const reused: readonly ViewRow[] = [row("view:v"), row("occ:1:v:o1", { entity: "entity:a" }, 3), row("occ:1:v:o1", { entity: "entity:b" }, 4)];
    expect(assembleViewBuckets(reused)).toEqual({ ok: false, code: "duplicate-view-row", subjectRef: "occ:1:v:o1", row: 4 });
    expect([scopeOf(reused), code(reused)]).toEqual([undefined, "invalid-layout-key"]);
  });
  it("refuses missing semantic refs and endpoint occurrences with no occ in the view, never throwing", () => {
    const v = row("view:v"), occ = row("occ:1:v:o1", { entity: "entity:a" }, 3);
    const cases: readonly (readonly [string, readonly ViewRow[]])[] = [["orphan-layout-binding", [v, row("occ:1:v:o1", {}, 3)]], ["orphan-layout-binding", [v, row("occ:1:v:o1", { entity: "" }, 3)]],
      ["orphan-layout-binding", [v, row("occ:1:v:o1", { entity: 42 }, 3)]], ["orphan-layout-binding", [v, occ, row("rocc:1:v:r1", { endpoints: [] }, 4)]],
      ["orphan-layout-binding", [v, occ, row("rocc:1:v:r1", { relation: "relation:r", endpoints: [{ role: "source", occurrence: "ghost" }] }, 4)]], ["orphan-layout-binding", [v, occ, row("rocc:1:v:r1", { relation: "relation:r", endpoints: [{ role: "source", occurrence: "r1" }] }, 4)]],
      ["admitted", [v, occ, row("rocc:1:v:r1", { relation: "relation:r" }, 4)]], ["admitted", [v]]];
    expect(cases.map(([, rows]) => code(rows))).toEqual(cases.map(([expected]) => expected));
    expect(cases.map(([, rows]) => code(rows)).every((c) => c === "admitted" || CODES.includes(c))).toBe(true);
    expect([layoutKeyFor("", "entity:a"), layoutKeyFor("v", " "), assembleLayoutKeys(null as unknown as ViewScope)]).toEqual([{ ok: false, code: "invalid-layout-key" }, { ok: false, code: "orphan-layout-binding" }, { ok: false, code: "invalid-layout-key", subjectRef: "", row: 0 }]);
  });
});
