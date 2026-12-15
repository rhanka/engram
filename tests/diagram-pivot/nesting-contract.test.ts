import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import schema010 from "../../src/diagram-pivot/schema/pivot-0.1.0.json" with { type: "json" };
import schema020 from "../../src/diagram-pivot/schema/pivot-0.2.0.json" with { type: "json" };
import { downgradePivotDocument, validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract.js";
import { PIVOT_FORMAT_0_1_0, PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract-fields.js";
import { semanticFacetDigest, viewsFacetDigest } from "../../src/diagram-pivot/carrier-facets.js";
import { checkNesting, resolveNestingRelation } from "../../src/diagram-pivot/nesting-check.js";
type AnyDoc = Record<string, any>;
const el = (entity: string, type: string, profile = "archimate@2"): AnyDoc => ({ entity, profile, type, name: entity, attributes: {}, parts: [] });
const rel = (relation: string, type: string, src: string, tgt: string, profile = "archimate@2"): AnyDoc => ({ relation, profile, type, attributes: {}, ends: [{ role: "source", entity: src }, { role: "target", entity: tgt }] });
const nd = (occurrence: string, entity: string, extra: AnyDoc = {}): AnyDoc => ({ occurrence, entity, ...extra });
const edge = (occurrence: string, relation: string, a: string, b: string): AnyDoc => ({ occurrence, relation, ends: [{ role: "source", occurrence: a }, { role: "target", occurrence: b }] });
const vw = (view: string, nodes: AnyDoc[], edges: AnyDoc[] = [], zones?: AnyDoc[]): AnyDoc => ({ view, name: view, kind: "structural", nodes, edges, ...(zones ? { zones } : {}) });
const doc = (views: AnyDoc[], relations: AnyDoc[], elements: AnyDoc[]): PivotDocument => ({ format: PIVOT_FORMAT_0_2_0, source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "archimate@2", pin: "archimate-3.2" }], elements, relations, views, digests: { document: "1".repeat(64), projection: {} } }) as PivotDocument;
const diagsOf = (r: { status: string; diagnostics?: readonly { code: string; message: string }[] }): { code: string; message: string }[] => (r.status === "refused" ? [...(r.diagnostics ?? [])] : []);
const codesOf = (r: { status: string; diagnostics?: readonly { code: string; message: string }[] }): string[] => diagsOf(r).map((d) => d.code);
function compDoc(mode: "edge" | "nest" | "both"): PivotDocument {
  const nodes = [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", mode === "edge" ? {} : { parent: "occ-n", nestedBy: "rel-1" })];
  const edges = mode === "nest" ? [] : [edge("occ-e1", "rel-1", "occ-n", "occ-s")];
  return doc([vw("view-main", nodes, edges)], [rel("rel-1", "composition", "ent-node", "ent-ss")], [el("ent-node", "node"), el("ent-ss", "system-software")]);
}
const TYPE_CASES = [
  { type: "composition", src: "node", tgt: "system-software", container: "src" },
  { type: "aggregation", src: "grouping", tgt: "business-actor", container: "src" },
  { type: "assignment", src: "business-role", tgt: "business-process", container: "src" },
  { type: "realization", src: "application-component", tgt: "application-service", container: "src" },
  { type: "access", src: "application-component", tgt: "data-object", container: "src" },
  { type: "specialization", src: "business-actor", tgt: "business-actor", container: "tgt" },
] as const;
function typeDoc(c: (typeof TYPE_CASES)[number], swapped: boolean): PivotDocument {
  const parentEnt = swapped ? (c.container === "src" ? "ent-tgt" : "ent-src") : (c.container === "src" ? "ent-src" : "ent-tgt");
  const childEnt = parentEnt === "ent-src" ? "ent-tgt" : "ent-src";
  const occ = (e: string): string => (e === "ent-src" ? "occ-src" : "occ-tgt");
  return doc([vw("view-main", [nd(occ(parentEnt), parentEnt), nd(occ(childEnt), childEnt, { parent: occ(parentEnt), nestedBy: "rel-1" })])], [rel("rel-1", c.type, "ent-src", "ent-tgt")], [el("ent-src", c.src), el("ent-tgt", c.tgt)]);
}
const ajv = new Ajv2020({ strict: true, allErrors: true });
const validate010 = ajv.compile(schema010);
const validate020 = ajv.compile(schema020);
describe("typed nesting contract 0.2.0 (§1)", () => {
  it("draws one relation as edge, containment alone, and both, changing only view digests", () => {
    const docs = [compDoc("edge"), compDoc("nest"), compDoc("both")];
    for (const d of docs) expect(validatePivotDocument(d).status).toBe("ok");
    expect(new Set(docs.map(semanticFacetDigest)).size).toBe(1); expect(new Set(docs.map(viewsFacetDigest)).size).toBe(3);
  });
  it("keeps 0.1.0 visual parents readable and rejects 0.2.0 bytes under the closed 0.1.0 reader", () => {
    const old = structuredClone(compDoc("nest")) as AnyDoc; old.format = PIVOT_FORMAT_0_1_0; delete old.views[0].nodes[1].nestedBy;
    expect(validatePivotDocument(old).status).toBe("ok"); expect(validate010(old)).toBe(true);
    expect(validate010(compDoc("nest"))).toBe(false); expect(validate020(compDoc("nest"))).toBe(true); expect(validate020(old)).toBe(false);
    const spoofed = structuredClone(old) as AnyDoc; spoofed.views[0].nodes[1].nestedBy = "rel-1";
    expect(validatePivotDocument(spoofed).status).toBe("refused");
    const blank = structuredClone(compDoc("nest")) as AnyDoc; blank.views[0].nodes[1].nestedBy = " ";
    expect(validate020(blank)).toBe(false); expect(validatePivotDocument(blank).status).toBe("refused");
  });
  it("refuses lossy downgrade and allows lossless downgrade", () => {
    expect(codesOf(downgradePivotDocument(compDoc("nest")))).toContain("codec-pivot-downgrade-loss");
    const zoned = structuredClone(compDoc("edge")) as AnyDoc; zoned.views[0].zones = [{ zone: "zone-1", members: ["occ-n"] }];
    expect(downgradePivotDocument(zoned).status).toBe("refused");
    const down = downgradePivotDocument(compDoc("edge")); expect(down.status).toBe("ok");
    if (down.status === "ok") { expect(down.pivot.format).toBe(PIVOT_FORMAT_0_1_0); expect(validate010(down.pivot)).toBe(true); }
  });
  it("keeps bare parents for other profiles as presentation hierarchy", () => {
    const neutral = doc([vw("view-main", [nd("occ-1", "ent-1"), nd("occ-2", "ent-2", { parent: "occ-1" })])], [], [el("ent-1", "box", "neutral@1"), el("ent-2", "box", "neutral@1")]);
    expect(validatePivotDocument(neutral).status).toBe("ok");
  });
});
describe("typed nesting eligibility (§2)", () => {
  for (const c of TYPE_CASES) {
    it(`admits a matrix-valid ${c.type} pair in source to target order`, () => { expect(validatePivotDocument(typeDoc(c, false)).status).toBe("ok"); expect(checkNesting(typeDoc(c, false)).status).toBe("ok"); });
    it(`refuses the reversed ${c.type} placement`, () => { expect(codesOf(validatePivotDocument(typeDoc(c, true)))).toContain("codec-nesting-invalid-relation"); });
  }
  it("rejects an allowed type on a forbidden pair and admits a matrix-valid specialization in corrected placement", () => {
    const forbidden = doc([vw("view-main", [nd("occ-d", "ent-data"), nd("occ-a", "ent-actor", { parent: "occ-d", nestedBy: "rel-1" })])], [rel("rel-1", "composition", "ent-data", "ent-actor")], [el("ent-data", "data-object"), el("ent-actor", "business-actor")]);
    const spec = doc([vw("view-main", [nd("occ-1", "ent-c1", { parent: "occ-2", nestedBy: "rel-1" }), nd("occ-2", "ent-c2")])], [rel("rel-1", "specialization", "ent-c1", "ent-c2")], [el("ent-c1", "application-component"), el("ent-c2", "application-component")]);
    expect(codesOf(validatePivotDocument(forbidden))).toContain("codec-nesting-invalid-relation"); expect(validatePivotDocument(spec).status).toBe("ok"); expect(checkNesting(spec).status).toBe("ok");
  });
  it("rejects missing, foreign, self and duplicate parents", () => {
    const els = [el("ent-node", "node"), el("ent-ss", "system-software")]; const rels = [rel("rel-1", "composition", "ent-node", "ent-ss")];
    const cases = [
      doc([vw("view-main", [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-gone", nestedBy: "rel-1" })])], rels, els),
      doc([vw("view-main", [nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" })]), vw("view-2", [nd("occ-n", "ent-node")])], rels, els),
      doc([vw("view-main", [nd("occ-s", "ent-ss", { parent: "occ-s", nestedBy: "rel-1" }), nd("occ-n", "ent-node")])], rels, els),
      doc([vw("view-main", [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" }), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" })])], rels, els),
    ];
    for (const d of cases) expect(codesOf(validatePivotDocument(d))).toContain("codec-nesting-invalid-tree");
  });
  it("rejects a mixed-relation cycle", () => {
    const cycle = doc([vw("view-main", [nd("occ-f", "ent-fn", { parent: "occ-p", nestedBy: "rel-2" }), nd("occ-p", "ent-pr", { parent: "occ-f", nestedBy: "rel-1" })])], [rel("rel-1", "composition", "ent-fn", "ent-pr"), rel("rel-2", "aggregation", "ent-pr", "ent-fn")], [el("ent-fn", "application-function"), el("ent-pr", "application-process")]);
    expect(codesOf(validatePivotDocument(cycle))).toContain("codec-nesting-invalid-tree");
  });
  it("accepts a repeated entity under different parents and distinct occurrences with own parents", () => {
    const els = [el("ent-node", "node"), el("ent-ss", "system-software"), el("ent-g", "grouping")];
    const rels = [rel("rel-1", "composition", "ent-node", "ent-ss"), rel("rel-2", "aggregation", "ent-g", "ent-ss")];
    const twoViews = doc([vw("view-1", [nd("occ-n", "ent-node"), nd("occ-s1", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" })]), vw("view-2", [nd("occ-g", "ent-g"), nd("occ-s2", "ent-ss", { parent: "occ-g", nestedBy: "rel-2" })])], rels, els);
    const distinct = doc([vw("view-main", [nd("occ-n1", "ent-node"), nd("occ-n2", "ent-node"), nd("occ-s1", "ent-ss", { parent: "occ-n1", nestedBy: "rel-1" }), nd("occ-s2", "ent-ss", { parent: "occ-n2", nestedBy: "rel-1" })])], rels, els);
    expect(validatePivotDocument(twoViews).status).toBe("ok"); expect(validatePivotDocument(distinct).status).toBe("ok");
  });
});
describe("typed boxes and zones (§3)", () => {
  it("retains nested Groupings and a typed Node with element and relation identities", () => {
    const els = [el("ent-g1", "grouping"), el("ent-g2", "grouping"), el("ent-actor", "business-actor"), el("ent-node", "node"), el("ent-ss", "system-software")];
    const rels = [rel("rel-gg", "aggregation", "ent-g1", "ent-g2"), rel("rel-ga", "aggregation", "ent-g2", "ent-actor"), rel("rel-ns", "composition", "ent-node", "ent-ss")];
    const d = doc([vw("view-main", [nd("occ-g1", "ent-g1"), nd("occ-g2", "ent-g2", { parent: "occ-g1", nestedBy: "rel-gg" }), nd("occ-a", "ent-actor", { parent: "occ-g2", nestedBy: "rel-ga" }), nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-ns" })])], rels, els);
    expect(validatePivotDocument(d).status).toBe("ok"); expect(d.elements.map((e) => e.type)).toEqual(["grouping", "grouping", "business-actor", "node", "system-software"]); expect(d.relations.map((r) => r.relation)).toEqual(["rel-gg", "rel-ga", "rel-ns"]);
  });
  it("surrounds occurrences with a zone adding no model records or formal parents, and refuses unknown members", () => {
    const base = compDoc("edge"); const zoned = structuredClone(base) as AnyDoc; zoned.views[0].zones = [{ zone: "zone-1", label: "Deck", members: ["occ-n", "occ-s"] }];
    expect(validatePivotDocument(zoned).status).toBe("ok"); expect(zoned.elements).toHaveLength(base.elements.length); expect(zoned.relations).toHaveLength(base.relations.length); expect(zoned.views[0].nodes.every((n: AnyDoc) => n.parent === undefined)).toBe(true);
    const unknown = structuredClone(zoned) as AnyDoc; unknown.views[0].zones[0].members = ["occ-nope"];
    const refused = validatePivotDocument(unknown); expect(codesOf(refused)).toContain("codec-nesting-invalid-tree"); expect(diagsOf(refused).map((d) => d.message).join("\n")).toContain("occ-n");
    const colliding = structuredClone(zoned) as AnyDoc; colliding.views[0].zones[0].zone = "occ-n";
    expect(codesOf(validatePivotDocument(colliding))).toContain("codec-nesting-invalid-tree");
  });
});
describe("nesting refusals (§5 validation)", () => {
  it("refuses a stale explicit relation ref and lists available relation keys", () => {
    const stale = structuredClone(compDoc("nest")) as AnyDoc; stale.views[0].nodes[1].nestedBy = "rel-gone";
    const refused = validatePivotDocument(stale); expect(codesOf(refused)).toContain("codec-nesting-missing-relation"); expect(diagsOf(refused).map((d) => d.message).join("\n")).toContain("rel-1");
  });
  it("refuses an association fallback and a junction endpoint as formal nesting", () => {
    const assoc = doc([vw("view-main", [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" })])], [rel("rel-1", "association", "ent-node", "ent-ss")], [el("ent-node", "node"), el("ent-ss", "system-software")]);
    const junction = doc([vw("view-main", [nd("occ-g", "ent-g"), nd("occ-j", "ent-j", { parent: "occ-g", nestedBy: "rel-1" })])], [rel("rel-1", "aggregation", "ent-g", "ent-j")], [el("ent-g", "grouping"), el("ent-j", "junction")]);
    expect(codesOf(validatePivotDocument(assoc))).toContain("codec-nesting-invalid-relation"); expect(codesOf(validatePivotDocument(junction))).toContain("codec-nesting-invalid-relation"); expect(diagsOf(validatePivotDocument(assoc)).map((d) => d.message).join("\n")).toContain("composition, aggregation, assignment, realization, access, specialization");
  });
  it("resolves a unique eligible relation and refuses parallel candidates without a selector", () => {
    const els = [el("ent-node", "node"), el("ent-ss", "system-software")]; const one = doc([], [rel("rel-1", "composition", "ent-node", "ent-ss")], els);
    expect(resolveNestingRelation(one, "ent-node", "ent-ss", "composition")).toEqual({ status: "ok", relation: "rel-1" });
    const parallel = doc([], [rel("rel-1", "composition", "ent-node", "ent-ss"), rel("rel-2", "composition", "ent-node", "ent-ss")], els);
    expect(codesOf(resolveNestingRelation(parallel, "ent-node", "ent-ss", "composition"))).toContain("codec-nesting-ambiguous-relation"); expect(codesOf(resolveNestingRelation(one, "ent-node", "ent-ss", "aggregation"))).toContain("codec-nesting-missing-relation");
    const real = doc([], [rel("rel-r", "realization", "ent-comp", "ent-svc")], [el("ent-comp", "application-component"), el("ent-svc", "application-service")]); expect(resolveNestingRelation(real, "ent-comp", "ent-svc", "realization")).toEqual({ status: "ok", relation: "rel-r" }); expect(codesOf(resolveNestingRelation(real, "ent-svc", "ent-comp", "realization"))).toContain("codec-nesting-invalid-relation");
    const dupKey = structuredClone(compDoc("both")) as AnyDoc; dupKey.relations.push(structuredClone(dupKey.relations[0]));
    expect(codesOf(validatePivotDocument(dupKey))).toContain("codec-nesting-ambiguous-relation");
  });
  it("infers no nesting from a zone or overlapping geometry and refuses a display-only ArchiMate parent", () => {
    const overlapped = structuredClone(compDoc("edge")) as AnyDoc; overlapped.views[0].zones = [{ zone: "zone-1", members: ["occ-n", "occ-s"] }];
    overlapped.geometry = [{ view: "view-main", frame: "engram-scene-px/1", origin: "scene", digest: "3".repeat(64), boxes: { "occ-n": { x: 0, y: 0, width: 100, height: 100 }, "occ-s": { x: 10, y: 10, width: 50, height: 50 } }, routes: {} }];
    expect(validatePivotDocument(overlapped).status).toBe("ok");
    const bare = structuredClone(compDoc("nest")) as AnyDoc; delete bare.views[0].nodes[1].nestedBy;
    expect(codesOf(validatePivotDocument(bare))).toContain("codec-nesting-missing-relation");
  });
  it("never throws on any input", () => {
    for (const bad of [null, undefined, 42, "x", [], {}]) { expect(() => validatePivotDocument(bad)).not.toThrow(); expect(validatePivotDocument(bad).status).toBe("refused"); }
    expect(() => checkNesting(null as never)).not.toThrow(); expect(checkNesting(null as never).status).toBe("refused");
    expect(checkNesting(compDoc("edge")).status).toBe("ok");
    const old = structuredClone(compDoc("nest")) as AnyDoc; old.format = PIVOT_FORMAT_0_1_0; delete old.views[0].nodes[1].nestedBy;
    expect(checkNesting(old).status).toBe("ok");
  });
});
