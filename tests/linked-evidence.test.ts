import { describe, expect, it } from "vitest";
import { buildAssertionIndex, type AssertionInput } from "../src/retrieval/linked/assertions.js";
import { resolveClosure } from "../src/retrieval/linked/closure.js";
import { createLinkedEvidence } from "../src/retrieval/linked/evidence.js";
import { LinkedRefusal, parseKey, type PinDefinition, type RefusalCode } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { type WalkSource } from "../src/retrieval/linked/walk.js";
import fixture from "./fixtures/linked/three-graphs.json";

const snapshot = "c".repeat(64);
const claim = fixture.entries[2]!.graph.assertions[0]!;
const { source, target, owner, predicate, status, evidence } = claim;
const members = fixture.entries.map(({ graph, binding }) => ({
  key: graph.key, definition: { ...binding, actualDigest: binding.pin.contentDigest } as PinDefinition,
  cross: graph.assertions.map(({ source, target }) => ({ source, target, block: "links" })),
}));
const all = members.map(m => m.key), alpha = all[0]!, beta = all[1]!;
const blocks = fixture.entries.map(({ graph }) => ({ entryKey: graph.key, shard: buildLexicalShard(
  graph.records.map(({ key, label }, sourceOrdinal) => ({ key, name: label, sourceOrdinal, extra: "", kind: "plant" })),
) }));
const row = { owner, source_ref: source, target_ref: target, relation_type: predicate,
  status, evidence, id: parseKey(claim.key).localId };

function setup(visible = all, rows: AssertionInput[] = [row], missing = false) {
  const closure = resolveClosure({ roots: all, members, allowedExport: new Set(all), audience: new Set(all),
    visible: new Set(visible), mode: "exact-list" });
  const reads: string[] = [], docs: string[] = [];
  const graph: WalkSource = {
    snapshot, blocks: key => closure.incidents.get(key) ?? [],
    async read({ owner }) {
      reads.push(owner);
      return missing ? undefined : buildAssertionIndex(closure, rows);
    },
  };
  const rag = createLinkedEvidence(graph, closure, missing ? [...blocks, { entryKey: alpha, shard: null }] : blocks,
    key => ({ subjectRefs: [key], destinationKey: "view/" + key }), key => { docs.push(key); return {}; });
  return { rag, reads, docs, graph };
}

async function refused(pending: Promise<unknown>, code: RefusalCode) {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toMatchObject({ code });
}

