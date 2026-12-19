import { expect, it } from "vitest";
import { buildOfflineArchive, readOfflineArchive } from "../../src/studio-match/archive.js";
import {
  applyChangeSet, archiveEvolution, buildEvolutionGraph, diffReviewedStates,
  materializeReviewedState, replayEvolutionGraph, type EvolutionChange, type EvolutionGraph,
} from "../../src/studio-match/evolution.js";
import { digest, fixture, refused, zip } from "./e4-fixtures.js";
import { baseOntology, canonicalJson, evoRefused, pin, state } from "./e5-fixtures.js";

it("refuses every malformed change-set shape and replay conflict in applyChangeSet", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const e0 = s1.ontology.entities[0]!;
  const e1 = s1.ontology.entities[1]!;
  const alias = [["X", "B1"], ["Y", "P1"]] as const;
  const sWithAlias = {
    ...s1,
    inventories: [pin("X", "v1", "a"), pin("Y", "v1", "c")],
    ontology: { ...s1.ontology, aliases: [alias], linkAlignments: [[["X", "R3"], ["Y", "G7"]] as const] },
  };
  const bad = (changes: unknown) =>
    evoRefused(() => applyChangeSet(sWithAlias.ontology, changes as EvolutionChange[], sWithAlias.inventories),
      "invalid_input", "invalid_change");
  const mis = (changes: unknown) =>
    evoRefused(() => applyChangeSet(sWithAlias.ontology, changes as EvolutionChange[], sWithAlias.inventories),
      "integrity_failure", "replay_mismatch");

  bad({});
  bad([null]);
  bad([{ kind: "add", target: "unknown" }]);
  bad([
    { kind: "field_edit", target: "profile", before: "archimate@2", after: "p1" },
    { kind: "field_edit", target: "profile", before: "p1", after: "p2" },
  ]);
  bad([{ kind: "add", target: "profile", before: "a", after: "b" }]);
  bad([{ kind: "field_edit", target: "profile", before: "archimate@2", after: "archimate@2" }]);
  mis([{ kind: "field_edit", target: "profile", before: "other", after: "p2" }]);

  bad([{ kind: "field_edit", target: "entity", id: "", before: { label: "Process" }, after: { label: "X" } }]);
  bad([{ kind: "field_edit", target: "entity", id: "B1", before: null, after: { label: "X" } }]);
  bad([{ kind: "field_edit", target: "entity", id: "B1", before: {}, after: {} }]);
  bad([{ kind: "field_edit", target: "entity", id: "B1", before: { id: "B1" }, after: { id: "B2" } }]);
  bad([{ kind: "field_edit", target: "entity", id: "B1", before: { label: "Process" }, after: { label: "Process" } }]);
  bad([{ kind: "field_edit", target: "entity", id: "B1", before: { label: "Process" }, after: { type: "deliverable" } }]);
  bad([{ kind: "add", target: "entity", after: null }]);
  bad([{ kind: "add", target: "entity", after: { id: "" } }]);
  bad([{ kind: "remove", target: "entity", before: { id: "B1" }, extra: 1 }]);
  bad([{ kind: "rename", target: "class", lineageId: "l", from: "deliverable", to: "x", before: { id: "deliverable", fields: [] }, after: { id: "x", fields: [] } }]);
  bad([{ kind: "rename", target: "entity", lineageId: "l", from: "B1", to: "B1", before: e0, after: e0 }]);
  bad([{ kind: "rename", target: "entity", lineageId: "l", from: "B1", to: "B2", before: e1, after: { ...e0, id: "B2" } }]);
  bad([{ kind: "split", target: "entity", lineageId: "B1", from: "B1", to: ["B1a"], before: e0, after: [{ ...e0, id: "B1a" }] }]);
  bad([{ kind: "split", target: "entity", lineageId: "B1", from: "B1", to: ["B1b", "B1a"], before: e0, after: [{ ...e0, id: "B1b" }, { ...e0, id: "B1a" }] }]);
  bad([{ kind: "split", target: "entity", lineageId: "B1", from: "B1", to: ["", "B1a"], before: e0, after: [{ ...e0, id: "" }, { ...e0, id: "B1a" }] }]);
  bad([{ kind: "split", target: "entity", lineageId: "B1", from: "B1", to: ["B1a", "B1b"], before: e0, after: [{ ...e0, id: "B1a" }] }]);
  bad([{ kind: "merge", target: "entity", lineageId: "BM", from: ["B1"], to: "BM", before: [e0], after: { ...e0, id: "BM" } }]);
  bad([{ kind: "merge", target: "entity", lineageId: "BM", from: ["B1", "D1"], to: "BM", before: [e0], after: { ...e0, id: "BM" } }]);
  bad([{ kind: "unknown", target: "entity" }]);
  bad([{ kind: "field_edit", target: "alias", before: alias, after: alias }]);

  const r8 = s1.ontology.links[2]!;
  mis([{ kind: "field_edit", target: "entity", id: "missing", before: { label: "x" }, after: { label: "y" } }]);
  mis([{ kind: "field_edit", target: "entity", id: "B1", before: { label: "Wrong" }, after: { label: "New" } }]);
  mis([
    { kind: "remove", target: "link", before: r8 },
    { kind: "field_edit", target: "link", id: "R8", before: { grade: "Verified" }, after: { grade: "Tentative" } },
  ]);
  mis([{ kind: "add", target: "entity", after: e0 }]);
  mis([{ kind: "add", target: "entity", after: { ...e0, id: "N1" } }, { kind: "add", target: "entity", after: { ...e0, id: "N1" } }]);
  mis([{ kind: "remove", target: "link", before: { ...r8, grade: "Tentative" } }]);
  mis([{ kind: "remove", target: "link", before: r8 }, { kind: "remove", target: "link", before: r8 }]);
  mis([{ kind: "remove", target: "alias", before: [["X", "S1"], ["Y", "P1"]] }]);
  mis([{ kind: "remove", target: "alias", before: alias }, { kind: "remove", target: "alias", before: alias }]);
  mis([{ kind: "add", target: "alias", after: alias }]);
  mis([{ kind: "add", target: "alias", after: [["X", "S1"], ["Y", "P2"]] }, { kind: "add", target: "alias", after: [["X", "S1"], ["Y", "P2"]] }]);
});

