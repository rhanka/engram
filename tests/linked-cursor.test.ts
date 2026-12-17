import { describe, expect, it, vi } from "vitest";
import { LinkedRefusal, QUERY_LIMITS as limits, type RefusalCode } from "../src/retrieval/linked/index.js";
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
const cursor = '["spring","mint",["ridge","vale"],["leaf"],"exact",0,"vale5"]';

async function refused(request: Promise<unknown>, code: RefusalCode = "invalid_input") {
  await expect(request).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(request).rejects.toMatchObject({ code });
}

describe("linked-cursor", () => {
  it("pages across ties and classes with a stable total and normalized filters and text", async () => {
    const full = await search("mint", { ...filters, limit: limits.searchMax });
    expect(full.total).toBe(31);
    expect(full.hits.map(h => h.key)).toEqual([
      "ridge5", "vale5", "ridge1", "vale1", "ridge13", "vale13", "ridge9", "vale9",
      "ridge10", "vale10", "ridge6", "vale6", "ridge2", "vale2", "ridge14",
      "ridge0", "vale0", "ridge16", "ridge12", "vale12", "ridge8", "vale8", "ridge4", "vale4",
      "ridge15", "ridge11", "vale11", "ridge7", "vale7", "ridge3", "vale3",
    ]);
    let page = await search("mint", { ...filters, limit: 2 });
    expect(page.nextCursor).toBe(cursor);
    const hits = [...page.hits];
    while (page.nextCursor !== undefined) {
      expect(hits.length).toBeLessThan(full.total);
      page = await search(" Mínt!", {
        entries: ["vale", "ridge", "vale"], kinds: ["leaf"], limit: 4, cursor: page.nextCursor,
      });
      expect(page.total).toBe(31);
      expect(page.complete).toBe(true);
      expect(page.hits.length).toBeGreaterThan(0);
      hits.push(...page.hits);
    }
    expect(hits).toEqual(full.hits);
    expect(hits).toHaveLength(31);
  });

  it("resolves bindings only for the returned page, including on continuation", async () => {
    const bind = vi.fn(binding);
    const lookup = createLinkedSearch("spring", blocks, bind);
    const page = await lookup("mint", { ...filters, limit: 1, cursor });
    expect(page.total).toBe(31);
    expect(page.hits.map(h => h.key)).toEqual(["ridge1"]);
    expect(bind.mock.calls).toEqual([["ridge1"]]);
  });

  it("accepts null cursor slots for omitted filters", async () => {
    const unfiltered = '["spring","mint",null,null,"exact",0,"ridge5"]';
    const page = await search("mint", { cursor: unfiltered, limit: 1 });
    expect(page.hits.map(h => h.key)).toEqual(["vale5"]);
  });

  it("refuses stale, mismatched, malformed and nonexistent rank keys", async () => {
    const options = { ...filters, cursor };
    await refused(open("autumn")("mint", options), "stale_snapshot");
    await refused(search("min", options));
    await refused(search("mint", { ...options, entries: ["vale"] }));
    await refused(search("mint", { ...options, kinds: ["leaf", "bud"] }));
    const wrongClass = cursor.replace("exact", "other");
    const wrongOrdinal = cursor.replace(",0,", ",1,");
    const unknown = cursor.replace("vale5", "unknown");
    for (const bad of ["", "{", "null", "{}", "[]", cursor + " ", wrongClass, wrongOrdinal, unknown, 7, null, [cursor]]) {
      await refused(search("mint", { ...options, cursor: bad as string }));
    }
  });

  it("checks every cursor field before comparing snapshots", async () => {
    const stale = ["autumn", "mint", ["ridge", "vale"], ["leaf"], "exact", 0, "vale5"];
    const check = (value: unknown) => refused(search("mint", { ...filters, cursor: value as string }));
    await check([JSON.stringify(stale)]);
    await check(JSON.stringify({ ...stale, length: 7 }));
    await check(JSON.stringify([...stale, null]));
    for (const [index, value] of [
      [0, 123], [1, 123], [2, "bad"], [2, [" "]], [3, "bad"], [3, [123]],
      [4, "bogus"], [5, -1], [5, 1.5], [5, 2 ** 53], [6, ""], [6, 123],
    ] as const) {
      const parts: unknown[] = [...stale];
      parts[index] = value;
      await check(JSON.stringify(parts));
    }
  });

  it("treats filters as sets and rejects malformed options and filter values", async () => {
    expect((await search("mint", { entries: [] })).total).toBe(0);
    expect((await search("mint", { kinds: [] })).total).toBe(0);
    // Shadow Array.prototype.entries so filter validation cannot mask the array guard.
    const arrayOptions = Object.assign([], filters);
    for (const options of [null, [], arrayOptions, "x", { entries: "vale" }, { kinds: [null] },
      { kinds: [""] }, { entries: [" "] }, { entries: Array(1) }]) {
      await refused(search("mint", options as never));
    }
  });

  it("enforces page, scalar and normalized term bounds", async () => {
    const many = createLinkedSearch("summer", [block("hill", limits.searchMax + 1)], binding);
    expect((await many("mint")).hits).toHaveLength(40);
    expect((await many("mint", { limit: limits.searchMax })).hits).toHaveLength(100);
    for (const limit of [0, -1, 1.5, limits.searchMax + 1]) {
      await refused(many("mint", { limit }));
    }
    await expect(search("💡".repeat(limits.scalars))).resolves.toMatchObject({ total: 0 });
    await refused(search("💡".repeat(limits.scalars + 1)));
    await expect(search("m-".repeat(limits.terms))).resolves.toMatchObject({ total: 31 });
    await refused(search("m-".repeat(limits.terms + 1)));
  });

  it("reports a lower bound without a continuation only for affected entries", async () => {
    const partial = createLinkedSearch("spring", [...blocks, { entryKey: "lake", shard: null }], binding);
    const page = await partial("mint", { limit: 1 });
    expect(page).toMatchObject({ total: 31, complete: false, reasons: ["missing_optional_block"] });
    expect(page.nextCursor).toBeUndefined();
    const scoped = await partial("mint", filters);
    expect(scoped).toMatchObject({ total: 31, complete: true, reasons: [] });
    expect(scoped).toEqual(await search("mint", filters));
    expect(await partial("  / ")).toMatchObject({ hits: [], total: 0, complete: true, reasons: [] });
  });
});
