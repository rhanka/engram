import { describe, expect, it } from "vitest";
import { buildAssertionIndex } from "../src/retrieval/linked/assertions.js";
import { resolveClosure } from "../src/retrieval/linked/closure.js";
import { parseKey, type PinDefinition } from "../src/retrieval/linked/index.js";
import { neighbors, walk, type WalkSource } from "../src/retrieval/linked/walk.js";
import fixture from "./fixtures/linked/three-graphs.json";

const members = fixture.entries.map(({ graph, binding }) => ({
  key: graph.key, definition: { ...binding, actualDigest: binding.pin.contentDigest } as PinDefinition,
  cross: graph.assertions.map(({ source, target }) => ({ source, target, block: "links" })),
}));
const all = new Set(members.map(m => m.key));
const claim = fixture.entries[2]!.graph.assertions[0]!;
const { source, target, owner, predicate, status, evidence } = claim;

function reader(roots: string[]) {
  const closure = resolveClosure({ roots, members, allowedExport: all, audience: all, visible: all, mode: "exact-list" });
  const reads: string[] = [];
  const graph: WalkSource = {
    snapshot: "c".repeat(64),
    blocks: key => closure.incidents.get(key) ?? [],
    async read(batch) {
      expect(batch).toMatchObject({ owner, block: "links" });
      reads.push(batch.block);
      return buildAssertionIndex(closure, [{
        owner, id: parseKey(claim.key).localId, source_ref: source, target_ref: target,
        relation_type: predicate, status, evidence,
      }]);
    },
  };
  return { graph, reads, closure };
}

describe("linked-walk-three-graph", () => {
  it("finds the original assertion from either endpoint only when its declaring graph participates", async () => {
    for (const { selection, neighbors: cases } of fixture.cases) {
      for (const { ref, direction, results } of cases) {
        const { graph, reads } = reader(selection);
        const result = await neighbors(graph, ref, direction === "in" ? { direction } : {});
        expect(result.assertions).toEqual(results);
        expect(result.vertices.map(v => v.key)).toEqual([ref, ...results.map(v => v.reached)]);
        expect(result.complete).toBe(true);
        expect(reads).toEqual(selection.includes(owner) ? ["links"] : []);
      }
    }
  });

  it("skips wrong-direction blocks and unselected owners even with a wider directory", async () => {
    const { graph, reads } = reader([...all]);
    expect((await walk(graph, [target])).assertions).toEqual([]);
    expect((await walk(graph, [source], { scope: [...all].slice(0, 2) })).assertions).toEqual([]);
    expect(reads).toEqual([]);
  });

  it("keeps both directory directions and groups repeated endpoints in one request", async () => {
    const { graph, reads } = reader([...all]);
    const result = await walk(graph, [target, source], { direction: "both" });
    expect(reads).toEqual(["links"]);
    expect(result.assertions).toEqual([{ assertion: claim, traversed: "in", reached: source }]);
    expect(result.vertices.map(v => v.key)).toEqual([target, source]);
  });

  it("charges the declaring entry and the destination atomically", async () => {
    const { graph } = reader([...all]);
    const result = await walk(graph, [source], { entries: 2 });
    expect(result).toMatchObject({ assertions: [], reasons: ["entries"], partial: true });
    expect(result.vertices.map(v => v.key)).toEqual([source]);
    expect((await walk(graph, [source], { entries: 3 })).assertions).toEqual([
      { assertion: claim, traversed: "out", reached: target },
    ]);
  });

  it("batches by owner and block and applies cuts independently of completion order", async () => {
    const { closure } = reader([...all]);
    const local = members[0]!.key;
    for (const slow of [local, owner]) {
      const calls: unknown[] = [], finished: string[] = [];
      let release!: () => void;
      const wait = new Promise<void>(resolve => { release = resolve; });
      const graph: WalkSource = {
        snapshot: "e".repeat(64),
        blocks: () => [{ owner, block: "shared" }, { owner: local, block: "shared" }, { owner, block: "other" }],
        async read({ owner: entry, block, keys }) {
          calls.push([entry, block, [...keys]]);
          const index = await buildAssertionIndex(closure, block === "other" ? [] : [{
            owner: entry, source_ref: source, target_ref: entry === local ? local : target, relation_type: "p", id: "x",
          }]);
          if (entry === slow) await wait;
          else release();
          finished.push(entry);
          return index;
        },
      };
      const result = await walk(graph, [source, target], { edges: 1, hops: 1 });
      expect(calls).toEqual([owner, local, owner].map((entry, i) => [entry, i === 2 ? "other" : "shared", [source, target]]));
      expect(finished[0]).toBe(slow === local ? owner : local);
      expect(result.assertions.map(v => v.reached)).toEqual([local]);
      expect(result.reasons).toEqual(["edges"]);
    }
  });
});
