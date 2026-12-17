import { describe, expect, it } from "vitest";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createTrigramSearch } from "../src/retrieval/linked/trigrams.js";

const records = [
  ["seed", "Sunflower", "Bloom", "Flour V2.0"],
  ["bud", "Bœuf", "Sprout", "QZ"],
  ["leaf", "Wallflower", "Bloom", "QZ v2-0"],
  ["stem", "Willow", "Tree", "yellow"],
  ["root", "Snowdrop", "Bloom", "QZ"],
] as const;
const shard = buildLexicalShard(records.map(([id, name, kind, extra], i) => ({
  key: "engram:example-catalog/ALPHA/record/" + id,
  sourceOrdinal: i * 7, name, kind, extra,
})));
const search = createTrigramSearch(shard);

describe("linked-trigrams", () => {
  it.each<[string, number[]]>([
    ["LOW", [0, 2, 3]],
    ["Flowé", [0, 2]],
    ["œu", [1]],
    ["LOW / bloom_FLO", [0, 2]],
    ["V2.0", [0]],
    ["V2-0", [0, 2]],
    [".", [0]],
    ["z", [1, 2, 4]],
    ["QZ", [1, 2, 4]],
    ["qz BLOOM qz", [2, 4]],
    ["bloom qz low", [2]],
    ["tree qz", []],
    ["seed", []],
    ["missing", []],
    ["---", []],
    ["", []],
  ])("matches %j by local row", (text, rows) => {
    expect(search(text)).toEqual(new Set(rows));
  });

  it("isolates shards, including an empty one", () => {
    const empty = createTrigramSearch(buildLexicalShard([]));
    expect(empty("low")).toEqual(new Set());
    expect(empty("qz")).toEqual(new Set());
    expect(search("low qz")).toEqual(new Set([2]));
  });

  it("builds lazily, reads only surviving tokens on warm searches and caches short misses and hits", () => {
    const probe = buildLexicalShard([...shard.rows, {
      ...shard.rows[0]!, key: "engram:example-catalog/GAMMA/record/vine", name: "Flow Owe Wer", sourceOrdinal: 55,
    }]);
    const reads: string[] = [];
    const dictionary = new Proxy(probe.dictionary, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (typeof value === "string") reads.push(value);
        return value;
      },
    });
    const find = createTrigramSearch({ ...probe, dictionary });
    expect(reads).toEqual([]);
    find("bloom");
    expect(new Set(reads)).toEqual(new Set(probe.dictionary));
    reads.length = 0;
    expect(find("flower")).toEqual(new Set([0, 2]));
    expect(reads.sort()).toEqual(["sunflower", "wallflower"]);
    find("qz");
    find("xx");
    reads.length = 0;
    expect(find("QZ")).toEqual(new Set([1, 2, 4]));
    expect(find("xx")).toEqual(new Set());
    expect(reads).toEqual([]);
  });
});
