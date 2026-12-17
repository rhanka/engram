import { describe, expect, it } from "vitest";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createLinkedSeeds } from "../src/retrieval/linked/seeds.js";

function row(key: string, sourceOrdinal: number, name: string, extra = "") {
  return { key, sourceOrdinal, name, kind: "tree", extra };
}
function block(entryKey: string, ...rows: ReturnType<typeof row>[]) {
  return { entryKey, shard: buildLexicalShard(rows) };
}
const binding = (key: string) => ({ destinationKey: "view/" + key, subjectRefs: [key] });
const blank = () => ({ label: "" });

describe("linked-seeds", () => {
  const alpha = block("ALPHA", row("b", 4, "Cedar"), row("c", 0, "Leaf", "cedar"));
  const beta = block("BETA", row("a", 2, "Cedar grove"));
  const docs = new Map([
    ["a", { label: "cedar", description: "leaf", quote: "wood" }],
    ["b", { label: "pine", description: "cedar", quote: "wood" }],
    ["c", { label: "elm", description: "wood", quote: "leaf" }],
  ]);
  it("uses one corpus, reverses literal order on BM25 and resolves the fused tie by subject key", async () => {
    for (const blocks of [[alpha, beta], [beta, alpha]]) {
      const read: string[] = [];
      const select = createLinkedSeeds("snapshot", blocks, binding, key => {
        read.push(key);
        return docs.get(key)!;
      });
      const result = await select("cedar");
      expect(read).toEqual(["a", "b", "c"]);
      // N=3, df=2, unit lengths and tf. Label and description give 3 and 1.5 times ln(1.6).
      expect(result.seeds.map(s => s.nodeId)).toEqual(["a", "b", "c"]);
      expect(result.seeds[0]!.bm25Score).toBeCloseTo(1.4100108877372066, 13);
      expect(result.seeds[1]!.bm25Score).toBeCloseTo(0.7050054438686033, 13);
      expect(result.seeds[2]!.bm25Score).toBeUndefined();
      // Literal b,a,c and BM25 a,b give 1/61 + 1/62 apiece and 1/63 for c.
      expect(result.seeds.map(s => [s.fusedRank, s.fusedScore])).toEqual([
        [1, 0.03252247488101534], [2, 0.03252247488101534], [3, 0.015873015873015872],
      ]);
    }
  });

  it("scores every query on the union, including permitted quotes, and keeps primary BM25 scores", async () => {
    const select = createLinkedSeeds("snapshot", [alpha, beta], binding, key => docs.get(key)!);
    const result = await select("cedar", { subqueries: ["leaf"] });
    // Leaf literal c and BM25 a,c (equal field weights), in addition to the two primary lists.
    expect(result.seeds.map(s => s.nodeId)).toEqual(["a", "c", "b"]);
    expect(result.seeds[0]!.fusedScore).toBeCloseTo(2 / 61 + 1 / 62, 14);
    expect(result.seeds[1]!.fusedScore).toBeCloseTo(1 / 63 + 1 / 61 + 1 / 62, 14);
    expect(result.seeds[0]!.bm25Score).toBeCloseTo(1.4100108877372066, 13);
  });

  it("ranks any term by distinct coverage, then literal class, ordinal and key", async () => {
    const trees = block("ALPHA", row("z", 9, "Red red oak"), row("d", 2, "Oak red"),
      row("b", 0, "Red"), row("a", 0, "Oak"), row("c", 1, "Red oak"));
    const select = createLinkedSeeds("snapshot", [trees], binding, blank);
    expect((await select("red red oak")).seeds.map(s => s.nodeId)).toEqual(["z", "c", "d", "a", "b"]);
  });

  it("keeps the best occurrence once, preserves alternate destinations and orders co-subjects", async () => {
    const trees = block("BETA", row("alt", 0, "Pine", "elm"), row("main", 5, "Elm"), row("other", 1, "Elms"));
    const select = createLinkedSeeds("snapshot", [trees], key => ({
      destinationKey: key, subjectRefs: key === "main" ? ["y", "x"] : key === "alt" ? ["x"] : ["z"],
    }), blank);
    const { seeds } = await select("elm");
    expect(seeds.map(s => [s.nodeId, s.destinationKeys])).toEqual([
      ["x", ["main", "alt"]], ["y", ["main"]], ["z", ["other"]],
    ]);
    expect(seeds[0]!.fusedScore).toBe(0.01639344262295082);
  });

  it("keeps the best destination first and sorts alternate evidence across block permutations", async () => {
    const best = block("ALPHA", row("winner", 4, "birch"), row("x", 5, "birch path"));
    const left = block("BETA", row("a", 0, "forest", "birch"));
    const right = block("GAMMA", row("b", 2, "birch wood"));
    for (const blocks of [[best, left, right], [right, left, best]]) {
      const select = createLinkedSeeds("snapshot", blocks, key => ({
        subjectRefs: [key === "x" ? "x" : "y"], destinationKey: key,
      }), blank);
      const result = await select("birch");
      expect(result.seeds.map(s => [s.nodeId, s.destinationKeys])).toEqual([
        ["y", ["winner", "a", "b"]], ["x", ["x"]],
      ]);
    }
  });

  function grove(entry: string, size: number, name = "fir") {
    return block(entry, ...Array.from({ length: size }, (_, i) => row(entry + i, i, name)));
  }
  it("caps each entry and the combined list before loading documents, independent of block order", async () => {
    for (const blocks of [[grove("ALPHA", 129)], [grove("BETA", 80), grove("ALPHA", 80)]]) {
      const read: string[] = [];
      const select = createLinkedSeeds("snapshot", blocks, binding, id => {
        read.push(id);
        return blank();
      });
      const result = await select("fir");
      expect(read).toHaveLength(128);
      expect(result.candidateCount).toBe(128);
      for (const { entryKey } of blocks) {
        const expected = Array.from({ length: blocks.length === 1 ? 128 : 64 }, (_, i) => entryKey + i);
        expect(read.filter(id => id.startsWith(entryKey))).toEqual(expected.sort());
      }
      expect(result).toMatchObject({ complete: false, reasons: ["candidates"] });
      expect(result.seeds).toHaveLength(8);
    }
  });
  it("deduplicates before the cut and gives each subquery its own budget", async () => {
    const blocks = [grove("ALPHA", 128), grove("BETA", 128, "elm"), block("GAMMA", row("alias", 1, "fir"))];
    const read: string[] = [];
    const select = createLinkedSeeds("snapshot", blocks, key => binding(key === "alias" ? "ALPHA0" : key), id => {
      read.push(id);
      return blank();
    });
    const result = await select("fir", { subqueries: ["elm"], seeds: 32 });
    expect(read).toHaveLength(256);
    expect(result).toMatchObject({ complete: true, reasons: [], reason: undefined });
    expect(result.seeds).toHaveLength(32);
    expect(result.seeds.slice(0, 4).map(s => s.nodeId)).toEqual(["ALPHA0", "BETA0", "ALPHA1", "BETA1"]);
  });
});
