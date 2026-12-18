import { expect, it } from "vitest";
import { buildOfflineArchive, readOfflineArchive } from "../../src/studio-match/archive.js";
import {
  archiveEvolution, buildEvolutionGraph, diffReviewedStates, materializeReviewedState, replayEvolutionGraph,
  type EvolutionGraph,
} from "../../src/studio-match/evolution.js";
import { digest, fixture, zip } from "./e4-fixtures.js";
import { baseOntology, canonicalJson, evoRefused, pin, state } from "./e5-fixtures.js";

function renameGraph() {
  const a = baseOntology("v1");
  const b = {
    ...baseOntology("v2"),
    entities: baseOntology("v2").entities.map(e => e.id === "D1" ? { ...e, id: "D9" } : e),
    links: baseOntology("v2").links.map(l => ({ ...l, ends: l.ends.map(x => x.entity === "D1" ? { ...x, entity: "D9" } : x) })),
  };
  return buildEvolutionGraph({
    root: "v1", head: "v2", states: [state("v1", a), state("v2", b)],
    transitions: [{ parent: "v1", child: "v2", hints: { parentLineage: { entities: { D1: "L" } }, childLineage: { entities: { D9: "L" } } } }],
  });
}

it("MAJOR-1: refuses rewritten rename, forged lineageId, and forged split/merge groupings", () => {
  const g = renameGraph();
  const mis = JSON.parse(JSON.stringify(g)) as EvolutionGraph;
  const ch = mis.edges[0]!.changes;
  const ren = ch.find(c => c.kind === "rename" && c.target === "entity")! as Extract<typeof ch[number], { kind: "rename"; target: "entity" }>;
  (mis.edges[0] as unknown as { changes: unknown[] }).changes = ch.filter(c => c !== ren)
    .concat([{ kind: "remove", target: "entity", before: ren.before }, { kind: "add", target: "entity", after: ren.after }]);
  evoRefused(() => replayEvolutionGraph(mis), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });

  const forgedLin = JSON.parse(JSON.stringify(g)) as EvolutionGraph;
  (forgedLin.edges[0]!.changes.find(c => c.kind === "rename") as { lineageId: string }).lineageId = "FORGED";
  evoRefused(() => replayEvolutionGraph(forgedLin), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });
  const forgedNoHints = JSON.parse(JSON.stringify(forgedLin)) as Record<string, unknown>;
  delete ((forgedNoHints.edges as Record<string, unknown>[])[0]!).hints;
  evoRefused(() => replayEvolutionGraph(forgedNoHints as unknown as EvolutionGraph), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });

  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const s2Ont = {
    ...baseOntology("v1", 1, "B1"),
    entities: [
      { id: "B1a", type: "business-process", label: "A", fields: { tier: 1 } },
      { id: "B1b", type: "business-process", label: "B", fields: { tier: 2 } },
      s1.ontology.entities[1]!, s1.ontology.entities[2]!,
    ],
    links: [
      { ...s1.ontology.links[0]!, ends: [{ role: "source", entity: "D1" }, { role: "target", entity: "B1a" }] },
      { ...s1.ontology.links[1]!, ends: [{ role: "source", entity: "B1a" }, { role: "target", entity: "S1" }] },
      { ...s1.ontology.links[2]!, ends: [{ role: "source", entity: "B1b" }, { role: "target", entity: "S1" }] },
    ],
  };
  const s2 = state("v2", s2Ont, "v1");
  const splitG = buildEvolutionGraph({
    root: "v1", head: "v2", states: [s1, s2],
    transitions: [{ parent: "v1", child: "v2", hints: { splits: [{ target: "entity", from: "B1", to: ["B1a", "B1b"] }] } }],
  });
  const unsplit = JSON.parse(JSON.stringify(splitG)) as EvolutionGraph;
  const sp = unsplit.edges[0]!.changes.find(c => c.kind === "split")! as Extract<typeof ch[number], { kind: "split"; target: "entity" }>;
  (unsplit.edges[0] as unknown as { changes: unknown[] }).changes = unsplit.edges[0]!.changes.filter(c => c !== sp)
    .concat([{ kind: "remove", target: "entity", before: sp.before }, ...sp.after.map(after => ({ kind: "add" as const, target: "entity" as const, after }))]);
  evoRefused(() => replayEvolutionGraph(unsplit), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });

  const plainG = buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "v1", child: "v2" }] });
  const forgedSplit = JSON.parse(JSON.stringify(plainG)) as EvolutionGraph;
  (forgedSplit.edges[0] as { changes: typeof splitG.edges[0]["changes"] }).changes = splitG.edges[0]!.changes;
  evoRefused(() => replayEvolutionGraph(forgedSplit), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });

  const mergePlain = buildEvolutionGraph({ root: "v2", head: "v1", states: [s2, s1], transitions: [{ parent: "v2", child: "v1" }] });
  const mergeReal = buildEvolutionGraph({
    root: "v2", head: "v1", states: [s2, s1],
    transitions: [{ parent: "v2", child: "v1", hints: { merges: [{ target: "entity", from: ["B1a", "B1b"], to: "B1" }] } }],
  });
  const forgedMerge = JSON.parse(JSON.stringify(mergePlain)) as EvolutionGraph;
  (forgedMerge.edges[0] as { changes: typeof mergeReal.edges[0]["changes"] }).changes = mergeReal.edges[0]!.changes;
  evoRefused(() => replayEvolutionGraph(forgedMerge), "integrity_failure", "change_set_mismatch", { edge: ["v2", "v1"] });
  evoRefused(() => replayEvolutionGraph({ ...plainG, edges: [{ ...plainG.edges[0]!, hints: {} }] }),
    "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });
});

