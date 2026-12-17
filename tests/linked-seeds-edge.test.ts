import { describe, expect, it } from "vitest";
import { LinkedRefusal, type RefusalCode } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { createLinkedSeeds } from "../src/retrieval/linked/seeds.js";

const trees = { entryKey: "ALPHA", shard: buildLexicalShard([
  { key: "prefix", sourceOrdinal: 0, name: "XYlem", kind: "plant", extra: "" },
  { key: "exact", sourceOrdinal: 1, name: "XY", kind: "code", extra: "" },
  { key: "page", sourceOrdinal: 2, name: "XY notes", kind: "page", extra: "" },
]) };
const binding = (key: string) => ({ destinationKey: key, subjectRefs: key === "page" ? [] : [key] });
const doc = (label: string) => ({ label });
const select = createLinkedSeeds("snapshot", [trees], binding, doc);

async function refused(pending: Promise<unknown>, code: RefusalCode) {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toMatchObject({ code });
}

describe("linked-seeds-edge", () => {
  it("keeps a two-letter exact match ahead of a prefix even with no BM25 tokens", async () => {
    const result = await select("xy");
    expect(result.seeds.map(s => [s.nodeId, s.fusedScore])).toEqual([
      ["exact", 0.01639344262295082], ["prefix", 0.016129032258064516],
    ]);
    expect(result.direct).toEqual(["page"]);
  });

  it.each(["spruce", "", "   ", "!?"])("gives a complete empty result for %j", async text => {
    expect(await select(text)).toMatchObject({
      snapshot: "snapshot", seeds: [], direct: [], complete: true, reasons: [], reason: "no_seed",
    });
  });

  it.each(["", "   ", "!?"])("skips unavailable blocks when %j normalizes to empty", async text => {
    const unavailable = createLinkedSeeds("snapshot", [{ entryKey: "BETA", shard: null }], binding, doc);
    expect(await unavailable(text)).toMatchObject({
      seeds: [], direct: [], candidateCount: 0, complete: true, reasons: [], reason: "no_seed",
    });
  });

  it("keeps subquery ranks aligned across empty literal queries", async () => {
    const result = await select("!?", { subqueries: ["xy", "  ", "prefix"] });
    // "xy" admits both subjects. Only the last subquery scores the label "prefix".
    expect(result.seeds.map(s => [s.nodeId, s.fusedScore, s.bm25Score])).toEqual([
      ["prefix", 0.03252247488101534, undefined], ["exact", 0.01639344262295082, undefined],
    ]);
    expect(result.direct).toEqual(["page"]);
  });

  it("retains direct citations without inventing a hop and distinguishes missing coverage", async () => {
    const calls: string[] = [];
    const partial = createLinkedSeeds("snapshot", [trees, { entryKey: "BETA", shard: null }], key => {
      calls.push(key);
      return binding(key);
    }, doc);
    expect(await partial("notes")).toMatchObject({
      seeds: [], direct: ["page"], reason: "no_seed", complete: false, reasons: ["missing_optional_block"],
    });
    expect(calls).toEqual(["page"]);
    expect(await select("xy", { seeds: 0 })).toMatchObject({ seeds: [], reason: "no_seed" });
  });

  it("rejects malformed requests and excess budgets with a typed refusal", async () => {
    for (const options of [null, { seeds: 33 }, { seeds: -1 }, { subqueries: "x" },
      { subqueries: ["a", "b", "c", "d"] }, { signal: {} }]) {
      await refused(select("xy", options as never), "invalid_input");
    }
    await refused(select("x".repeat(257)), "invalid_input");
    await refused(select(undefined as never), "invalid_input");
  });

  it("refuses non-string questions before checking cancellation", async () => {
    await refused(select(undefined as never, { signal: AbortSignal.abort() }), "invalid_input");
  });

  it("checks cancellation before reads, between blocks and after document projection", async () => {
    await refused(createLinkedSeeds("snapshot", [], binding, doc)("xy", { signal: AbortSignal.abort() }), "cancellation");
    const read: string[] = [];
    const record = (key: string) => {
      read.push(key);
      return binding(key);
    };
    await refused(createLinkedSeeds("snapshot", [trees], record, doc)("xy", { signal: AbortSignal.abort() }), "cancellation");
    expect(read).toEqual([]);
    const during = new AbortController();
    const second = { entryKey: "BETA", shard: buildLexicalShard([{ ...trees.shard.rows[0]!, key: "later" }]) };
    const both = createLinkedSeeds("snapshot", [trees, second], record, doc);
    setTimeout(() => during.abort(), 0);
    await refused(both("xy", { signal: during.signal }), "cancellation");
    expect(read.sort()).toEqual(["exact", "page", "prefix"]);
    const late = new AbortController();
    const aborting = createLinkedSeeds("snapshot", [trees], binding, key => {
      late.abort();
      return doc(key);
    });
    await refused(aborting("xy", { signal: late.signal }), "cancellation");
  });
});
