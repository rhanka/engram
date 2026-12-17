import { describe, expect, it } from "vitest";
import { buildLexicalShard, normalizeLiteral, type LexicalRow } from "../src/retrieval/linked/literal.js";
import { createTrigramSearch } from "../src/retrieval/linked/trigrams.js";

function exhaustive(rows: readonly LexicalRow[], text: string): Set<number> {
  const words = normalizeLiteral(text).split(" ").filter(Boolean);
  const hits = new Set<number>();
  if (!words.length) return hits;
  rows.forEach(({ name, kind, extra }, i) => {
    const tokens = [name, kind, extra].flatMap(field => normalizeLiteral(field).split(" "));
    if (words.every(word => tokens.some(token => token.includes(word)))) hits.add(i);
  });
  return hits;
}

function corpus(names: string[]) {
  return buildLexicalShard(names.map((name, i) => ({
    key: "engram:example-catalog/BETA/record/leaf-" + i,
    sourceOrdinal: names.length - i,
    name,
    kind: i % 2 ? "Bud" : "Leaf",
    extra: i % 3 ? "Été / bœuf" : "QZ 4.5",
  })));
}

describe("linked-trigrams-exhaustive", () => {
  it("rejects tokens with separated, reversed or insufficiently repeated grams", () => {
    const shard = corpus(["abcd", "abcxbcd", "bcdabc", "aaa", "aaaa", "abc bcd"]);
    const search = createTrigramSearch(shard);
    for (const query of ["abcd", "aaaa", "aaaaa", "abc bcd", "bcdabc"]) {
      expect(search(query), query).toEqual(exhaustive(shard.rows, query));
    }
  });

  it("agrees with a full row scan across a deterministic vocabulary and mixed queries", () => {
    const vocabulary: string[] = [];
    let level = [""];
    for (let length = 1; length <= 5; length++) {
      level = level.flatMap(prefix => ["a", "b", "."].map(c => prefix + c));
      vocabulary.push(...level);
    }
    const shard = corpus(level.filter((_, i) => i % 4 === 0));
    const search = createTrigramSearch(shard);
    for (const [i, word] of vocabulary.entries()) {
      const other = vocabulary[(i * 17 + 5) % vocabulary.length];
      for (const text of [word, word + "-" + other, "ÉTÉ " + word, word + "/QZ leaf", word + "b"]) {
        expect(search(text), text).toEqual(exhaustive(shard.rows, text));
      }
    }
  });
});
