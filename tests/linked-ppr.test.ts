import { describe, expect, it } from "vitest";
import { buildAssertionIndex } from "../src/retrieval/linked/assertions.js";
import { rankLinkedWalk } from "../src/retrieval/linked/evidence.js";
import { type EntryPin } from "../src/retrieval/linked/index.js";
import { walk } from "../src/retrieval/linked/walk.js";
import fixture from "./fixtures/linked/three-graphs.json";

const first = fixture.entries[0]!;
const owner = first.graph.key;
const key = (id: string) => owner.replace("entry/", "record/" + id);
async function rank(edges: string[][], weights: [string, number][]) {
  const index = await buildAssertionIndex({ pins: [first.binding as EntryPin], stubs: [] },
    edges.map(([source, target], i) => ({ owner, id: String(i), source: source!, target: target! })));
  const seeds = weights.map(([id, fusedScore], i) => ({
    nodeId: key(id), fusedScore, fusedRank: i + 1, destinationKeys: [],
  }));
  const result = await walk({
    snapshot: "b".repeat(64), blocks: () => [{ owner, block: "local" }], read: async () => index,
  }, seeds.map(s => s.nodeId), { direction: "both" });
  return rankLinkedWalk(result, seeds);
}

describe("linked-ppr", () => {
  it("weights each adjacent pair once, including reverse claims, and breaks ties by key", async () => {
    const edges = [["m", "a"], ["m", "a"], ["a", "m"], ["Z", "m"]];
    for (const order of [edges, edges.slice().reverse()]) {
      const { ranked, ppr } = await rank(order, [["m", 1]]);
      // Center c(0)=1, c(t+1)=.49+.17c(t). L1=.68*.17^(t-1) first passes at t=9.
      expect(ranked.map(r => r.key)).toEqual(["m", "Z", "a"].map(key));
      expect(ranked[0]!.score).toBeCloseTo(0.5903614943612988, 13);
      expect(ranked[1]!.score).toBeCloseTo(0.2048192528193506, 13);
      expect(ranked[2]!.score).toBeCloseTo(0.2048192528193506, 13);
      expect(ppr).toMatchObject({ alpha: 0.85, lazy: 0.6, tolerance: 1e-6, maxIterations: 100,
        iterations: 9, converged: true });
      expect(ppr.delta).toBeCloseTo(4.74351505988e-7, 13);
    }
  });

  it("returns dangling mass to the weighted seed vector", async () => {
    // Edge a-b, isolated z. d=z and x=a-b start at .25 and .75.
    // d'=.0375+.2125d, x'=.1125+.6375d+.17x. Then a,b=(1-d ± x)/2.
    const { ranked, ppr } = await rank([["a", "b"]], [["a", 3], ["z", 1]]);
    expect(ppr.iterations).toBe(11);
    expect(ranked.map(r => r.key)).toEqual(["a", "b", "z"].map(key));
    expect(ranked[0]!.score).toBeCloseTo(0.5622490482940048, 13);
    expect(ranked[1]!.score).toBeCloseTo(0.3901318960124053, 13);
    expect(ranked[2]!.score).toBeCloseTo(0.04761905569358991, 13);
  });

  it("counts a self-loop once even though it is absent from predecessor paths", async () => {
    // a(0)=1, a(t+1)=.49+.34a(t), with L1=.34^t.
    const { ranked, ppr } = await rank([["a", "a"], ["a", "b"]], [["a", 1]]);
    expect(ppr.iterations).toBe(13);
    expect(ranked.map(r => r.key)).toEqual(["a", "b"].map(key));
    expect(ranked[0]!.score).toBeCloseTo(0.7424244514168417, 13);
    expect(ranked[1]!.score).toBeCloseTo(0.2575755485831583, 13);
  });

  it("orders tied seeds by key even when admitted in the opposite order", async () => {
    const { ranked, ppr } = await rank([], [["a", 2], ["Z", 2]]);
    expect(ranked.map(r => [r.key, r.score, r.seedRank])).toEqual([[key("Z"), 0.5, 2], [key("a"), 0.5, 1]]);
    expect(ppr.iterations).toBe(1);
  });
});
