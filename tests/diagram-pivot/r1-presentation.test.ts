import { describe, expect, it } from "vitest";
import { sealCarrier } from "../../src/diagram-pivot/carrier.js";
import type { CarrierInput, PivotCarrier } from "../../src/diagram-pivot/carrier.js";
import { withCarrierNesting } from "../../src/diagram-pivot/carrier-projection.js";
import { readFacts } from "../../src/diagram-pivot/diff-facts.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import { nestingSubjects, projectNestingScene } from "../../src/diagram-pivot/nesting-presentation.js";
import { subjectKeyOf } from "../../src/status-confidence/annotation.js";
type AnyDoc = Record<string, any>;
const codesOf = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] => (r.status === "refused" ? (r.diagnostics ?? []).map((d) => d.code) : []);
const nd = (occurrence: string, entity: string, extra: AnyDoc = {}): AnyDoc => ({ occurrence, entity, ...extra });
const edge = (occurrence: string, relation: string, a: string, b: string, ar = "source", br = "target"): AnyDoc => ({ occurrence, relation, ends: [{ role: ar, occurrence: a }, { role: br, occurrence: b }] });
describe("r1 presentation review witnesses", () => {
  it("r1_connector_between_children_of_two_collapsed_containers_retained", () => {
    const view = { view: "view-1", nodes: [nd("occ-g1", "ent-g1", { collapsed: true }), nd("occ-a1", "ent-a", { parent: "occ-g1" }), nd("occ-a3", "ent-a3", { parent: "occ-g1" }), nd("occ-g2", "ent-g2", { collapsed: true }), nd("occ-a2", "ent-a2", { parent: "occ-g2" })], edges: [edge("occ-e-x", "rel-x", "occ-a1", "occ-a2"), edge("occ-e-in", "rel-in", "occ-a1", "occ-a3")] };
    const r = projectNestingScene(view); expect(r.status).toBe("ok"); if (r.status !== "ok") return;
    expect(r.scene.hiddenEdges).toEqual(["occ-e-in"]);
    const cross = r.scene.visibleEdges.find((e) => e.occurrence === "occ-e-x");
    expect(cross?.relation).toBe("rel-x");
    expect(cross?.ends).toEqual([{ role: "source", occurrence: "occ-g1", via: "occ-a1" }, { role: "target", occurrence: "occ-g2", via: "occ-a2" }]);
  });
  it("r1_scene_parentless_nestedBy_and_duplicate_edge_occurrence_refused", () => {
    const parentless = { view: "v", nodes: [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { nestedBy: "rel-1" })], edges: [] };
    expect(codesOf(projectNestingScene(parentless))).toContain("codec-nesting-invalid-tree");
    const dupEdge = { view: "v", nodes: [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss")], edges: [edge("occ-e1", "rel-1", "occ-n", "occ-s"), edge("occ-e1", "rel-1", "occ-n", "occ-s")] };
    expect(codesOf(projectNestingScene(dupEdge))).toContain("codec-nesting-invalid-tree");
    const nodeEdgeCollision = { view: "v", nodes: [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss")], edges: [edge("occ-n", "rel-1", "occ-n", "occ-s")] };
    expect(codesOf(projectNestingScene(nodeEdgeCollision))).toContain("codec-nesting-invalid-tree");
  });
  it("r1_carrier_reuse_strips_stale_nesting_and_zones_on_flat_view", () => {
    const stale = { viewId: "view-main", nodes: ["ent-node"], nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-1", collapsed: true }], zones: [{ zone: "zone-1", members: ["ent-ss"] }] } as never;
    const flatView = { view: "view-main", name: "v", kind: "structural", nodes: [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss")], edges: [] } as never;
    const out = withCarrierNesting(stale, flatView);
    expect(out).not.toHaveProperty("nesting"); expect(out).not.toHaveProperty("zones");
    const nestedView = { view: "view-main", name: "v", kind: "structural", nodes: [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" })], edges: [], zones: [{ zone: "zone-1", members: ["occ-s"] }] } as never;
    const rebuilt = withCarrierNesting(stale, nestedView);
    expect(rebuilt.nesting).toEqual([{ occurrence: "occ-s", parent: "occ-n", nestedBy: "rel-1" }]); expect(rebuilt.zones).toEqual([{ zone: "zone-1", members: ["occ-s"] }]);
  });
  it("r1_relation_occurrence_selection_canonical_not_edge_order", () => {
    const el = (entity: string, type: string): AnyDoc => ({ entity, profile: "archimate@2", type, name: entity, attributes: {}, parts: [] });
    const relRow = { relation: "rel-ns", profile: "archimate@2", type: "composition", attributes: {}, ends: [{ role: "source", entity: "ent-node" }, { role: "target", entity: "ent-ss" }] };
    const mk = (edges: AnyDoc[]): AnyDoc => ({ format: "engram.diagram-pivot/0.2.0", source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "archimate@2", pin: "archimate-3.2" }], elements: [el("ent-node", "node"), el("ent-ss", "system-software")], relations: [relRow], views: [{ view: "view-1", name: "view-1", kind: "structural", nodes: [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-ns" })], edges }], digests: { document: "1".repeat(64), projection: {} } });
    const e1 = edge("occ-e1", "rel-ns", "occ-n", "occ-s"); const e2 = edge("occ-e2", "rel-ns", "occ-n", "occ-s");
    const subjectFor = (docValue: AnyDoc): string => { const r = nestingSubjects(docValue, "view-1", "occ-s"); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.subjects.relationOccurrence ?? ""; };
    const viewKey = subjectKeyOf("view", "view-1"); if (!viewKey.ok) throw new Error("view key");
    const canonical = subjectKeyOf("occurrence", "occ-e1", { parent: viewKey.value, kind: "relation", id: "occ-e1" });
    expect(canonical.ok).toBe(true); const expected = canonical.ok ? canonical.value : "";
    expect(subjectFor(mk([e2, e1]))).toBe(expected); expect(subjectFor(mk([e1, e2]))).toBe(expected);
  });
});
const VIEW = "view-main"; const DOCD = "1".repeat(64); const PROJ = "2".repeat(64);
const keyOf = (recordRef: string): string => { const k = occurrenceKey({ viewId: VIEW, recordRef, n: 0 }); if (k.status !== "ok") throw new Error("key"); return k.key; };
function carrierWith(nesting: AnyDoc[]): PivotCarrier {
  const view: AnyDoc = { viewId: VIEW, nodes: ["ent-g1", "ent-g2", "ent-actor", "ent-node", "ent-ss"], edges: [edge("rel-ns", "rel-ns", "ent-node", "ent-ss")], nesting };
  const semantic: AnyDoc = { entities: ["ent-g1", "ent-g2", "ent-actor", "ent-node", "ent-ss"].map((id) => ({ id, name: id })), relations: [{ id: "rel-ns", name: "rel-ns", profile: "archimate@2", type: "composition", ends: [{ role: "source", entity: "ent-node" }, { role: "target", entity: "ent-ss" }] }] };
  const tuples = [...view.nodes, "rel-ns"].map((recordRef: string) => ({ key: keyOf(recordRef), viewId: VIEW, recordRef, n: 0 }));
  const sealed = sealCarrier({ codec: "carrier-json", viewId: VIEW, frame: "engram-scene-px/1", documentDigest: DOCD, projectionDigest: PROJ, semanticSubgraph: semantic, viewDocument: view, ranks: [], tuples } as CarrierInput);
  if (sealed.status !== "ok") throw new Error(JSON.stringify(sealed.diagnostics));
  return sealed.carrier;
}
describe("r1 carrier facts review witnesses", () => {
  it("r1_carrier_facts_visual_cycle_and_collapsed_leaf_unverified", () => {
    const cycle = carrierWith([{ occurrence: "ent-g1", parent: "ent-g2" }, { occurrence: "ent-g2", parent: "ent-g1" }]);
    const cyc = readFacts(cycle, []); expect(cyc.status).toBe("unverified");
    expect((cyc.diagnostics ?? []).map((d) => d.code)).toContain("codec-carrier-mismatch");
    const leaf = carrierWith([{ occurrence: "ent-node", collapsed: true }]);
    const lf = readFacts(leaf, []); expect(lf.status).toBe("unverified");
    expect((lf.diagnostics ?? []).map((d) => d.code)).toContain("codec-carrier-mismatch");
    const okCarrier = carrierWith([{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-ns", collapsed: true }, { occurrence: "ent-g2", parent: "ent-ss" }]);
    expect(readFacts(okCarrier, []).status).toBe("ok");
  });
});
