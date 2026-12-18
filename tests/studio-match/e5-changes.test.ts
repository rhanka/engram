import { expect, it } from "vitest";
import type { ArchivedOntology } from "../../src/studio-match/archive.js";
import { applyChangeSet, diffReviewedStates } from "../../src/studio-match/evolution.js";
import { baseOntology, canonicalJson, hashJson, pin, state } from "./e5-fixtures.js";

it("detects field-only edits without changing identity and represents a retarget as one link edit", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const v2Base = baseOntology("v1", 2, "B1");
  const v2Ont: ArchivedOntology = {
    ...v2Base,
    entities: [{ ...v2Base.entities[0]!, label: "Process v2" }, ...v2Base.entities.slice(1)],
    links: [{
      ...v2Base.links[0]!,
      ends: [{ role: "source", entity: "D1" }, { role: "target", entity: "S1" }],
      qualifiers: { priority: true }, grade: "Verified",
    }, ...v2Base.links.slice(1)],
  };
  const s2 = state("v2", v2Ont, "v1");
  const edge = diffReviewedStates(s1, s2);
  expect([edge.parent, edge.child, edge.parentHash, edge.childHash]).toEqual([
    "v1", "v2", hashJson(s1.ontology), hashJson(s2.ontology),
  ]);
  expect(edge.changes).toEqual([
    {
      kind: "field_edit", target: "entity", id: "B1",
      before: { fields: { tier: 1 }, label: "Process" },
      after: { fields: { tier: 2 }, label: "Process v2" },
    },
    {
      kind: "field_edit", target: "link", id: "R2",
      before: {
        ends: [{ role: "source", entity: "D1" }, { role: "target", entity: "B1" }],
        grade: "Tentative", qualifiers: { priority: false },
      },
      after: {
        ends: [{ role: "source", entity: "D1" }, { role: "target", entity: "S1" }],
        grade: "Verified", qualifiers: { priority: true },
      },
    },
  ]);
  const replayed = applyChangeSet(s1.ontology, edge.changes, s2.inventories);
  expect(canonicalJson(replayed)).toBe(canonicalJson(s2.ontology));
});

it("computes renames by lineage, splits (one->many) and merges (many->one) with full provenance", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B0"));
  const s2Ont = baseOntology("v1", 1, "B1");
  const s2 = state("v2", s2Ont, "v1");
  const renameEdge = diffReviewedStates(s1, s2, {
    parentLineage: { entities: { B0: "lin-B" } },
    childLineage: { entities: { B1: "lin-B" } },
  });
  expect(renameEdge.changes[0]).toEqual({
    kind: "rename", target: "entity", lineageId: "lin-B", from: "B0", to: "B1",
    before: s1.ontology.entities[0], after: s2.ontology.entities[0],
  });
  expect(canonicalJson(applyChangeSet(s1.ontology, renameEdge.changes, s2.inventories)))
    .toBe(canonicalJson(s2.ontology));

  const splitOnt = {
    ...s2Ont,
    entities: [
      { id: "B1a", type: "business-process", label: "Part A", fields: { tier: 1 } },
      { id: "B1b", type: "business-process", label: "Part B", fields: { tier: 2 } },
      s2Ont.entities[1]!, s2Ont.entities[2]!,
    ],
    links: [
      { ...s2Ont.links[0]!, ends: [{ role: "source", entity: "D1" }, { role: "target", entity: "B1a" }] },
      { ...s2Ont.links[1]!, ends: [{ role: "source", entity: "B1a" }, { role: "target", entity: "S1" }] },
      { ...s2Ont.links[2]!, ends: [{ role: "source", entity: "B1b" }, { role: "target", entity: "S1" }] },
    ],
  };
  const s3 = state("v3", splitOnt, "v1");
  const splitEdge = diffReviewedStates(s2, s3, {
    splits: [{ target: "entity", from: "B1", to: ["B1b", "B1a"] }],
  });
  expect(splitEdge.changes[0]).toEqual({
    kind: "split", target: "entity", lineageId: "B1", from: "B1", to: ["B1a", "B1b"],
    before: s2.ontology.entities[0], after: [splitOnt.entities[0], splitOnt.entities[1]],
  });
  expect(canonicalJson(applyChangeSet(s2.ontology, splitEdge.changes, s3.inventories)))
    .toBe(canonicalJson(s3.ontology));

  const mergedOnt = {
    ...s2Ont,
    entities: [
      { id: "BM", type: "business-process", label: "Merged", fields: { tier: 3 } },
      s2Ont.entities[1]!, s2Ont.entities[2]!,
    ],
    links: [
      { ...s2Ont.links[0]!, ends: [{ role: "source", entity: "D1" }, { role: "target", entity: "BM" }] },
      { ...s2Ont.links[1]!, ends: [{ role: "source", entity: "BM" }, { role: "target", entity: "S1" }] },
      { ...s2Ont.links[2]!, ends: [{ role: "source", entity: "BM" }, { role: "target", entity: "S1" }] },
    ],
  };
  const s4 = state("v4", mergedOnt, "v1");
  const mergeEdge = diffReviewedStates(s3, s4, {
    merges: [{ target: "entity", from: ["B1b", "B1a"], to: "BM" }],
  });
  expect(mergeEdge.changes[0]).toEqual({
    kind: "merge", target: "entity", lineageId: "BM", from: ["B1a", "B1b"], to: "BM",
    before: [splitOnt.entities[0], splitOnt.entities[1]], after: mergedOnt.entities[0],
  });
  expect(canonicalJson(applyChangeSet(s3.ontology, mergeEdge.changes, s4.inventories)))
    .toBe(canonicalJson(s4.ontology));
});