it("refuses malformed graph nodes, checkpoints, edges and archive metadata mismatches", () => {
  const s1 = state("v1", baseOntology("v1", 1, "B1"));
  const s2 = state("v2", baseOntology("v1", 2, "B1"), "v1");
  const g = buildEvolutionGraph({ root: "v1", head: "v2", states: [s1, s2], transitions: [{ parent: "v1", child: "v2" }] });
  const badGraph = (patch: Record<string, unknown>) =>
    evoRefused(() => replayEvolutionGraph({ ...g, ...patch } as EvolutionGraph), "invalid_input", "invalid_graph");

  badGraph({ root: "" });
  badGraph({ nodes: [] });
  badGraph({ nodes: [{ ...g.nodes[0]!, id: "" }] });
  badGraph({ nodes: [{ ...g.nodes[0]!, hash: "bad" }] });
  badGraph({ nodes: [g.nodes[0]!, g.nodes[0]!] });
  badGraph({ checkpoints: "bad" });
  badGraph({ checkpoints: [""] });
  badGraph({ checkpoints: ["v1", "v1"] });
  badGraph({ edges: "bad" });
  badGraph({ edges: [{ ...g.edges[0]!, parent: "" }] });
  badGraph({ edges: [{ ...g.edges[0]!, changes: "bad" }] });
  badGraph({ edges: [g.edges[0]!, g.edges[0]!] });
  evoRefused(() => replayEvolutionGraph({ ...g, root: "missing" }), "integrity_failure", "unknown_node", { missing: ["missing"] });
  evoRefused(() => replayEvolutionGraph({
    ...g, edges: [{ ...g.edges[0]!, parent: "missingP", child: "missingC" }],
  }), "integrity_failure", "unknown_node", { missing: ["missingC", "missingP"] });

  const edge = diffReviewedStates(s2, s1);
  expect(edge.changes).toHaveLength(1);

  const base = fixture();
  const ms1 = materializeReviewedState({
    id: "v1", inventories: base.inventories, ontology: base.ontology,
    pairs: base.pairs, log: base.log, reviewed: base.reviewed,
  });
  const mg = buildEvolutionGraph({ root: "v1", head: "v1", states: [ms1], transitions: [] });
  const bytes = buildOfflineArchive({ ...base, evolution: archiveEvolution("cmp", mg) }, { includeEvolution: true });
  const reseal = (change: (body: ReturnType<typeof readOfflineArchive>) => void) => {
    const body = readOfflineArchive(bytes);
    change(body);
    const ent = (name: string, val: unknown) => ({ name, bytes: Buffer.from(canonicalJson(val)) });
    const entries = [ent("ontology.json", body.ontology), ent("evolution.json", body.evolution)];
    const { archiveDigest: _p, ...u } = body.manifest;
    u.members = entries.map(({ name, bytes: b }) => ({ name: name as "ontology.json" | "evolution.json", sha256: digest(b) }));
    return zip([ent("manifest.json", { ...u, archiveDigest: digest(canonicalJson(u)) }), ...entries]);
  };
  evoRefused(() => readOfflineArchive(reseal(b => {
    (b.evolution!.graph!.nodes[0] as { decisionDigest: string }).decisionDigest = "1".repeat(64);
  })), "integrity_failure", "state_mismatch", { node: "v1" });
  evoRefused(() => readOfflineArchive(reseal(b => {
    (b.evolution!.snapshots as unknown[]).push({ id: "v9", digest: "1".repeat(64) });
  })), "integrity_failure", "snapshot_mismatch", { conflicts: ["v9"] });
  refused(() => readOfflineArchive(reseal(b => {
    (b.evolution!.graph as unknown as { root: string }).root = "";
  })), "integrity_failure", "invalid_archived_content");
  refused(() => materializeReviewedState({
    id: "/etc/passwd", inventories: base.inventories, ontology: base.ontology,
    pairs: base.pairs, log: base.log, reviewed: base.reviewed,
  }), "invalid_input", "invalid_payload");
});
