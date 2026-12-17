import { describe, expect, it } from "vitest";
import { QUERY_LIMITS as limits } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createLinkedSearch } from "../src/retrieval/linked/ranking.js";

const names = ["Wild mint", "Mint", "Mint tea", "Herb"];
function block(entryKey: string, size: number) {
  const shard = buildLexicalShard(Array.from({ length: size }, (_, i) => ({
    key: entryKey + i, sourceOrdinal: i % 5, name: names[i % names.length]!, kind: "leaf", extra: "mint",
  })));
  return { entryKey, shard };
}
const binding = (key: string) => ({ destinationKey: key, subjectRefs: [] });
const blocks = [block("ridge", 17), block("vale", 14)];
const open = (snapshot: string) => createLinkedSearch(snapshot, blocks, binding);
const search = open("spring");
const filters = { entries: ["ridge", "vale"], kinds: ["leaf"] };
const invalid = { code: "invalid_input" };

describe("linked-cursor", () => {
  it("pages across ties and classes with a stable total and normalized filters and text", async () => {
    const full = await search("mint", { ...filters, limit: limits.searchMax });
    expect(full.total).toBe(31);
    let page = await search("mint", { ...filters, limit: 1 });
    const hits = [...page.hits];
    while (page.nextCursor !== undefined) {
      expect(hits.length).toBeLessThan(full.total);
      page = await search(" Mínt!", {
        entries: ["vale", "ridge", "vale"], kinds: ["leaf"], limit: 4, cursor: page.nextCursor,
      });
      expect(page.total).toBe(full.total);
      expect(page.complete).toBe(true);
      expect(page.hits.length).toBeGreaterThan(0);
      hits.push(...page.hits);
    }
    expect(hits).toEqual(full.hits);
    expect(hits).toHaveLength(full.total);
  });

  it("refuses stale, mismatched, malformed and nonexistent rank keys", async () => {
    const { nextCursor: cursor } = await search("mint", { ...filters, limit: 2 });
    expect(cursor).toBeTypeOf("string");
    const options = { ...filters, cursor };
    await expect(open("autumn")("mint", options)).rejects.toMatchObject({ code: "stale_snapshot" });
    await expect(search("min", options)).rejects.toMatchObject(invalid);
    await expect(search("mint", { ...options, entries: ["ridge"] })).rejects.toMatchObject(invalid);
    await expect(search("mint", { ...options, kinds: ["leaf", "bud"] })).rejects.toMatchObject(invalid);
    const rank = JSON.parse(cursor!);
    const wrongClass = JSON.stringify([...rank.slice(0, -3), "other", ...rank.slice(-2)]);
    const wrongOrdinal = JSON.stringify([...rank.slice(0, -2), rank.at(-2) + 1, rank.at(-1)]);
    const unknown = JSON.stringify([...rank.slice(0, -1), "unknown"]);
    for (const bad of ["", "{", "null", "{}", "[]", cursor + " ", wrongClass, wrongOrdinal, unknown, 7, null]) {
      await expect(search("mint", { ...options, cursor: bad as string })).rejects.toMatchObject(invalid);
    }
  });

  it("treats filters as sets and rejects invalid filter values", async () => {
    expect((await search("mint", { entries: [] })).total).toBe(0);
    expect((await search("mint", { kinds: [] })).total).toBe(0);
    for (const options of [{ entries: "vale" }, { kinds: [null] }, { kinds: [""] }, { entries: Array(1) }]) {
      await expect(search("mint", options as never)).rejects.toMatchObject(invalid);
    }
  });

  it("enforces page, scalar and normalized term bounds", async () => {
    const many = createLinkedSearch("summer", [block("hill", limits.searchMax + 1)], binding);
    expect((await many("mint")).hits).toHaveLength(limits.searchDefault);
    expect((await many("mint", { limit: limits.searchMax })).hits).toHaveLength(limits.searchMax);
    for (const limit of [0, -1, 1.5, limits.searchMax + 1]) {
      await expect(many("mint", { limit })).rejects.toMatchObject(invalid);
    }
    await expect(search("💡".repeat(limits.scalars))).resolves.toMatchObject({ total: 0 });
    await expect(search("💡".repeat(limits.scalars + 1))).rejects.toMatchObject(invalid);
    await expect(search("m-".repeat(limits.terms))).resolves.toMatchObject({ total: 31 });
    await expect(search("m-".repeat(limits.terms + 1))).rejects.toMatchObject(invalid);
  });

  it("reports a lower bound without a continuation only for affected entries", async () => {
    const partial = createLinkedSearch("spring", [...blocks, { entryKey: "lake", shard: null }], binding);
    const page = await partial("mint", { limit: 1 });
    expect(page).toMatchObject({ total: 31, complete: false, reasons: ["missing_optional_block"] });
    expect(page.nextCursor).toBeUndefined();
    expect(await partial("mint", filters)).toEqual(await search("mint", filters));
  });
});