describe("linked-evidence", () => {
  it("cites the original assertion and its owner pin in both directions", async () => {
    const { rag } = setup();
    for (const { ref, results } of fixture.cases[0]!.neighbors) {
      const pack = await rag(parseKey(ref).localId);
      const key = results[0]!.reached;
      expect(pack).toMatchObject({ schema: "engram_linked_evidence_v1", answer: null, snapshot,
        complete: true, reasons: [], warnings: [], provenance: { snapshot, pins: fixture.entries.map(e => e.binding),
          roots: all, overlays: [] }, coverage: { searchableRecords: 2, walkableSubjects: 2, stubs: [] },
        ranking: { k: 60, candidates: 128, direction: "both", view: "factual", neighbors: 20, paths: 8 },
        seeds: [{ nodeId: ref, fusedRank: 1, fusedScore: 1 / 61, destinationKeys: ["view/" + ref] }],
        neighborhood: [{ key, distance: 1, seedRank: 1 }], paths: [{ key, seedRank: 1, steps: results }] });
      expect(pack.paths[0]!.score).toBeCloseTo(0.4096385056387012, 13);
      expect(pack.neighborhood[0]!.score).toBeCloseTo(0.4096385056387012, 13);
      expect(pack.paths[0]!.steps[0]!.ownerPin).toEqual(fixture.entries[2]!.binding);
    }
    expect((await rag("sprout", { direction: "out" })).paths).toEqual([]);
  });

  it("removes denied owners, endpoint blocks and subject evidence before ranking", async () => {
    const { rag, reads } = setup([alpha, beta]);
    const pack = await rag("seed");
    expect(pack.paths).toEqual([]);
    expect(reads).toEqual([]);
    expect(JSON.stringify(pack)).not.toContain("GAMMA");
    const { rag: narrowed, docs } = setup();
    const limited = await narrowed("sprout", { scope: [alpha, owner] });
    expect(limited).toMatchObject({ seeds: [], reason: "no_seed", neighborhood: [], paths: [], direct: [],
      coverage: { searchableRecords: 1, walkableSubjects: 0 }, ranking: { ppr: { iterations: 0 } } });
    expect(docs).toEqual([]);
    expect(JSON.stringify(limited)).not.toContain("BETA");
    expect(JSON.stringify(await narrowed("seed", { scope: [alpha, owner] }))).not.toContain("BETA");
  });

  it.each(["partial", "interpreted", "historical"])("admits %s in factual mode", async status => {
    const { rag } = setup(all, [{ ...row, status }]);
    expect(await rag("seed")).toMatchObject({ ranking: { view: "factual" }, paths: [{ key: target }] });
  });

  it.each(["candidate", "disputed", "deprecated", "gap-only", undefined])(
    "excludes %s by default and preserves qualifiers on explicit matches", async status => {
      const leaf = target + "ling";
      const { rag } = setup(all, [row, { ...row, id: "leaf", source_ref: leaf, status, qualifiers: { year: 1 } }]);
      expect((await rag("seed")).paths.map(p => p.key)).toEqual([target]);
      const statuses = status === undefined ? ["confirmed"] : ["confirmed", status];
      const pack = await rag("seed", { statuses });
      expect(pack.ranking.view).toBe("exploratory");
      if (status === undefined) return expect(pack.paths.map(p => p.key)).toEqual([target]);
      expect(pack.paths.find(p => p.key === leaf)?.steps).toMatchObject([
        { traversed: "out", assertion: claim }, { traversed: "in", reached: leaf,
          assertion: { source: leaf, target, status, qualifiers: { year: 1 }, evidence } },
      ]);
    });

  it("reports cuts and missing blocks without losing the fused rank", async () => {
    expect(await setup().rag("seed", { nodes: 1 })).toMatchObject({
      complete: false, reasons: ["nodes"], neighborhood: [], paths: [], ranking: { nodes: 1 },
    });
    expect(await setup(all, [], true).rag("seed")).toMatchObject({
      complete: false, reasons: ["missing_optional_block", "optional_block"], seeds: [{ fusedRank: 1 }],
    });
  });

  it("caps neighbors and citations independently and uses key order for ties", async () => {
    const ids = Array.from({ length: 23 }, (_, i) => String(i).padStart(2, "0"));
    const pack = await setup(all, ids.map(id => ({ ...row, id, target_ref: target + id }))).rag("seed");
    expect(pack.neighborhood.map(n => n.key)).toEqual(ids.slice(0, 20).map(id => target + id));
    expect(pack.paths.map(p => p.key)).toEqual(ids.slice(0, 8).map(id => target + id));
  });

  it("rechecks subject bindings and distinguishes stubs from pinned subjects", async () => {
    const closure = resolveClosure({ roots: [alpha], overlays: [owner], members, allowedExport: new Set(all),
      audience: new Set(all), visible: new Set(all), mode: "exact-list" });
    const { graph, reads } = setup();
    graph.blocks = () => [{ owner, block: "links" }, { owner: beta, block: "stub" }];
    const rag = createLinkedEvidence(graph, closure, blocks, () => ({
      subjectRefs: [source, target], destinationKey: "view",
    }), () => ({}));
    expect(await rag("seed")).toMatchObject({ seeds: [{ nodeId: source }], provenance: { overlays: [owner] },
      neighborhood: [{ key: target }], coverage: { searchableRecords: 1, walkableSubjects: 1, stubs: [beta] } });
    expect(reads).toEqual([owner, owner]);
    const subset = await rag("seed", { scope: [alpha] });
    expect(subset).toMatchObject({ provenance: { overlays: [] }, coverage: { stubs: [] }, paths: [] });
  });

  it("captures requested filters before the first await", async () => {
    const { rag } = setup(), statuses = ["confirmed"], predicates = [predicate];
    const pending = rag("seed", { statuses, predicates });
    statuses.length = predicates.length = 0;
    expect(await pending).toMatchObject({ paths: [{ key: target }], ranking: { statuses: ["confirmed"], predicates: [predicate] } });
    await refused(rag("seed", { statuses: null } as never), "invalid_input");
  });

  it("rejects malformed scopes, cancellation and mixed snapshots", async () => {
    const { rag, graph, reads } = setup();
    for (const scope of [null, alpha, [source]]) await refused(rag("seed", { scope } as never), "invalid_input");
    await refused(rag("seed", { signal: AbortSignal.abort() }), "cancellation");
    Object.assign(graph, { snapshot: "d".repeat(64) });
    await refused(rag("seed"), "stale_snapshot");
    expect(reads).toEqual([]);
    const changed = setup();
    const pending = changed.rag("seed");
    Object.assign(changed.graph, { snapshot: "e".repeat(64) });
    await refused(pending, "stale_snapshot");
  });
});