it("MAJOR-2: refuses forged middle-node decisionDigest, forged inventory, and off-path checkpoints", () => {
  const a = baseOntology("v1"), bb = baseOntology("v2"), c = { ...baseOntology("v3"), profile: "archimate@3" };
  const g3 = buildEvolutionGraph({
    root: "v1", head: "v3", states: [state("v1", a), state("v2", bb), state("v3", c)],
    transitions: [{ parent: "v1", child: "v2" }, { parent: "v2", child: "v3" }],
  });
  const badDec = JSON.parse(JSON.stringify(g3)) as EvolutionGraph;
  (badDec.nodes.find(n => n.id === "v2") as { decisionDigest: string }).decisionDigest = "f".repeat(64);
  evoRefused(() => replayEvolutionGraph(badDec), "integrity_failure", "node_digest_mismatch", { edge: ["v1", "v2"], node: "v2" });
  const badRootDec = JSON.parse(JSON.stringify(g3)) as EvolutionGraph;
  (badRootDec.nodes.find(n => n.id === "v1") as { decisionDigest: string }).decisionDigest = "f".repeat(64);
  evoRefused(() => replayEvolutionGraph(badRootDec), "integrity_failure", "node_digest_mismatch", { edge: ["v1", "v2"], node: "v1" });

  const badInv = JSON.parse(JSON.stringify(g3)) as EvolutionGraph;
  (badInv.nodes.find(n => n.id === "v2") as unknown as { inventories: unknown[] }).inventories.push(pin("Z", "v1", "e"));
  evoRefused(() => replayEvolutionGraph(badInv), "integrity_failure", "node_digest_mismatch", { edge: ["v1", "v2"], node: "v2" });

  const side = { ...baseOntology("v1"), profile: "archimate@side" };
  const sideInput = {
    root: "v1", head: "v3", states: [state("v1", a), state("v2", bb), state("v3", c), state("vSide", side, "v1")],
    transitions: [{ parent: "v1", child: "v2" }, { parent: "v2", child: "v3" }, { parent: "v1", child: "vSide" }],
  };
  evoRefused(() => buildEvolutionGraph({ ...sideInput, checkpoints: ["v1", "vSide", "v3"] }),
    "integrity_failure", "off_path_checkpoint", { conflicts: ["vSide"] });
  const withSide = buildEvolutionGraph({ ...sideInput, checkpoints: ["v1", "v2", "v3"] });
  expect(replayEvolutionGraph(withSide).head.profile).toBe("archimate@3");
  evoRefused(() => replayEvolutionGraph({ ...withSide, checkpoints: ["v1", "vSide", "v3"] }),
    "integrity_failure", "off_path_checkpoint", { conflicts: ["vSide"] });
});

