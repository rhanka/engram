import { describe, expect, it } from "vitest";
import { downgradePivotDocument as canonicalDowngrade, validatePivotDocument } from "../../src/diagram-pivot/contract.js";
import type { PivotDocument } from "../../src/diagram-pivot/contract.js";
import { PIVOT_FORMAT_0_2_0 } from "../../src/diagram-pivot/contract-fields.js";
import { checkNesting } from "../../src/diagram-pivot/nesting-check.js";
import * as nestingCheckModule from "../../src/diagram-pivot/nesting-check.js";
import { NESTING_RELATION_RULES, nestingRuleFor } from "../../src/diagram-pivot/nesting-codes.js";
type AnyDoc = Record<string, any>;
const el = (entity: string, type: string, profile = "archimate@2"): AnyDoc => ({ entity, profile, type, name: entity, attributes: {}, parts: [] });
const rel = (relation: string, type: string, src: string, tgt: string): AnyDoc => ({ relation, profile: "archimate@2", type, attributes: {}, ends: [{ role: "source", entity: src }, { role: "target", entity: tgt }] });
const nd = (occurrence: string, entity: string, extra: AnyDoc = {}): AnyDoc => ({ occurrence, entity, ...extra });
const vw = (view: string, nodes: AnyDoc[], edges: AnyDoc[] = []): AnyDoc => ({ view, name: view, kind: "structural", nodes, edges });
const doc = (views: AnyDoc[], relations: AnyDoc[], elements: AnyDoc[]): PivotDocument => ({ format: PIVOT_FORMAT_0_2_0, source: { entry: "e", fingerprint: "f", documentId: "d", revision: "1", references: [] }, profiles: [{ id: "archimate@2", pin: "archimate-3.2" }], elements, relations, views, digests: { document: "1".repeat(64), projection: {} } }) as PivotDocument;
const codesOf = (r: { status: string; diagnostics?: readonly { code: string }[] }): string[] => (r.status === "refused" ? (r.diagnostics ?? []).map((d) => d.code) : []);
const els = [el("ent-node", "node"), el("ent-ss", "system-software")];
const rels = [rel("rel-1", "composition", "ent-node", "ent-ss")];
const nestedNode = nd("occ-s", "ent-ss", { parent: "occ-n", nestedBy: "rel-1" });
describe("r1 contract review witnesses", () => {
  it("r1_swapped_drawn_edge_ends_refused", () => {
    const swapped = { occurrence: "occ-e1", relation: "rel-1", ends: [{ role: "source", occurrence: "occ-s" }, { role: "target", occurrence: "occ-n" }] };
    const d = doc([vw("view-main", [nd("occ-n", "ent-node"), nestedNode], [swapped])], rels, els);
    expect(codesOf(checkNesting(d))).toContain("codec-nesting-invalid-relation");
    expect(codesOf(validatePivotDocument(d))).toContain("codec-nesting-invalid-relation");
    const reorderedEnds = { occurrence: "occ-e1", relation: "rel-1", ends: [{ role: "target", occurrence: "occ-s" }, { role: "source", occurrence: "occ-n" }] };
    expect(checkNesting(doc([vw("view-main", [nd("occ-n", "ent-node"), nestedNode], [reorderedEnds])], rels, els)).status).toBe("ok");
    const good = { occurrence: "occ-e1", relation: "rel-1", ends: [{ role: "source", occurrence: "occ-n" }, { role: "target", occurrence: "occ-s" }] };
    expect(checkNesting(doc([vw("view-main", [nd("occ-n", "ent-node"), nestedNode], [good])], rels, els)).status).toBe("ok");
  });
  it("r1_repeated_pairs_each_with_own_correct_edge_admitted", () => {
    const nodes = [nd("occ-n1", "ent-node"), nd("occ-n2", "ent-node"), nd("occ-s1", "ent-ss", { parent: "occ-n1", nestedBy: "rel-1" }), nd("occ-s2", "ent-ss", { parent: "occ-n2", nestedBy: "rel-1" })];
    const edges = [
      { occurrence: "occ-e1", relation: "rel-1", ends: [{ role: "source", occurrence: "occ-n1" }, { role: "target", occurrence: "occ-s1" }] },
      { occurrence: "occ-e2", relation: "rel-1", ends: [{ role: "source", occurrence: "occ-n2" }, { role: "target", occurrence: "occ-s2" }] },
    ];
    const d = doc([vw("view-main", nodes, edges)], rels, els);
    expect(validatePivotDocument(d).status).toBe("ok"); expect(checkNesting(d).status).toBe("ok");
  });
  it("r1_grouping_composition_admitted_subject_to_matrix", () => {
    const gEls = [el("ent-g", "grouping"), el("ent-actor", "business-actor")];
    const composition = doc([vw("view-main", [nd("occ-g", "ent-g"), nd("occ-a", "ent-actor", { parent: "occ-g", nestedBy: "rel-1" })])], [rel("rel-1", "composition", "ent-g", "ent-actor")], gEls);
    expect(checkNesting(composition).status).toBe("ok"); expect(validatePivotDocument(composition).status).toBe("ok");
    const aggregation = doc([vw("view-main", [nd("occ-g", "ent-g"), nd("occ-a", "ent-actor", { parent: "occ-g", nestedBy: "rel-1" })])], [rel("rel-1", "aggregation", "ent-g", "ent-actor")], gEls);
    expect(validatePivotDocument(aggregation).status).toBe("ok");
  });
  it("r1_visual_parent_cycle_without_nestedBy_refused", () => {
    const boxEls = [el("ent-1", "box", "neutral@1"), el("ent-2", "box", "neutral@1")];
    const cycle = doc([vw("view-main", [nd("occ-1", "ent-1", { parent: "occ-2" }), nd("occ-2", "ent-2", { parent: "occ-1" })])], [], boxEls);
    expect(codesOf(validatePivotDocument(cycle))).toContain("codec-nesting-invalid-tree");
    expect(codesOf(checkNesting(cycle))).toContain("codec-nesting-invalid-tree");
    const selfCycle = doc([vw("view-main", [nd("occ-1", "ent-1", { parent: "occ-1" })])], [], boxEls);
    expect(codesOf(checkNesting(selfCycle))).toContain("codec-nesting-invalid-tree");
  });
  it("r1_second_downgrade_implementation_removed_canonical_refuses_authored_geometry", () => {
    expect((nestingCheckModule as AnyDoc).downgradePivotDocument).toBeUndefined();
    const authored = structuredClone(doc([vw("view-main", [nd("occ-n", "ent-node"), nd("occ-s", "ent-ss")])], rels, els)) as AnyDoc;
    authored.geometry = [{ view: "view-main", frame: "engram-scene-px/1", origin: "preserved", digest: "3".repeat(64), boxes: { "occ-n": { x: 0, y: 0, width: 10, height: 10 } }, routes: {}, labels: { "occ-n": { x: 0, y: 0, width: 10, height: 10 } }, provenance: { "occ-n": "author" } }];
    expect(validatePivotDocument(authored).status).toBe("ok");
    const down = canonicalDowngrade(authored);
    expect(codesOf(down)).toContain("codec-pivot-downgrade-loss");
    if (down.status === "refused") expect(down.diagnostics.map((d) => d.path)).toContain("geometry[0].labels.occ-n");
  });
  it("r1_nesting_relation_rules_frozen_per_rule", () => {
    const rule = nestingRuleFor("composition")!; const copy = { ...rule };
    expect(Reflect.set(rule, "containerEnd", 1)).toBe(false); expect(rule.containerEnd).toBe(copy.containerEnd);
    for (const row of NESTING_RELATION_RULES) expect(Object.isFrozen(row)).toBe(true);
    const spec = doc([vw("view-main", [nd("occ-1", "ent-c1", { parent: "occ-2", nestedBy: "rel-1" }), nd("occ-2", "ent-c2")])], [rel("rel-1", "specialization", "ent-c1", "ent-c2")], [el("ent-c1", "application-component"), el("ent-c2", "application-component")]);
    expect(validatePivotDocument(spec).status).toBe("ok");
  });
});
