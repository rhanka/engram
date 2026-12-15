import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import { semanticFacetDigest, viewsFacetDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { downgradePivotDocument } from "../../src/diagram-pivot/nesting-check.js";
import { nestingSubjects, projectNestingScene, setNestingCollapsed } from "../../src/diagram-pivot/nesting-presentation.js";
import { pathKey } from "../../src/diagram-pivot/project-leaves.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { subjectKeyOf } from "../../src/status-confidence/annotation.js";
import { buildLink } from "../../src/status-confidence/links.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract.js";
type AnyDoc = Record<string, any>;
const el = (entity: string, type: string): AnyDoc => ({ entity, profile: "archimate@2", type, name: entity, attributes: {}, parts: [] });
const rel = (relation: string, type: string, src: string, tgt: string): AnyDoc => ({ relation, profile: "archimate@2", type, attributes: {}, ends: [{ role: "source", entity: src }, { role: "target", entity: tgt }] });
const nd = (occurrence: string, entity: string, extra: AnyDoc = {}): AnyDoc => ({ occurrence, entity, ...extra });
const edge = (occurrence: string, relation: string, a: string, b: string): AnyDoc => ({ occurrence, relation, ends: [{ role: "source", occurrence: a }, { role: "target", occurrence: b }] });
const vw = (view: string, nodes: AnyDoc[], edges: AnyDoc[] = [], zones?: AnyDoc[]): AnyDoc => ({ view, name: view, kind: "structural", nodes, edges, ...(zones ? { zones } : {}) });
const els = [el("ent-g1", "grouping"), el("ent-g2", "grouping"), el("ent-actor", "business-actor"), el("ent-node", "node"), el("ent-node2", "node"), el("ent-ss", "system-software"), el("ent-out", "node")];
const rels = [rel("rel-gg", "aggregation", "ent-g1", "ent-g2"), rel("rel-ga", "aggregation", "ent-g2", "ent-actor"), rel("rel-ns", "composition", "ent-node", "ent-ss"), rel("rel-n2s", "composition", "ent-node2", "ent-ss"), rel("rel-out", "association", "ent-out", "ent-actor"), rel("rel-in", "association", "ent-g2", "ent-actor"), rel("rel-e2", "association", "ent-out", "ent-ss")];
const nodes1 = [nd("occ-g1", "ent-g1"), nd("occ-g2", "ent-g2", { parent: "occ-g1", nestedBy: "rel-gg" }), nd("occ-a", "ent-actor", { parent: "occ-g2", nestedBy: "rel-ga" }), nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-ns" }), nd("occ-out", "ent-out")];
const edges1 = [edge("occ-e-ns", "rel-ns", "occ-n", "occ-s"), edge("occ-e-out", "rel-out", "occ-out", "occ-a"), edge("occ-e-in", "rel-in", "occ-g2", "occ-a"), edge("occ-e2", "rel-e2", "occ-out", "occ-s")];
const doc = (views: AnyDoc[]): PivotDocument => ({ format: "engram.diagram-pivot/0.2.0", source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "archimate@2", pin: "archimate-3.2" }], elements: els, relations: rels, views, digests: { document: "1".repeat(64), projection: {} }, geometry: [{ view: "view-1", frame: "engram-scene-px/1", origin: "scene", digest: "3".repeat(64), boxes: { "occ-n": { x: 0, y: 0, width: 100, height: 100 }, "occ-s": { x: 10, y: 10, width: 50, height: 50 } }, routes: {} }] }) as PivotDocument;
const sceneDoc = (): PivotDocument => doc([vw("view-1", structuredClone(nodes1), structuredClone(edges1)), vw("view-2", [nd("occ-n2", "ent-node2"), nd("occ-s2", "ent-ss", { parent: "occ-n2", nestedBy: "rel-n2s" })])]);
const codesOf = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] => (r.status === "refused" ? (r.diagnostics ?? []).map((d) => d.code) : []);
const nodeOf = (p: PivotDocument, view: string, occ: string): AnyDoc => (p.views.find((v) => v.view === view)!.nodes.find((n) => n.occurrence === occ) as unknown as AnyDoc);
const typeOf = (p: PivotDocument, relation: string): string => p.relations.find((r) => r.relation === relation)!.type;
const fold = (p: PivotDocument, view: string, occ: string): PivotDocument => { const r = setNestingCollapsed(p, view, occ, true); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.pivot; };
describe("collapse presentation (§4)", () => {
  it("folds one of two views for the same element and reopens it, keeping model digest, keys and geometry", () => {
    const base = sceneDoc(); expect(validatePivotDocument(base).status).toBe("ok");
    const folded = fold(base, "view-1", "occ-n");
    expect((nodeOf(folded, "view-1", "occ-n") as AnyDoc).collapsed).toBe(true);
    expect((nodeOf(folded, "view-2", "occ-n2") as AnyDoc).collapsed).toBeUndefined();
    expect(semanticFacetDigest(folded)).toBe(semanticFacetDigest(base));
    expect(viewsFacetDigest(folded)).not.toBe(viewsFacetDigest(base));
    expect(folded.geometry).toEqual(base.geometry);
    expect(base.views[0]!.nodes.find((n) => n.occurrence === "occ-n")).not.toHaveProperty("collapsed");
    const reopened = setNestingCollapsed(folded, "view-1", "occ-n", false);
    expect(reopened.status).toBe("ok"); if (reopened.status !== "ok") return;
    expect(canonicalBytes(reopened.pivot)).toBe(canonicalBytes(base));
    expect(projectNestingScene(reopened.pivot.views[0])).toEqual(projectNestingScene(base.views[0]));
  });
  it("shows the left-hand control, hides descendants and projects exposed connectors through the container with typed identity", () => {
    const folded = fold(sceneDoc(), "view-1", "occ-g1");
    const r = projectNestingScene(folded.views[0]); expect(r.status).toBe("ok"); if (r.status !== "ok") return;
    expect(r.scene.visibleNodes).toEqual(["occ-g1", "occ-n", "occ-s", "occ-out"]);
    expect(r.scene.hiddenNodes).toEqual(["occ-g2", "occ-a"]);
    expect(r.scene.controls).toEqual([{ occurrence: "occ-g1", side: "left", glyph: "+", action: "expand" }, { occurrence: "occ-n", side: "left", glyph: "−", action: "collapse" }]);
    const out = r.scene.visibleEdges.find((e) => e.occurrence === "occ-e-out")!;
    expect(out.relation).toBe("rel-out"); expect(typeOf(folded, out.relation)).toBe("association");
    expect(out.ends).toEqual([{ role: "source", occurrence: "occ-out" }, { role: "target", occurrence: "occ-g1", via: "occ-a" }]);
    expect(r.scene.hiddenEdges).toEqual(["occ-e-in"]);
    const mid = projectNestingScene(fold(sceneDoc(), "view-1", "occ-g2").views[0]); expect(mid.status).toBe("ok"); if (mid.status !== "ok") return;
    expect(mid.scene.hiddenNodes).toEqual(["occ-a"]);
    expect(mid.scene.controls.map((c) => `${c.occurrence}:${c.glyph}:${c.action}`)).toEqual(["occ-g1:−:collapse", "occ-g2:+:expand", "occ-n:−:collapse"]);
    const open = projectNestingScene(sceneDoc().views[0]); expect(open.status).toBe("ok"); if (open.status !== "ok") return;
    expect(open.scene.hiddenNodes).toEqual([]); expect(open.scene.visibleEdges.map((e) => e.ends)).toEqual(edges1.map((e) => e.ends));
  });
  it("projects a drawn container edge onto the container while keeping its relation, and refuses a folded leaf everywhere", () => {
    const folded = fold(sceneDoc(), "view-1", "occ-n");
    const r = projectNestingScene(folded.views[0]); expect(r.status).toBe("ok"); if (r.status !== "ok") return;
    const self = r.scene.visibleEdges.find((e) => e.occurrence === "occ-e-ns")!;
    expect(self.relation).toBe("rel-ns"); expect(typeOf(folded, self.relation)).toBe("composition");
    expect(self.ends).toEqual([{ role: "source", occurrence: "occ-n" }, { role: "target", occurrence: "occ-n", via: "occ-s" }]);
    const exposed = r.scene.visibleEdges.find((e) => e.occurrence === "occ-e2")!;
    expect(exposed.ends[1]).toEqual({ role: "target", occurrence: "occ-n", via: "occ-s" });
    expect(codesOf(setNestingCollapsed(sceneDoc(), "view-1", "occ-s", true))).toContain("codec-nesting-invalid-tree"); expect(codesOf(setNestingCollapsed(sceneDoc(), "view-1", "occ-out", true))).toContain("codec-nesting-invalid-tree");
    const leaf = structuredClone(sceneDoc()) as AnyDoc; leaf.views[0].nodes.push({ occurrence: "occ-leaf", entity: "ent-out", collapsed: true }); expect(codesOf(validatePivotDocument(leaf))).toContain("codec-nesting-invalid-tree");
    const falsy = structuredClone(folded) as AnyDoc; falsy.views[0].nodes.find((n: AnyDoc) => n.occurrence === "occ-n").collapsed = false;
    expect(validatePivotDocument(falsy).status).toBe("refused");
    const old = structuredClone(folded) as AnyDoc; old.format = "engram.diagram-pivot/0.1.0";
    for (const n of old.views.flatMap((v: AnyDoc) => v.nodes)) delete n.nestedBy;
    expect(validatePivotDocument(old).status).toBe("refused"); expect(codesOf(downgradePivotDocument(folded))).toContain("codec-nesting-invalid-relation");
  });
  it("reads groups[].collapsed bound to the container occurrence through toPivot, with trace", () => {
    const txt = (v: string): AnyDoc => ({ kind: "text", value: v }); const ent = (id: string, type: string): AnyDoc => ({ id, profile: "archimate@2", type, attributes: { name: txt(id) } }); const byId = (rows: AnyDoc[]): AnyDoc => Object.fromEntries(rows.map((x) => [x.id, x]));
    const mk = (collapsed: boolean): AnyDoc => ({ schema: "engram.projected-view-envelope/v1",
      pin: { sourcePin: { kind: "corpus-snapshot", commitOid: `sha1:${"a".repeat(40)}`, sourceGraphDigestSha256: "1".repeat(64) } }, metadata: { label: "L", kind: "structural" },
      semanticSubgraph: { documentId: "d", revision: 1, typeDefinitions: {}, entities: byId([ent("ent-node", "node"), ent("ent-ss", "system-software")]), relations: byId([{ id: "rel-1", profile: "archimate@2", type: "composition", endpoints: [{ role: "source", target: "ent-node" }, { role: "target", target: "ent-ss" }], attributes: { name: txt("rel-1") } }]), ports: {} },
      viewDocument: { viewId: "view-main", entityOccurrences: byId([{ id: "occ-n", entity: "ent-node", geometry: { x: 0, y: 0, width: 10, height: 10 } }, { id: "occ-s", entity: "ent-ss", group: "grp-s", geometry: { x: 0, y: 0, width: 10, height: 10 } }]), relationOccurrences: {}, groups: { "grp-s": { id: "grp-s", collapsed, occurrence: "occ-n" } } },
      projectionDigestSha256: "2".repeat(64) });
    const folded = toPivot(mk(true)); expect(folded.status).toBe("ok"); if (folded.status !== "ok") return;
    expect((folded.pivot.views[0]!.nodes.find((n) => n.occurrence === "occ-n") as unknown as AnyDoc).collapsed).toBe(true);
    expect(folded.trace.find((t) => pathKey(t.at) === pathKey(["views", 0, "nodes", 0, "collapsed"]))?.rule).toEqual({ kind: "copy", from: ["viewDocument", "groups", "grp-s", "collapsed"] });
    const open = toPivot(mk(false)); expect(open.status).toBe("ok");
    if (open.status === "ok") expect((open.pivot.views[0]!.nodes.find((n) => n.occurrence === "occ-n") as unknown as AnyDoc).collapsed).toBeUndefined();
  });
});
describe("nesting subjects, status and links (§7)", () => {
  const subjectsOf = (p: PivotDocument, view: string, occ: string) => { const r = nestingSubjects(p, view, occ); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.subjects; };
  it("addresses the formal fact by relation key even without a drawn edge, and the presentation by child occurrence under the view", () => {
    const s = subjectsOf(sceneDoc(), "view-2", "occ-s2");
    expect(s.relation).toBe("relation/rel-n2s"); expect(s.relationOccurrence).toBeUndefined();
    const key = (view: string, kind: string, id: string): string => { const v = subjectKeyOf("view", view); if (!v.ok) throw new Error("view key"); const k = subjectKeyOf("occurrence", id, { parent: v.value, kind: kind as never, id }); if (!k.ok) throw new Error("occ key"); return k.value; };
    expect(s.occurrence).toBe(key("view-2", "entity", "occ-s2")); const drawn = subjectsOf(sceneDoc(), "view-1", "occ-s"); expect(drawn.relation).toBe("relation/rel-ns");
    expect(drawn.relationOccurrence).toBe(key("view-1", "relation", "occ-e-ns")); expect(subjectsOf(fold(sceneDoc(), "view-1", "occ-n"), "view-1", "occ-s").relationOccurrence).toBe(key("view-1", "relation", "occ-e-ns"));
  });
  it("keeps the child occurrence key across reparenting and folding, and differs for the same occurrence id in another view", () => {
    const base = subjectsOf(sceneDoc(), "view-1", "occ-s");
    const reparented = structuredClone(sceneDoc()) as AnyDoc;
    const child = reparented.views[0].nodes.find((n: AnyDoc) => n.occurrence === "occ-s"); child.parent = "occ-n2"; child.nestedBy = "rel-n2s";
    reparented.views[0].nodes.push(nd("occ-n2", "ent-node2"));
    expect(validatePivotDocument(reparented).status).toBe("ok");
    const moved = subjectsOf(reparented as PivotDocument, "view-1", "occ-s");
    expect(moved.occurrence).toBe(base.occurrence); expect(moved.relation).toBe("relation/rel-n2s");
    expect(subjectsOf(fold(sceneDoc(), "view-1", "occ-n"), "view-1", "occ-s").occurrence).toBe(base.occurrence);
    const sameId = doc([vw("view-1", [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-ns" })]), vw("view-2", [nd("occ-n2", "ent-node2"), nd("occ-s", "ent-ss", { parent: "occ-n2", nestedBy: "rel-n2s" })])]);
    expect(validatePivotDocument(sameId).status).toBe("ok");
    expect(subjectsOf(sameId, "view-2", "occ-s").occurrence).not.toBe(base.occurrence);
    expect(subjectsOf(sameId, "view-2", "occ-s").occurrence).toContain("view/view-2/");
  });
  it("lets an annotation or see-also link target either existing subject and refuses an invented nesting rel", () => {
    const s = subjectsOf(sceneDoc(), "view-1", "occ-s");
    const ctx = { ontology: "o", registry: "r", allowedHosts: [] as string[] };
    const link = (rel2: string, target: string) => buildLink({ ctx, link: { kind: "internal", sourceId: s.occurrence, target, label: "x", rel: rel2 } as never });
    expect(link("see-also", s.relation!).ok).toBe(true);
    expect(link("see-also", s.occurrence).ok).toBe(true);
    const invented = link("nested-by", s.relation!);
    expect(invented.ok).toBe(false); if (!invented.ok) expect(invented.diagnostics.map((d) => d.code)).toContain("SC_LINK_REL_UNKNOWN");
  });
  it("never throws on hostile input and refuses bad forests in the scene", () => {
    for (const bad of [null, undefined, 42, "x", [], {}]) {
      expect(() => projectNestingScene(bad)).not.toThrow(); expect(projectNestingScene(bad).status).toBe("refused");
      expect(() => setNestingCollapsed(bad, "view-1", "occ-n", true)).not.toThrow(); expect(setNestingCollapsed(bad, "view-1", "occ-n", true).status).toBe("refused");
      expect(() => nestingSubjects(bad, "view-1", "occ-s")).not.toThrow(); expect(nestingSubjects(bad, "view-1", "occ-s").status).toBe("refused");
    }
    expect(setNestingCollapsed(sceneDoc(), "view-gone", "occ-n", true).status).toBe("refused");
    expect(setNestingCollapsed(sceneDoc(), "view-1", "occ-gone", true).status).toBe("refused");
    expect(setNestingCollapsed(sceneDoc(), "view-1", "occ-n", "yes" as never).status).toBe("refused");
    const dup = vw("view-1", [nd("occ-n", "ent-node"), nd("occ-n", "ent-node")]);
    expect(codesOf(projectNestingScene(dup))).toContain("codec-nesting-invalid-tree");
    const orphan = vw("view-1", [nd("occ-s", "ent-ss", { parent: "occ-gone" })]);
    expect(codesOf(projectNestingScene(orphan))).toContain("codec-nesting-invalid-tree");
    const cyclic = vw("view-1", [nd("occ-a", "ent-node", { parent: "occ-b" }), nd("occ-b", "ent-node", { parent: "occ-a" })]);
    expect(codesOf(projectNestingScene(cyclic))).toContain("codec-nesting-invalid-tree");
    const before = canonicalBytes(sceneDoc()); const p = sceneDoc();
    projectNestingScene(p.views[0]); fold(p, "view-1", "occ-n");
    expect(canonicalBytes(p)).toBe(before);
  });
});
