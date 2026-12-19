import { expect, it } from "vitest";
import { buildOfflineArchive, readOfflineArchive, type ArchiveInput } from "../../src/studio-match/archive.js";
import {
  archiveEvolution, buildEvolutionGraph, materializeReviewedState, nodeDigest, replayEvolutionGraph,
} from "../../src/studio-match/evolution.js";
import { replayReview } from "../../src/studio-match/review.js";
import { digest, emptyLogDigest, fixture, members, refused, zip } from "./e4-fixtures.js";
import { canonicalJson, evoRefused } from "./e5-fixtures.js";

function evolutionArchiveInput(): ArchiveInput {
  const base = fixture();
  const v1State = materializeReviewedState({
    id: "v1", inventories: base.inventories, ontology: base.ontology,
    pairs: base.pairs, log: base.log, reviewed: base.reviewed,
  });
  const v2Ontology = {
    ...base.ontology,
    entities: [
      base.ontology.entities[0]!,
      { ...base.ontology.entities[1]!, fields: { tier: 2 } },
    ],
  };
  const v2State = materializeReviewedState({
    id: "v2", inventories: base.inventories, ontology: v2Ontology,
    pairs: base.pairs, log: base.log, reviewed: base.reviewed,
  });
  const graph = buildEvolutionGraph({
    root: "v1", head: "v2", states: [v1State, v2State], transitions: [{ parent: "v1", child: "v2" }],
  });
  return { ...base, ontology: v2Ontology, evolution: archiveEvolution("demo-evolution", graph) };
}

function reseal(bytes: Uint8Array, change: (body: ReturnType<typeof readOfflineArchive>) => void) {
  const body = readOfflineArchive(bytes);
  change(body);
  const entry = (name: string, value: unknown) => ({ name, bytes: Buffer.from(canonicalJson(value)) });
  const entries = [entry("ontology.json", body.ontology)];
  if (body.evolution) entries.push(entry("evolution.json", body.evolution));
  const { archiveDigest: _prev, ...unsigned } = body.manifest;
  unsigned.members = entries.map(({ name, bytes: b }) => ({
    name: name as "ontology.json" | "evolution.json", sha256: digest(b),
  }));
  return zip([entry("manifest.json", { ...unsigned, archiveDigest: digest(canonicalJson(unsigned)) }), ...entries]);
}

it("omits evolution by default leaving every other member byte-identical, and replays head on opt-in", () => {
  const input = evolutionArchiveInput();
  const plainBytes = buildOfflineArchive(input);
  const withoutEvoField = buildOfflineArchive({ ...input, evolution: undefined });
  expect(Buffer.from(plainBytes)).toEqual(Buffer.from(withoutEvoField));
  expect(members(plainBytes).map(m => m.name)).toEqual(["manifest.json", "ontology.json"]);

  const withEvoBytes = buildOfflineArchive(input, { includeEvolution: true });
  const evoMembers = members(withEvoBytes);
  expect(evoMembers.map(m => m.name)).toEqual(["manifest.json", "ontology.json", "evolution.json"]);
  expect(Buffer.from(evoMembers[1]!.bytes)).toEqual(Buffer.from(members(plainBytes)[1]!.bytes));

  const reopened = readOfflineArchive(withEvoBytes, digest(withEvoBytes));
  expect(reopened.evolution?.graph).toBeDefined();
  const replayed = replayEvolutionGraph(reopened.evolution!.graph!);
  expect(Buffer.from(canonicalJson(replayed.head))).toEqual(Buffer.from(evoMembers[1]!.bytes));
  expect(replayed.headHash).toBe(reopened.manifest.members[0]!.sha256);
});

it("refuses tampered evolution graphs inside re-sealed archives with closed codes", () => {
  const bytes = buildOfflineArchive(evolutionArchiveInput(), { includeEvolution: true });
  const bad = "0".repeat(64);
  const tamperEvo = (fn: (body: ReturnType<typeof readOfflineArchive>) => void) => () =>
    readOfflineArchive(reseal(bytes, fn));

  evoRefused(tamperEvo(b => {
    const e = b.evolution!.graph!.edges[0]!;
    (b.evolution!.graph!.edges as unknown[])[0] = { ...e, parentHash: bad };
  }), "integrity_failure", "wrong_parent_hash");

  evoRefused(tamperEvo(b => {
    const e = b.evolution!.graph!.edges[0]!;
    (b.evolution!.graph!.edges as unknown[])[0] = { ...e, childHash: bad };
  }), "integrity_failure", "wrong_child_hash");

  evoRefused(tamperEvo(b => {
    const e = b.evolution!.graph!.edges[0]!;
    (b.evolution!.graph!.edges as unknown[])[0] = { ...e, changes: [] };
  }), "integrity_failure", "replay_mismatch");

  evoRefused(tamperEvo(b => {
    const g = b.evolution!.graph!;
    (g.edges as unknown[]).push({
      parent: "v2", child: "v1", parentHash: g.nodes[1]!.hash, childHash: g.nodes[0]!.hash,
      parentDigest: nodeDigest(g.nodes[1]!), childDigest: nodeDigest(g.nodes[0]!), changes: [],
    });
  }), "integrity_failure", "cycle_detected");

  evoRefused(tamperEvo(b => {
    b.ontology.entities[0]!.label = "Drifted";
  }), "integrity_failure", "state_mismatch");

  evoRefused(tamperEvo(b => {
    (b.evolution!.snapshots as unknown[])[0] = { id: "v1", digest: bad };
  }), "integrity_failure", "snapshot_mismatch");

  evoRefused(tamperEvo(b => {
    (b.evolution!.graph as { schema: string }).schema = "studio.evolution-graph/9";
  }), "unsupported_version", "unsupported_schema");

  refused(tamperEvo(b => {
    (b.evolution!.graph as unknown as { nodes: unknown[] }).nodes.reverse();
  }), "integrity_failure", "invalid_archived_content");
});

it("refuses mismatched head state or bad evolution graph at build time", () => {
  const input = evolutionArchiveInput();
  const drifted = {
    ...input,
    ontology: { ...input.ontology, entities: [input.ontology.entities[0]!, { ...input.ontology.entities[1]!, label: "Other" }] },
  };
  evoRefused(() => buildOfflineArchive(drifted, { includeEvolution: true }), "integrity_failure", "state_mismatch");
  const badReview = { ...input.reviewed, decisionDigest: "f".repeat(64) };
  refused(() => materializeReviewedState({
    id: "v1", inventories: input.inventories, ontology: input.ontology,
    pairs: [], log: [], reviewed: badReview,
  }), "invalid_input", "invalid_review_binding");
  expect(replayReview([], []).decisionDigest).toBe(emptyLogDigest);
});
