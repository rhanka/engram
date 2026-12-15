import { describe, expect, it } from "vitest";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
type Rec = Record<string, any>;
const COMMIT = `sha1:${"a".repeat(40)}`;
const txt = (v: string): Rec => ({ kind: "text", value: v });
const ent = (id: string, profile: string, type: string, form?: string): Rec => ({ id, profile, type, attributes: { name: txt(id), ...(form ? { form: { kind: "enum", value: form } } : {}) } });
const aEnt = (id: string, type: string): Rec => ent(id, "archimate@2", type);
const kEnt = (id: string, kind: string, form?: string): Rec => ent(id, "archi@1", kind, form);
const rel = (id: string, profile: string, type: string, ends: Rec[]): Rec => ({ id, profile, type, endpoints: ends, attributes: { name: txt(id) } });
const aRel = (id: string, type: string, src: string, tgt: string): Rec => rel(id, "archimate@2", type, [{ role: "source", target: src }, { role: "target", target: tgt }]);
const occ = (id: string, entity: string, extra: Rec = {}): Rec => ({ id, entity, geometry: { x: 0, y: 0, width: 10, height: 10 }, ...extra });
const grp = (id: string, holder: string, extra: Rec = {}): Rec => ({ [id]: { id, label: id, collapsed: false, occurrence: holder, ...extra } });
function env(entities: Rec[], relations: Rec[], occurrences: Rec[], extra: { groups?: Rec; edges?: Rec[] } = {}): Rec {
  const byId = (rows: Rec[]): Rec => Object.fromEntries(rows.map((r) => [r.id, r]));
  return {
    schema: "engram.projected-view-envelope/v1",
    pin: { sourcePin: { kind: "corpus-snapshot", commitOid: COMMIT, sourceGraphDigestSha256: "1".repeat(64) }, templateDigestSha256: "3".repeat(64), presentationDigestSha256: "4".repeat(64), viewId: "view-main", viewVersion: "0.2.0", viewSemanticDigestSha256: "5".repeat(64), viewPresentationDigestSha256: "6".repeat(64), parameterBindingsDigestSha256: "7".repeat(64) },
    metadata: { label: "R1 view", kind: "structural", status: "active" },
    semanticSubgraph: { documentId: "doc-main", schemaVersion: { major: 0, minor: 2 }, revision: 1, profileRefs: [], typeDefinitions: {}, entities: byId(entities), relations: byId(relations), ports: {}, resources: {}, extensions: [] },
    viewDocument: { viewId: "view-main", semanticDocumentId: "doc-main", revision: 1, entityOccurrences: byId(occurrences), relationOccurrences: byId(extra.edges ?? []), portOccurrences: {}, groups: extra.groups ?? {}, filters: [], presentation: { camera: { x: 0, y: 0, zoom: 1 } } },
    projectionDigestSha256: "2".repeat(64),
  };
}
const codes = (e: unknown): string[] => { const r = toPivot(e); return r.status === "refused" ? r.diagnostics.map((d) => d.code) : []; };
const okPivot = (e: unknown): Rec => { const r = toPivot(e); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.pivot as unknown as Rec; };
const nodeOf = (p: Rec, id: string): Rec => p.views[0].nodes.find((n: Rec) => n.occurrence === id);
const hostile = { toString: null };
describe("r1 projection review witnesses", () => {
  it("r1_partOf_with_two_source_roles_refused_before_migration", () => {
    const ends = [{ role: "source", target: "entity:art" }, { role: "source", target: "entity:pkg" }];
    const e = env([kEnt("entity:art", "artifact", "doc"), kEnt("entity:pkg", "package", "app")], [rel("relation:po-1", "archi@1", "partOf", ends)], [occ("occ-pkg", "entity:pkg"), occ("occ-art", "entity:art", { group: "grp-a" })], { groups: grp("grp-a", "occ-pkg") });
    expect(() => toPivot(e)).not.toThrow(); expect(toPivot(e).status).toBe("refused");
    expect(codes(e).some((c) => c.includes("nesting"))).toBe(true);
  });
  it("r1_contains_with_two_parent_roles_refused_before_migration", () => {
    const ends = [{ role: "parent", target: "ent-node" }, { role: "parent", target: "ent-ss" }];
    const e = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [rel("relation:ct-1", "generic@2", "contains", ends)], [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", nestingType: "composition" })], { groups: grp("grp-s", "occ-n") });
    expect(toPivot(e).status).toBe("refused"); expect(codes(e).some((c) => c.includes("nesting"))).toBe(true);
  });
  it("r1_conflicting_hostile_selectors_refused_closed_without_throwing", () => {
    const mk = (occNestedBy: unknown, holderNestedBy: unknown): Rec => env(
      [aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", nestedBy: occNestedBy })],
      { groups: grp("grp-s", "occ-n", { nestedBy: holderNestedBy }) });
    for (const e of [mk(hostile, "rel-1"), mk("rel-1", hostile), mk(hostile, hostile)]) {
      expect(() => toPivot(e)).not.toThrow(); const r = toPivot(e); expect(r.status).toBe("refused");
      if (r.status === "refused") expect(r.diagnostics.map((d) => d.code).some((c) => c === "codec-input-invalid" || c === "codec-nesting-ambiguous-relation")).toBe(true);
    }
  });
  it("r1_orphaned_nestedBy_or_nestingType_without_parent_refused", () => {
    const base = (extra: Rec): Rec => env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")], [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", extra)]);
    const byRel = base({ nestedBy: "rel-1" });
    expect(toPivot(byRel).status).toBe("refused"); expect(codes(byRel)).toContain("codec-nesting-invalid-tree");
    const byType = base({ nestingType: "composition" });
    expect(toPivot(byType).status).toBe("refused"); expect(codes(byType).some((c) => c.includes("nesting"))).toBe(true);
    const holderOnly = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss")], [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-x" })], { groups: { "grp-x": { id: "grp-x", label: "x", collapsed: false, nestedBy: "rel-1" } } });
    expect(toPivot(holderOnly).status).toBe("refused");
  });
  it("r1_explicit_archimate_relation_alongside_parallel_contains_admitted", () => {
    const contains = rel("relation:ct-1", "generic@2", "contains", [{ role: "parent", target: "ent-node" }, { role: "child", target: "ent-ss" }]);
    const e = env([aEnt("ent-node", "node"), aEnt("ent-ss", "system-software")], [aRel("rel-1", "composition", "ent-node", "ent-ss"), contains],
      [occ("occ-n", "ent-node"), occ("occ-s", "ent-ss", { group: "grp-s", nestedBy: "rel-1" })], { groups: grp("grp-s", "occ-n") });
    const p = okPivot(e);
    expect(nodeOf(p, "occ-s")).toMatchObject({ parent: "occ-n", nestedBy: "rel-1" });
    expect(p.relations.find((r: Rec) => r.relation === "rel-1")).toMatchObject({ profile: "archimate@2", type: "composition" });
  });
});
