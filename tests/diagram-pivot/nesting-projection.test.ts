import { describe, expect, it } from "vitest";
import { validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract-fields.js";
import { pathKey } from "../../src/diagram-pivot/project-leaves.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
type Rec = Record<string, any>;
type Pivot = Extract<ReturnType<typeof toPivot>, { status: "ok" }>["pivot"];
const DOC = "1".repeat(64); const PROJ = "2".repeat(64); const COMMIT = `sha1:${"a".repeat(40)}`;
const txt = (v: string): Rec => ({ kind: "text", value: v });
const ent = (id: string, profile: string, type: string, form?: string): Rec => ({ id, profile, type, attributes: { name: txt(id), ...(form ? { form: { kind: "enum", value: form } } : {}) } });
const aEnt = (id: string, type: string): Rec => ent(id, "archimate@2", type);
const kEnt = (id: string, kind: string, form?: string): Rec => ent(id, "archi@1", kind, form);
const rel = (id: string, profile: string, type: string, src: string, tgt: string, sr = "source", tr = "target"): Rec => ({ id, profile, type, endpoints: [{ role: sr, target: src }, { role: tr, target: tgt }], attributes: { name: txt(id), evidence: { kind: "collection", items: [txt("src-ev")] } } });
const aRel = (id: string, type: string, src: string, tgt: string): Rec => rel(id, "archimate@2", type, src, tgt);
const occ = (id: string, entity: string, extra: Rec = {}): Rec => ({ id, entity, geometry: { x: 0, y: 0, width: 10, height: 10 }, ...extra });
const edge = (id: string, relation: string, a: string, b: string): Rec => ({ id, relation, endpoints: [{ role: "source", occurrence: a }, { role: "target", occurrence: b }] });
const grp = (id: string, holder: string): Rec => ({ [id]: { id, label: id, collapsed: false, occurrence: holder } });
function env(entities: Rec[], relations: Rec[], occurrences: Rec[], extra: { groups?: Rec; edges?: Rec[]; zones?: unknown } = {}): Rec {
  const byId = (rows: Rec[]): Rec => Object.fromEntries(rows.map((r) => [r.id, r]));
  return {
    schema: "engram.projected-view-envelope/v1",
    pin: { sourcePin: { kind: "corpus-snapshot", commitOid: COMMIT, sourceGraphDigestSha256: DOC }, templateDigestSha256: "3".repeat(64), presentationDigestSha256: "4".repeat(64), viewId: "view-main", viewVersion: "0.2.0", viewSemanticDigestSha256: "5".repeat(64), viewPresentationDigestSha256: "6".repeat(64), parameterBindingsDigestSha256: "7".repeat(64) },
    metadata: { label: "Nesting view", kind: "structural", status: "active" },
    semanticSubgraph: { documentId: "doc-main", schemaVersion: { major: 0, minor: 2 }, revision: 1, profileRefs: [], typeDefinitions: {}, entities: byId(entities), relations: byId(relations), ports: {}, resources: {}, extensions: [] },
    viewDocument: { viewId: "view-main", semanticDocumentId: "doc-main", revision: 1, entityOccurrences: byId(occurrences), relationOccurrences: byId(extra.edges ?? []), portOccurrences: {}, groups: extra.groups ?? {}, filters: [], presentation: { camera: { x: 0, y: 0, zoom: 1 } }, ...(extra.zones !== undefined ? { zones: extra.zones } : {}) },
    projectionDigestSha256: PROJ,
  };
}
const ok = (e: unknown): Pivot => { const r = toPivot(e); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.pivot; };
const refused = (e: unknown): { code: string; message: string; path: string }[] => { const r = toPivot(e); return r.status === "refused" ? [...r.diagnostics] : []; };
const codes = (e: unknown): string[] => refused(e).map((d) => d.code);
const msgs = (e: unknown): string => refused(e).map((d) => d.message).join("\n");
const nodeOf = (p: Pivot, id: string): Rec => p.views[0]!.nodes.find((n) => n.occurrence === id) as unknown as Rec;
const compEnv = (extra: { explicit?: string; edges?: Rec[]; zones?: unknown; occExtra?: Rec } = {}): Rec => env(
  [aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")],
  [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", ...(extra.explicit ? { nestedBy: extra.explicit } : {}), ...(extra.occExtra ?? {}) })],
  { groups: grp("grp-s", "occ-n"), edges: extra.edges, zones: extra.zones },
);
describe("typed nesting projection (§§3–5, N2)", () => {
  it("projects a declared composition as parent+nestedBy at 0.2.0, keeps the drawn edge and traces nestedBy to the relation id", () => {
    const r = toPivot(compEnv({ edges: [edge("occ-e1", "rel-1", "occ-n", "occ-s")] }));
    expect(r.status).toBe("ok"); if (r.status !== "ok") return;
    expect(r.pivot.format).toBe(PIVOT_FORMAT_0_2_0); expect(validatePivotDocument(r.pivot).status).toBe("ok");
    expect(nodeOf(r.pivot, "occ-s")).toMatchObject({ parent: "occ-n", nestedBy: "rel-1" }); expect(r.pivot.views[0]!.edges.map((e) => e.relation)).toEqual(["rel-1"]);
    const entry = r.trace.find((t) => pathKey(t.at) === pathKey(["views", 0, "nodes", 1, "nestedBy"]));
    expect(entry?.rule).toEqual({ kind: "copy", from: ["semanticSubgraph", "relations", "rel-1", "id"] });
  });
  it("resolves realization through its target container end", () => {
    const e = env([aEnt("ent-comp", "application-component"), aEnt("ent-svc", "application-service")], [aRel("rel-r", "realization", "ent-comp", "ent-svc")],
      [occ("occ-svc", "ent-svc"), occ("occ-comp", "ent-comp", { group: "grp-c" })], { groups: grp("grp-c", "occ-svc") });
    expect(nodeOf(ok(e), "occ-comp")).toMatchObject({ parent: "occ-svc", nestedBy: "rel-r" });
  });
  it("refuses parallel eligible relations without a selector and resolves them with an explicit nestedBy", () => {
    const base = (explicit?: string): Rec => env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")],
      [aRel("rel-1", "composition", "ent-node", "ent-ss"), aRel("rel-2", "composition", "ent-node", "ent-ss")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", ...(explicit ? { nestedBy: explicit } : {}) })], { groups: grp("grp-s", "occ-n") });
    expect(codes(base())).toContain("codec-nesting-ambiguous-relation"); expect(msgs(base())).toContain("rel-1");
    expect(nodeOf(ok(base("rel-2")), "occ-s").nestedBy).toBe("rel-2");
  });
  it("refuses a stale explicit ref as missing-relation listing available keys, and a wrong-way ref as invalid-relation", () => {
    expect(codes(compEnv({ explicit: "rel-gone" }))).toContain("codec-nesting-missing-relation"); expect(msgs(compEnv({ explicit: "rel-gone" }))).toContain("rel-1");
    const wrong = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-ss", "ent-node")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", nestedBy: "rel-1" })], { groups: grp("grp-s", "occ-n") });
    expect(codes(wrong)).toContain("codec-nesting-invalid-relation");
    expect(codes(compEnv({ explicit: "rel-1", occExtra: { nestingType: "aggregation" } }))).toContain("codec-nesting-invalid-relation");
  });
  it("keeps a model relation without declared containment parent-free, drawn as an edge only", () => {
    const e = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss")], { edges: [edge("occ-e1", "rel-1", "occ-n", "occ-s")] });
    const p = ok(e); expect(nodeOf(p, "occ-s").parent).toBeUndefined(); expect(nodeOf(p, "occ-s").nestedBy).toBeUndefined(); expect(p.views[0]!.edges).toHaveLength(1);
  });
  it("infers no nesting from overlapping geometry or a zone, and projects zones adding no model records", () => {
    const e = compEnv({ zones: [{ zone: "zone-1", label: "Deck", members: ["occ-n", "occ-s"] }] });
    (e.viewDocument as Rec).entityOccurrences["occ-s"].geometry = { x: 5, y: 5, width: 90, height: 90 };
    const bare = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss")], { zones: [{ zone: "zone-1", members: ["occ-n", "occ-s"] }] });
    const p = ok(bare); expect(p.views[0]!.zones).toEqual([{ zone: "zone-1", members: ["occ-n", "occ-s"] }]);
    expect(p.views[0]!.nodes.every((n) => n.parent === undefined && n.nestedBy === undefined)).toBe(true);
    expect(p.elements).toHaveLength(2); expect(p.relations).toHaveLength(1); expect(ok(e).views[0]!.zones?.[0]?.label).toBe("Deck");
  });
  it("refuses an unknown zone member as invalid-tree", () => {
    const e = compEnv({ zones: [{ zone: "zone-1", members: ["occ-nope"] }] });
    expect(codes(e)).toContain("codec-nesting-invalid-tree"); expect(msgs(e)).toContain("occ-n");
  });
  it("retains nested Grouping aggregation and typed Node identities through projection", () => {
    const e = env([aEnt("ent-g1", "grouping"), aEnt("ent-g2", "grouping"), aEnt("ent-actor", "business-actor"), aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")],
      [aRel("rel-gg", "aggregation", "ent-g1", "ent-g2"), aRel("rel-ga", "aggregation", "ent-g2", "ent-actor"), aRel("rel-ns", "composition", "ent-node", "ent-ss")],
      [occ("occ-g1", "ent-g1"), occ("occ-g2", "ent-g2", { group: "g2" }), occ("occ-a", "ent-actor", { group: "ga" }), occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "ns" })],
      { groups: { ...grp("g2", "occ-g1"), ...grp("ga", "occ-g2"), ...grp("ns", "occ-n") } });
    const p = ok(e); expect(p.elements.map((x) => x.type)).toEqual(["business-actor", "grouping", "grouping", "node", "system-software"]);
    expect(nodeOf(p, "occ-a")).toMatchObject({ parent: "occ-g2", nestedBy: "rel-ga" }); expect(nodeOf(p, "occ-s").nestedBy).toBe("rel-ns");
  });
  it("refuses a self-parent and a mixed-relation cycle as invalid-tree", () => {
    const self = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { parent: "occ-s" })]);
    expect(codes(self)).toContain("codec-nesting-invalid-tree");
    const cycle = env([aEnt("ent-fn", "application-function"), aEnt("ent-pr", "application-process")],
      [aRel("rel-1", "composition", "ent-fn", "ent-pr"), aRel("rel-2", "aggregation", "ent-pr", "ent-fn")],
      [occ("occ-f", "ent-fn", { group: "gf" }), occ("occ-p", "ent-pr", { group: "gp" })], { groups: { ...grp("gf", "occ-p"), ...grp("gp", "occ-f") } });
    expect(codes(cycle)).toContain("codec-nesting-invalid-tree");
  });
});
describe("archi nesting migration (§5, N2)", () => {
  it("migrates a valid partOf to reversed composition keeping its key, ends and attributes", () => {
    const e = env([kEnt("entity:art", "artifact", "doc"), kEnt("entity:pkg", "package", "app")], [rel("relation:po-1", "archi@1", "partOf", "entity:art", "entity:pkg")],
      [occ("occ-pkg", "entity:pkg"), occ("occ-art", "entity:art", { group: "grp-a" })], { groups: grp("grp-a", "occ-pkg") });
    const p = ok(e); const migrated = p.relations.find((r) => r.relation === "relation:po-1");
    expect(migrated).toMatchObject({ profile: "archimate@2", type: "composition", ends: [{ role: "source", entity: "entity:pkg" }, { role: "target", entity: "entity:art" }] });
    expect(JSON.stringify(migrated?.attributes)).toContain("src-ev"); expect(nodeOf(p, "occ-art")).toMatchObject({ parent: "occ-pkg", nestedBy: "relation:po-1" });
    expect(p.elements.find((x) => x.entity === "entity:pkg")).toMatchObject({ profile: "archimate@2", type: "artifact" }); expect(validatePivotDocument(p).status).toBe("ok");
  });
  it("refuses the association fallback as formal nesting but still draws it as an edge", () => {
    const nested = env([kEnt("entity:comp", "component"), kEnt("entity:pkg", "package", "app")], [rel("relation:po-1", "archi@1", "partOf", "entity:comp", "entity:pkg")],
      [occ("occ-pkg", "entity:pkg"), occ("occ-comp", "entity:comp", { group: "grp-c" })], { groups: grp("grp-c", "occ-pkg") });
    expect(codes(nested)).toContain("codec-nesting-invalid-relation");
    const drawn = env([kEnt("entity:comp", "component"), kEnt("entity:pkg", "package", "app")], [rel("relation:po-1", "archi@1", "partOf", "entity:comp", "entity:pkg")],
      [occ("occ-pkg", "entity:pkg"), occ("occ-comp", "entity:comp")], { edges: [edge("occ-e1", "relation:po-1", "occ-comp", "occ-pkg")] });
    const p = ok(drawn); expect(p.relations[0]).toMatchObject({ profile: "archi@1", type: "partOf" }); expect(p.views[0]!.edges.map((x) => x.relation)).toEqual(["relation:po-1"]);
  });
  it("refuses a partOf pair the legacy mapper cannot type", () => {
    const e = env([kEnt("entity:actor", "actor"), kEnt("entity:pkg", "package", "app")], [rel("relation:po-1", "archi@1", "partOf", "entity:actor", "entity:pkg")],
      [occ("occ-pkg", "entity:pkg"), occ("occ-actor", "entity:actor", { group: "grp-a" })], { groups: grp("grp-a", "occ-pkg") });
    expect(codes(e)).toContain("codec-nesting-invalid-relation");
  });
  it("refuses default composition under a system Grouping and admits the authored aggregation mapping", () => {
    const mk = (occExtra: Rec = {}): Rec => env([kEnt("entity:pkg", "package", "app"), kEnt("entity:sys", "system")], [rel("relation:po-1", "archi@1", "partOf", "entity:pkg", "entity:sys")],
      [occ("occ-sys", "entity:sys"), occ("occ-pkg", "entity:pkg", { group: "grp-p", ...occExtra })], { groups: grp("grp-p", "occ-sys") });
    expect(codes(mk())).toContain("codec-nesting-invalid-relation");
    const p = ok(mk({ nestingType: "aggregation" }));
    expect(p.relations[0]).toMatchObject({ profile: "archimate@2", type: "aggregation" }); expect(p.elements.find((x) => x.entity === "entity:sys")?.type).toBe("grouping");
    expect(nodeOf(p, "occ-pkg").nestedBy).toBe("relation:po-1");
  });
  it("migrates contains only with an authored typed mapping", () => {
    const mk = (occExtra: Rec = {}): Rec => env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [rel("relation:ct-1", "generic@2", "contains", "ent-node", "ent-ss", "parent", "child")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", ...occExtra })], { groups: grp("grp-s", "occ-n") });
    expect(codes(mk())).toContain("codec-nesting-invalid-relation");
    const p = ok(mk({ nestingType: "composition" }));
    expect(p.relations[0]).toMatchObject({ profile: "archimate@2", type: "composition", ends: [{ role: "source", entity: "ent-node" }, { role: "target", entity: "ent-ss" }] });
    expect(nodeOf(p, "occ-s").nestedBy).toBe("relation:ct-1");
  });
  it("never throws on hostile nesting fields", () => {
    for (const mutate of [
      (e: Rec) => { e.viewDocument.entityOccurrences["occ-s"].nestedBy = 42; },
      (e: Rec) => { e.viewDocument.zones = "nope"; },
      (e: Rec) => { e.viewDocument.entityOccurrences["occ-s"].parent = ""; },
      (e: Rec) => { e.viewDocument.entityOccurrences["occ-s"].group = 7; },
    ]) { const e = compEnv(); mutate(e); expect(() => toPivot(e)).not.toThrow(); expect(toPivot(e).status).toBe("refused"); }
  });
});