it("handles schema, alias, link alignment, add/remove and lineage-inferred splits and merges", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const s2Ont: ArchivedOntology = {
    ...baseOntology("v1", 1, "B1"),
    profile: "archimate@3",
    classes: [
      { id: "business-process", fields: ["owner", "tier"] },
      { id: "business-service", fields: [] },
      { id: "capability", fields: [] },
    ],
    predicates: [
      { id: "realization", fields: ["note", "priority"], roles: ["source", "target"] },
      { id: "serving", fields: [], roles: ["source", "target"] },
    ],
    entities: [
      { id: "B1", type: "business-process", label: "Process", fields: { owner: "ops", tier: 1 } },
      { id: "C1", type: "capability", label: "Cap", fields: {} },
      { id: "S1", type: "business-service", label: "Service", fields: {} },
    ],
    links: [
      { ...s1.ontology.links[1]!, id: "R3a" },
      { ...s1.ontology.links[1]!, id: "R3b", qualifiers: { priority: false } },
      {
        id: "R9", type: "serving", ends: [{ role: "source", entity: "S1" }, { role: "target", entity: "C1" }],
        qualifiers: {}, grade: null, evidence: [],
      },
    ],
    aliases: [[["X", "B1"], ["Y", "P1"]] as const],
    linkAlignments: [[["X", "R3a"], ["Y", "G7"]] as const],
  };
  const s2 = { ...state("v2", s2Ont, "v1"), inventories: [pin("X", "v1", "a"), pin("Y", "v1", "c")] };
  const edge = diffReviewedStates(s1, s2, {
    parentLineage: { links: { R3: "lin-R3" } },
    childLineage: { links: { R3a: "lin-R3", R3b: "lin-R3" } },
  });
  expect(edge.changes.map(c => `${c.target}:${c.kind}`)).toEqual([
    "profile:field_edit", "class:field_edit", "class:remove", "class:add",
    "predicate:field_edit", "predicate:add", "entity:field_edit", "entity:remove", "entity:add",
    "link:split", "link:remove", "link:remove", "link:add", "alias:add", "link_alignment:add",
  ]);
  expect(canonicalJson(applyChangeSet(s1.ontology, edge.changes, s2.inventories)))
    .toBe(canonicalJson(s2.ontology));
});