it("MINOR-3: refuses unsorted evidence in add.after in standalone replay and re-sealed archives", () => {
  const base = fixture();
  const [rel] = base.ontology.links;
  const evA = { ...rel!.evidence[0]!, id: "ev-a" }, evB = { ...rel!.evidence[0]!, id: "ev-b", locator: "sheet:B2" };
  const v1Ont = { ...base.ontology, links: [] }, v2Ont = { ...base.ontology, links: [{ ...rel!, evidence: [evA, evB] }] };
  const s1 = materializeReviewedState({ id: "v1", inventories: base.inventories, ontology: v1Ont, pairs: base.pairs, log: base.log, reviewed: base.reviewed });
  const s2 = materializeReviewedState({ id: "v2", inventories: base.inventories, ontology: v2Ont, pairs: base.pairs, log: base.log, reviewed: base.reviewed });
  const g = buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "v1", child: "v2" }] });

  const unsorted = JSON.parse(JSON.stringify(g)) as EvolutionGraph;
  (unsorted.edges[0]!.changes.find(c => c.kind === "add" && c.target === "link") as unknown as { after: { evidence: unknown[] } }).after.evidence.reverse();
  evoRefused(() => replayEvolutionGraph(unsorted), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });

  const bytes = buildOfflineArchive({ ...base, ontology: v2Ont, evolution: archiveEvolution("cmp", g) }, { includeEvolution: true });
  const body = readOfflineArchive(bytes);
  (body.evolution!.graph!.edges[0]!.changes.find(c => c.kind === "add" && c.target === "link") as unknown as { after: { evidence: unknown[] } }).after.evidence.reverse();
  const ent = (name: string, val: unknown) => ({ name, bytes: Buffer.from(canonicalJson(val)) });
  const entries = [ent("ontology.json", body.ontology), ent("evolution.json", body.evolution)];
  const { archiveDigest: _p, ...u } = body.manifest;
  u.members = entries.map(({ name, bytes: b }) => ({ name: name as "ontology.json" | "evolution.json", sha256: digest(b) }));
  const resealed = zip([ent("manifest.json", { ...u, archiveDigest: digest(canonicalJson(u)) }), ...entries]);
  evoRefused(() => readOfflineArchive(resealed), "integrity_failure", "change_set_mismatch", { edge: ["v1", "v2"] });
});

it("MINOR-4: namespaces implicit fallback keys so entity id A never collides with lineage A", () => {
  const mk = (ids: string[]) => ({
    profile: "p@1", classes: [{ id: "c", fields: [] }], predicates: [], links: [], aliases: [], linkAlignments: [],
    entities: ids.map(id => ({ id, type: "c", label: id, fields: {} })),
  });
  const p = state("v1", mk(["A", "B"]), "v1"), cRenamed = state("v2", mk(["A", "B2"]), "v1");
  const hints = { parentLineage: { entities: { B: "A" } }, childLineage: { entities: { B2: "A" } } };
  expect(diffReviewedStates(p, cRenamed, hints).changes).toEqual([{
    kind: "rename", target: "entity", lineageId: "A", from: "B", to: "B2",
    before: p.ontology.entities[1], after: cRenamed.ontology.entities[1],
  }]);
  expect(diffReviewedStates(p, state("v2", mk(["A"]), "v1"), { parentLineage: { entities: { B: "A" } } }).changes)
    .toEqual([{ kind: "remove", target: "entity", before: p.ontology.entities[1] }]);
  const g = buildEvolutionGraph({ root: "v1", head: "v2", states: [p, cRenamed], transitions: [{ parent: "v1", child: "v2", hints }] });
  expect(canonicalJson(replayEvolutionGraph(g).head)).toBe(canonicalJson(cRenamed.ontology));
});
