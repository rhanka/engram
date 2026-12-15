import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { sealCarrier, verifyCarrier } from "../../src/diagram-pivot/carrier.js";
import type { CarrierInput, PivotCarrier } from "../../src/diagram-pivot/carrier.js";
import { acceptCarrierNesting, validViewDocument, withCarrierNesting } from "../../src/diagram-pivot/carrier-projection.js";
import { readFacts } from "../../src/diagram-pivot/diff-facts.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
type AnyDoc = Record<string, any>;
const VIEW = "view-main"; const DOC = "1".repeat(64); const PROJ = "2".repeat(64);
const keyOf = (recordRef: string): string => { const k = occurrenceKey({ viewId: VIEW, recordRef, n: 0 }); if (k.status !== "ok") throw new Error("key"); return k.key; };
const ent = (id: string): AnyDoc => ({ id, name: id });
const relT = (id: string, type: string, src: string, tgt: string): AnyDoc => ({ id, name: id, profile: "archimate@2", type, ends: [{ role: "source", entity: src }, { role: "target", entity: tgt }] });
const semantic = (relations: AnyDoc[]): AnyDoc => ({ entities: [ent("ent-g1"), ent("ent-g2"), ent("ent-actor"), ent("ent-node"), ent("ent-ss")], relations });
const edge = (occurrence: string, relation: string, a: string, b: string): AnyDoc => ({ occurrence, relation, ends: [{ role: "source", occurrence: a }, { role: "target", occurrence: b }] });
const baseView = (): AnyDoc => ({ viewId: VIEW, nodes: ["ent-g1", "ent-g2", "ent-actor", "ent-node", "ent-ss"], edges: [edge("rel-ns", "rel-ns", "ent-node", "ent-ss")] });
const nestingTwoLevel = (): AnyDoc[] => [
  { occurrence: "ent-g2", parent: "ent-g1", nestedBy: "rel-gg" },
  { occurrence: "ent-actor", parent: "ent-g2", nestedBy: "rel-ga" },
  { occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-ns", collapsed: undefined },
];
const twoLevelRelations = [relT("rel-gg", "aggregation", "ent-g1", "ent-g2"), relT("rel-ga", "aggregation", "ent-g2", "ent-actor"), relT("rel-ns", "composition", "ent-node", "ent-ss")];
function carrier(view: AnyDoc, relations: AnyDoc[] = twoLevelRelations): PivotCarrier {
  const drawn = [...view.nodes.map((id: string) => id), ...(view.edges ?? []).map((e: AnyDoc) => e.relation)];
  const sealed = sealCarrier({ codec: "carrier-json", viewId: VIEW, frame: "engram-scene-px/1", documentDigest: DOC, projectionDigest: PROJ, semanticSubgraph: semantic(relations) as never, viewDocument: view as never, ranks: [], tuples: [...new Set(drawn)].map((recordRef) => ({ key: keyOf(recordRef), viewId: VIEW, recordRef, n: 0 })) } as CarrierInput);
  if (sealed.status !== "ok") throw new Error(JSON.stringify(sealed.diagnostics));
  return sealed.carrier;
}
const tamperView = (c: PivotCarrier, mutate: (v: AnyDoc) => void): PivotCarrier => { const v = JSON.parse(c.view) as AnyDoc; mutate(v); return { ...c, view: canonicalBytes(v) }; };
const factsOf = (c: PivotCarrier) => { const r = readFacts(c, []); if (r.status !== "ok") throw new Error(JSON.stringify(r.diagnostics)); return r.facts; };
const diagText = (r: { status: string; diagnostics?: readonly { code: string; message: string; path?: string }[] }): string => (r.diagnostics ?? []).map((d) => `${d.code} ${d.path ?? ""} ${d.message}`).join("\n");
describe("carrier nesting acceptance (§6)", () => {
  it("seals, verifies and reads two-level nesting with zones, profile and type in the model payload", () => {
    const view = { ...baseView(), nesting: nestingTwoLevel().slice(0, 2).concat([{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-ns" }]), zones: [{ zone: "zone-1", label: "Deck", members: ["ent-node", "ent-ss"] }] };
    const c = carrier(view); expect(verifyCarrier(c).status).toBe("ok");
    const f = factsOf(c);
    expect(f.nesting.get(keyOf("ent-actor"))).toEqual({ parentKey: keyOf("ent-g2"), relation: "rel-ga", collapsed: false });
    expect(f.nesting.get(keyOf("ent-g2"))).toEqual({ parentKey: keyOf("ent-g1"), relation: "rel-gg", collapsed: false });
    expect(f.zones).toEqual([{ zone: "zone-1", label: "Deck", members: ["ent-node", "ent-ss"] }]);
    const sem = JSON.parse(c.semantic) as AnyDoc; sem.relations[2].type = "aggregation";
    expect(verifyCarrier({ ...c, semantic: canonicalBytes(sem) }).status).toBe("unverified");
    const sem2 = JSON.parse(c.semantic) as AnyDoc; sem2.relations[2].profile = "other@1";
    expect(verifyCarrier({ ...c, semantic: canonicalBytes(sem2) }).status).toBe("unverified");
  });
  it("fails shared carrier verification on a changed parent, relation key or collapse flag", () => {
    const view = { ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-ns", collapsed: true }] };
    const c = carrier(view); expect(verifyCarrier(c).status).toBe("ok");
    expect(verifyCarrier(tamperView(c, (v) => { v.nesting[0].parent = "ent-g1"; })).status).toBe("unverified");
    expect(verifyCarrier(tamperView(c, (v) => { v.nesting[0].nestedBy = "rel-gg"; })).status).toBe("unverified");
    expect(verifyCarrier(tamperView(c, (v) => { delete v.nesting[0].collapsed; })).status).toBe("unverified");
    expect(verifyCarrier(tamperView(c, (v) => { v.nesting[0].collapsed = false; })).status).toBe("unverified");
  });
  it("rejects resealed carriers whose parent, relation key or collapse flag changed, naming the field", () => {
    const expected = { ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-ns", collapsed: true }] };
    const sealed = carrier(expected);
    for (const [name, mutate] of [
      ["parent", (v: AnyDoc) => { v.nesting[0].parent = "ent-g1"; }],
      ["nestedBy", (v: AnyDoc) => { v.nesting[0].nestedBy = "rel-gg"; }],
      ["collapsed", (v: AnyDoc) => { delete v.nesting[0].collapsed; }],
    ] as const) {
      const changed = structuredClone(expected); mutate(changed); const resealed = carrier(changed);
      expect(verifyCarrier(resealed).status).toBe("ok");
      const verdict = acceptCarrierNesting(expected, JSON.parse(resealed.view));
      expect(verdict.status, name).toBe("unverified"); expect(diagText(verdict), name).toContain(name);
    }
    const reparented = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-g1", nestedBy: "rel-ns" }] });
    const rp = readFacts(reparented, []); expect(rp.status).toBe("unverified"); expect(diagText(rp)).toContain("rel-ns");
    expect(acceptCarrierNesting(expected, expected).status).toBe("ok");
  });
  it("refuses a missing, reversed or non-structural nesting relation in carrier facts", () => {
    const missing = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-gone" }] });
    const m = readFacts(missing, []); expect(m.status).toBe("unverified"); expect(diagText(m)).toContain("codec-binding-missing");
    const reversed = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-rev" }] }, [...twoLevelRelations, relT("rel-rev", "composition", "ent-ss", "ent-node")]);
    const r = readFacts(reversed, []); expect(r.status).toBe("unverified"); expect(diagText(r)).toContain("rel-rev");
    const assoc = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-a" }] }, [...twoLevelRelations, relT("rel-a", "association", "ent-node", "ent-ss")]);
    expect(readFacts(assoc, []).status).toBe("unverified");
    const bare = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", nestedBy: "rel-ns" }] });
    expect(readFacts(bare, []).status).toBe("unverified");
    const orphan = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-gone", nestedBy: "rel-ns" }] });
    expect(readFacts(orphan, []).status).toBe("unverified");
  });
  it("selects among parallel relations by the carried nestedBy key and builds carrier nesting from a pivot view", () => {
    const relations = [relT("rel-1", "composition", "ent-node", "ent-ss"), relT("rel-2", "composition", "ent-node", "ent-ss")];
    const pivotView = { view: VIEW, name: VIEW, kind: "structural", nodes: [{ occurrence: "ent-node", entity: "ent-node", collapsed: true }, { occurrence: "ent-ss", entity: "ent-ss", parent: "ent-node", nestedBy: "rel-2" }], edges: [], zones: [{ zone: "zone-1", members: ["ent-ss"] }] };
    const viewDoc = withCarrierNesting(baseView() as never, pivotView as never);
    expect(viewDoc.nesting).toEqual([{ occurrence: "ent-node", collapsed: true }, { occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-2" }]);
    const c = carrier({ ...baseView(), edges: [edge("rel-2", "rel-2", "ent-node", "ent-ss")], nesting: viewDoc.nesting, zones: viewDoc.zones }, relations);
    expect(verifyCarrier(c).status).toBe("ok"); expect(factsOf(c).nesting.get(keyOf("ent-ss"))?.relation).toBe("rel-2");
    expect(acceptCarrierNesting(pivotView, JSON.parse(c.view)).status).toBe("ok");
    expect(acceptCarrierNesting({ ...pivotView, nodes: [pivotView.nodes[0], { ...pivotView.nodes[1], nestedBy: "rel-1" }] }, JSON.parse(c.view)).status).toBe("unverified");
  });
  it("keeps flat and visual-only legacy rows readable while formal rows without type or profile refuse", () => {
    const flat = carrier(baseView()); expect(verifyCarrier(flat).status).toBe("ok");
    expect(factsOf(flat).nesting.size).toBe(0);
    expect(acceptCarrierNesting({ view: VIEW, nodes: [{ occurrence: "ent-node", entity: "ent-node" }], edges: [] }, baseView()).status).toBe("ok");
    const nestedView = { ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node", nestedBy: "rel-ns" }] };
    expect(acceptCarrierNesting(nestedView, baseView()).status).toBe("unverified");
    const legacyRelations = twoLevelRelations.map(({ id, ends }) => ({ id, ends }));
    expect(readFacts(carrier(nestedView, legacyRelations as AnyDoc[]), []).status).toBe("unverified");
    const noType = twoLevelRelations.map((r) => r.id === "rel-ns" ? { id: r.id, name: r.id, profile: "archimate@2", ends: r.ends } : r);
    const noProfile = twoLevelRelations.map((r) => r.id === "rel-ns" ? { id: r.id, name: r.id, type: r.type, ends: r.ends } : r);
    expect(readFacts(carrier(nestedView, noType as AnyDoc[]), []).status).toBe("unverified"); expect(readFacts(carrier(nestedView, noProfile as AnyDoc[]), []).status).toBe("unverified");
    const visualOnly = carrier({ ...baseView(), nesting: [{ occurrence: "ent-ss", parent: "ent-node" }] }, legacyRelations as AnyDoc[]);
    expect(factsOf(visualOnly).nesting.get(keyOf("ent-ss"))).toEqual({ parentKey: keyOf("ent-node"), collapsed: false });
  });
  it("reads the three corrected nests and refuses a resealed specialization reversal", () => {
    const cases = [
      ["rel-r", "realization", "ent-node", "ent-ss", "ent-node", "ent-ss"],
      ["rel-a", "access", "ent-g1", "ent-g2", "ent-g1", "ent-g2"],
      ["rel-s", "specialization", "ent-g2", "ent-actor", "ent-actor", "ent-g2"],
    ] as const;
    for (const [id, type, src, tgt, parent, child] of cases) {
      const c = carrier({ ...baseView(), nesting: [{ occurrence: child, parent, nestedBy: id }] }, [...twoLevelRelations, relT(id, type, src, tgt)]);
      expect(factsOf(c).nesting.get(keyOf(child))).toEqual({ parentKey: keyOf(parent), relation: id, collapsed: false });
    }
    const reversed = carrier({ ...baseView(), nesting: [{ occurrence: "ent-actor", parent: "ent-g2", nestedBy: "rel-s" }] }, [...twoLevelRelations, relT("rel-s", "specialization", "ent-g2", "ent-actor")]);
    expect(readFacts(reversed, []).status).toBe("unverified");
  });
  it("refuses unknown or colliding zone members and never throws on hostile carrier input", () => {
    const badMember = carrier({ ...baseView(), zones: [{ zone: "zone-1", members: ["ent-gone"] }] });
    expect(readFacts(badMember, []).status).toBe("unverified");
    const colliding = carrier({ ...baseView(), zones: [{ zone: "ent-node", members: ["ent-ss"] }] });
    expect(readFacts(colliding, []).status).toBe("unverified");
    for (const bad of [null, undefined, 42, "x", [], {}, { viewId: 1 }]) {
      expect(() => validViewDocument(bad)).not.toThrow(); expect(validViewDocument(bad)).toBe(false);
      expect(() => acceptCarrierNesting(bad, bad)).not.toThrow(); expect(acceptCarrierNesting(bad, bad).status).toBe("unverified");
      expect(() => readFacts(bad as never, [] as never)).not.toThrow(); expect(readFacts(bad as never, [] as never).status).toBe("unverified");
    }
    expect(() => withCarrierNesting(null as never, null as never)).not.toThrow();
    expect(validViewDocument({ viewId: VIEW, nodes: ["ent-ss"], nesting: [{ occurrence: "ent-ss", collapsed: false }] })).toBe(false);
    expect(validViewDocument({ viewId: VIEW, nodes: ["ent-ss"], nesting: [{ occurrence: "ent-ss", collapsed: true }] })).toBe(true);
  });
});
