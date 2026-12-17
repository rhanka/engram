import { describe, expect, it } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/index.js";
import { buildLexicalShard, type LexicalRow } from "../src/retrieval/linked/literal.js";

function row(id: string, sourceOrdinal: number, name: string, kind: string, extra = ""): LexicalRow {
  return { key: "engram:example-catalog/ALPHA/record/" + id, sourceOrdinal, name, kind, extra };
}

const leaf = row("leaf", 21, "Feuille", "Vert", "QZ");
const root = row("root", 8, "Été été", "ÉTÉ", "ete QZ qz");
const bud = row("bud", 8, "Bœuf", "Vert", "2.0 ÉTÉ");
const seed = row("seed", 3, "Été", "Vert", ".x");
const input = Object.freeze([leaf, root, bud, seed]);

describe("linked-postings", () => {
  it("sorts tokens and pairs them with a first row and positive gaps, once per row", () => {
    const { dictionary, postings } = buildLexicalShard(input);
    expect(dictionary).toStrictEqual([".x", "2.0", "boeuf", "ete", "feuille", "qz", "vert"]);
    expect(postings).toStrictEqual([[0], [1], [1], [0, 1, 1], [3], [2, 1], [0, 1, 2]]);
  });

  it("orders original display rows by numeric source ordinal then key, independent of arrival", () => {
    const shard = buildLexicalShard(input);
    expect(shard.rows).toStrictEqual([seed, bud, root, leaf]);
    expect(shard.rows[2]?.name).toBe("Été été");
    expect(buildLexicalShard([seed, bud, leaf, root])).toStrictEqual(shard);
  });

  it("breaks source ordinal ties by UTF-16 code unit order", () => {
    const upper = { ...root, key: "Z" };
    const lower = { ...root, key: "a" };
    expect(buildLexicalShard([lower, upper]).rows).toStrictEqual([upper, lower]);
  });

  it("assigns local row numbers even when preceding rows have no tokens", () => {
    const silent = row("stone", 1, "---", "!");
    expect(buildLexicalShard([leaf, silent]).postings).toStrictEqual([[1], [1], [1]]);
    expect(buildLexicalShard([leaf]).postings).toStrictEqual([[0], [0], [0]]);
    expect(buildLexicalShard([])).toStrictEqual({ rows: [], dictionary: [], postings: [] });
  });

  it("indexes only name, kind and extra and omits transport data", () => {
    const entry = { ...root, url: "https://invalid.example/secret" };
    const shard = buildLexicalShard([entry]);
    expect(shard.dictionary).toStrictEqual(["ete", "qz"]);
    expect(shard.rows).toStrictEqual([root]);
  });

  it.each([
    ["non-array input", null],
    ["a blank key", [{ ...root, key: " " }]],
    ["a non-string key", [{ ...root, key: null }]],
    ["duplicate keys", [root, { ...root, sourceOrdinal: 1 }]],
    ["a negative ordinal", [{ ...root, sourceOrdinal: -1 }]],
    ["a fractional ordinal", [{ ...root, sourceOrdinal: 0.5 }]],
    ["a blank name", [{ ...root, name: " " }]],
    ["a non-string kind", [{ ...root, kind: null }]],
    ["a non-string extra", [{ ...root, extra: {} }]],
    ["a sparse array", Array(1)],
  ])("rejects %s without coercion", (_, rows) => {
    const build = () => buildLexicalShard(rows as never);
    expect(build).toThrow(LinkedRefusal);
    expect(build).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });
});
