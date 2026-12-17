import { describe, expect, it } from "vitest";
import { createLinkedEvidence, type EntryPin, type WalkSource } from "../src/linked.js";
import {
  buildAssertionIndex, buildLexicalShard, parseKey, resolveClosure, sha256Hex,
} from "../src/linked-node.js";
import fixture from "./fixtures/linked/three-graphs.json";

const source = "engram:example-catalog/ALPHA/record/seed";
const target = "engram:example-catalog/BETA/record/sprout";
const owner = "engram:example-catalog/GAMMA/entry/";
const snapshot = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const gamma = {
  namespace: "example-catalog", kind: "catalog", verificationMethod: "sha256-canonical-json",
  pin: { id: "GAMMA", version: "1.0.0", contentDigest: "a4890796003a28ad1f7bdaee9963386c67676a3aa8e0d7723d5f69f1a7f6c11e" },
};

// With one lexical seed the two-vertex walk gives b(0)=0, b(t+1)=.34+.17b(t).
const expected = {
  schema: "engram_linked_evidence_v1", snapshot, answer: null, complete: true, reasons: [], warnings: [],
  seeds: [{ nodeId: source, fusedRank: 1, fusedScore: 0.01639344262295082, bm25Score: undefined,
    destinationKeys: ["view/engram:example-catalog/ALPHA/record/seed"] }],
  direct: [], reason: undefined,
  neighborhood: [{ key: target, distance: 1, seedRank: 1, score: 0.4096385056387013 }],
  paths: [{ key: target, seedRank: 1, score: 0.4096385056387013, steps: [{
    reached: target, traversed: "out", ownerPin: gamma,
    assertion: { key: "engram:example-catalog/GAMMA/assertion/growth", owner, source, target,
      predicate: "develops_into", status: "confirmed", evidence: "observation-1" },
  }] }],
  provenance: {
    snapshot, roots: ["engram:example-catalog/ALPHA/entry/", "engram:example-catalog/BETA/entry/", owner],
    overlays: [], pins: [
      { namespace: "example-catalog", kind: "catalog", verificationMethod: "sha256-canonical-json",
        pin: { id: "ALPHA", version: "1.0.0", contentDigest: "3ec5488ff44008629d45630d4c4b38f38dd6a31ac226b871158446c2192bf1a0" } },
      { namespace: "example-catalog", kind: "catalog", verificationMethod: "sha256-canonical-json",
        pin: { id: "BETA", version: "1.0.0", contentDigest: "5a7dddd4119e6eef2c5e2c91391d7a3321e63e606593ce0f2867fc2ca9feb436" } },
      gamma,
    ],
  },
  ranking: {
    hops: 2, seeds: 8, nodes: 250, edges: 1000, entries: 16, direction: "both",
    statuses: ["confirmed", "partial", "interpreted", "historical"], predicates: undefined,
    view: "factual", candidates: 128, k: 60, neighbors: 20, paths: 8,
    ppr: { alpha: 0.85, lazy: 0.6, maxIterations: 100, tolerance: 1e-6,
      iterations: 9, converged: true, delta: 4.743515058525105e-7 },
  },
  coverage: { searchableRecords: 2, walkableSubjects: 2, stubs: [] },
};

describe("linked-entry-fixtures", () => {
  it("retains the full v1 evidence pack through the public projection and query entries", async () => {
    const roots = fixture.cases[0]!.selection;
    const all = new Set(roots);
    const members = fixture.entries.map(({ graph, binding }) => ({
      key: graph.key, definition: { ...binding as EntryPin, actualDigest: sha256Hex(JSON.stringify(graph)) },
      cross: graph.assertions.map(({ source, target }) => ({ source, target, block: "links" })),
    }));
    const closure = resolveClosure({ mode: "exact-list", roots, members, allowedExport: all, audience: all, visible: all });
    const index = await buildAssertionIndex(closure, fixture.entries.flatMap(({ graph }) =>
      graph.assertions.map(({ key, owner, source, target, predicate, status, evidence }) => ({
        owner, id: parseKey(key).localId, source_ref: source, target_ref: target, relation_type: predicate, status, evidence,
      }))));
    const blocks = fixture.entries.map(({ graph }) => ({
      entryKey: graph.key, shard: buildLexicalShard(graph.records.map(({ key, label }, sourceOrdinal) =>
        ({ key, name: label, sourceOrdinal, extra: "", kind: "plant" }))),
    }));
    const reader: WalkSource = { snapshot, blocks: key => closure.incidents.get(key) ?? [], read: async () => index };
    const rag = createLinkedEvidence(reader, closure, blocks,
      key => ({ subjectRefs: [key], destinationKey: "view/" + key }), () => ({}));
    expect(await rag("seed")).toStrictEqual(expected);
  });
});
