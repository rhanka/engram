import { describe, expect, it } from "vitest";
import { pathKey } from "../../src/diagram-pivot/project-leaves.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
type Rec = Record<string, any>;
type Pivot = Extract<ReturnType<typeof toPivot>, { status: "ok" }>["pivot"];
const COMMIT = `sha1:${"a".repeat(40)}`;
const txt = (v: string): Rec => ({ kind: "text", value: v });
const aEnt = (id: string, type: string): Rec => ({ id, profile: "archimate@2", type, attributes: { name: txt(id) } });
const aRel = (id: string, type: string, src: string, tgt: string, attrs: Rec = {}): Rec => ({ id, profile: "archimate@2", type, endpoints: [{ role: "source", target: src }, { role: "target", target: tgt }], attributes: { name: txt(id), ...attrs } });
const occ = (id: string, entity: string, extra: Rec = {}): Rec => ({ id, entity, geometry: { x: 0, y: 0, width: 10, height: 10 }, ...extra });
const grp = (holder: string): Rec => ({ "grp-c": { id: "grp-c", label: "g", collapsed: false, occurrence: holder } });
function env(entities: Rec[], relations: Rec[], occurrences: Rec[], groups: Rec = {}): Rec {
  const byId = (rows: Rec[]): Rec => Object.fromEntries(rows.map((r) => [r.id, r]));
  return {
    schema: "engram.projected-view-envelope/v1",
    pin: { sourcePin: { kind: "corpus-snapshot", commitOid: COMMIT, sourceGraphDigestSha256: "1".repeat(64) }, templateDigestSha256: "3".repeat(64), presentationDigestSha256: "4".repeat(64), viewId: "view-main", viewVersion: "0.2.0", viewSemanticDigestSha256: "5".repeat(64), viewPresentationDigestSha256: "6".repeat(64), parameterBindingsDigestSha256: "7".repeat(64) },
    metadata: { label: "Dir view", kind: "structural", status: "active" },
    semanticSubgraph: { documentId: "doc-main", schemaVersion: { major: 0, minor: 2 }, revision: 1, profileRefs: [], typeDefinitions: {}, entities: byId(entities), relations: byId(relations), ports: {}, resources: {}, extensions: [] },
    viewDocument: { viewId: "view-main", semanticDocumentId: "doc-main", revision: 1, entityOccurrences: byId(occurrences), relationOccurrences: {}, portOccurrences: {}, groups, filters: [], presentation: { camera: { x: 0, y: 0, zoom: 1 } } },
    projectionDigestSha256: "2".repeat(64),
  };
}
const ok = (e: unknown): Pivot => { const r = toPivot(e); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.pivot; };
const codes = (e: unknown): string[] => { const r = toPivot(e); return r.status === "refused" ? r.diagnostics.map((d) => d.code) : []; };
const nodeOf = (p: Pivot, id: string): Rec => p.views[0]!.nodes.find((n) => n.occurrence === id) as unknown as Rec;
const CASES = [
  { name: "realization", type: "realization", srcType: "application-component", tgtType: "application-service", container: "src" },
  { name: "access", type: "access", srcType: "application-component", tgtType: "data-object", container: "src" },
  { name: "specialization", type: "specialization", srcType: "business-actor", tgtType: "business-actor", container: "tgt" },
] as const;
function dirEnv(c: (typeof CASES)[number], mode: "explicit" | "unique" | "implicit-reversed" | "explicit-reversed" | "read", attrs: Rec = {}): Rec {
  const contEnt = c.container === "src" ? "ent-src" : "ent-tgt"; const childEnt = contEnt === "ent-src" ? "ent-tgt" : "ent-src";
  const entOf = (e: string): string => (e === "ent-src" ? "occ-src" : "occ-tgt");
  const reversed = mode.includes("reversed"); const parentEnt = reversed ? childEnt : contEnt; const kidEnt = reversed ? contEnt : childEnt;
  const explicit = mode.startsWith("explicit") || mode === "read";
  return env([aEnt("ent-src", c.srcType), aEnt("ent-tgt", c.tgtType)], [aRel("rel-1", c.type, "ent-src", "ent-tgt", attrs)],
    [occ(entOf(parentEnt), parentEnt), occ(entOf(kidEnt), kidEnt, { group: "grp-c", ...(explicit ? { nestedBy: "rel-1" } : {}) })], grp(entOf(parentEnt)));
}
const kEnt = (id: string, kind: string, form?: string): Rec => ({ id, profile: "archi@1", type: kind, attributes: { name: txt(id), ...(form ? { form: { kind: "enum", value: form } } : {}) } });
function legacyEnv(nestingType: string): Rec {
  return env([kEnt("entity:parent", "package", "app"), kEnt("entity:child", "artifact", "doc")],
    [{ id: "relation:po-1", profile: "archi@1", type: "partOf", endpoints: [{ role: "source", target: "entity:child" }, { role: "target", target: "entity:parent" }], attributes: { name: txt("relation:po-1") } }],
    [occ("occ-p", "entity:parent"), occ("occ-c", "entity:child", { group: "grp-c", nestingType })], grp("occ-p"));
}
describe("nesting direction projection (N2.1)", () => {
  it("resolves explicit and unique forward placements for the three revised types", () => {
    for (const c of CASES) for (const mode of ["explicit", "unique"] as const) {
      const kid = c.container === "src" ? "occ-tgt" : "occ-src"; const parent = c.container === "src" ? "occ-src" : "occ-tgt";
      expect(nodeOf(ok(dirEnv(c, mode)), kid)).toMatchObject({ parent, nestedBy: "rel-1" });
    }
  });
  it("resolves the moved realization case through its source container end", () => {
    expect(nodeOf(ok(dirEnv(CASES[0], "unique")), "occ-tgt")).toMatchObject({ parent: "occ-src", nestedBy: "rel-1" });
  });
  it("refuses explicit reversed placements for the three revised types", () => {
    for (const c of CASES) expect(codes(dirEnv(c, "explicit-reversed"))).toContain("codec-nesting-invalid-relation");
  });
  it("keeps access read mode in model source to target nesting direction", () => {
    const c = CASES[1]; const e = dirEnv(c, "read", { mode: { kind: "enum", value: "read" } });
    expect(nodeOf(ok(e), "occ-tgt")).toMatchObject({ parent: "occ-src", nestedBy: "rel-1" });
  });
  it("reports an implicit reversed pair as invalid-relation, not missing, for the three revised types", () => {
    for (const c of CASES) expect(codes(dirEnv(c, "implicit-reversed"))).toContain("codec-nesting-invalid-relation");
  });
});
describe("archi nesting migration direction (N2.2)", () => {
  it("orders an authored partOf to realization parent to child with key and trace", () => {
    const r = toPivot(legacyEnv("realization")); expect(r.status).toBe("ok"); if (r.status !== "ok") return;
    expect(r.pivot.relations[0]).toMatchObject({ relation: "relation:po-1", profile: "archimate@2", type: "realization", ends: [{ role: "source", entity: "entity:parent" }, { role: "target", entity: "entity:child" }] });
    expect(nodeOf(r.pivot, "occ-c")).toMatchObject({ parent: "occ-p", nestedBy: "relation:po-1" });
    expect(r.trace.find((t) => pathKey(t.at) === pathKey(["views", 0, "nodes", 0, "nestedBy"]))?.rule).toEqual({ kind: "copy", from: ["semanticSubgraph", "relations", "relation:po-1", "id"] });
  });
  it("lists every eligible type for an ineligible authored mapping", () => {
    const r = toPivot(legacyEnv("association")); expect(r.status).toBe("refused");
    if (r.status === "refused") { expect(r.diagnostics.map((d) => d.code)).toContain("codec-nesting-invalid-relation"); expect(r.diagnostics.map((d) => d.message).join("\n")).toContain("composition, aggregation, assignment, realization, access, specialization"); }
  });
});
