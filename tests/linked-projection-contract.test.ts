import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { buildProjection, projectionReader, type ProjectionDriver, type ProjectionInput,
  type ProjectionSet, type ReadBatch } from "../src/retrieval/linked/projection.js";

const member = (id: string, digit: string) => ({
  storeId: "db/" + id, binding: { namespace: "example-catalog", kind: "guardian" as const,
    pin: { id, version: "1", contentDigest: digit.repeat(64) } },
});
const a = member("ALPHA", "a"), b = member("BETA", "b");
const entry = "engram:example-catalog/ALPHA/entry/";
const x = { key: "engram:example-catalog/ALPHA/record/x", label: "Fern" };
const y = { key: "engram:example-catalog/BETA/record/y", label: "Oak" };
const block = (block: string) => ({ entry, block, shard: buildLexicalShard([]) });
const claim = (id: string) => ({ key: "engram:example-catalog/ALPHA/assertion/" + id,
  owner: entry, source: x.key, target: y.key, predicate: "near" });
const input: ProjectionInput = {
  partition: "garden", selectionDigest: "d".repeat(64), snapshot: "e".repeat(64), fence: "spring",
  members: [a, b], records: [x, y], lexical: [block("a"), block("b")], assertions: [claim("p"), claim("q")],
};

function emptyDriver(generation: string) {
  const head = vi.fn(async (_scope: unknown, _signal?: AbortSignal) => generation);
  const index = vi.fn(async (_batch: ReadBatch<unknown>) => []);
  const driver: ProjectionDriver = { head, replace: async () => {}, members: index, records: index,
    lexical: index, assertions: index, outgoing: index, incoming: index };
  return { driver, head, index };
}

describe("linked-projection-contract", () => {
  it("requires the reverse incident index even for a driver with forward reads", () => {
    type Incomplete = Omit<ProjectionDriver, "incoming">;
    expectTypeOf<Incomplete>().not.toExtend<ProjectionDriver>();
  });

  it.each([
    { partition: "" }, { fence: "" }, { members: [{ ...a, storeId: "" }, b] }, { lexical: [block("")] },
    { selectionDigest: "g".repeat(64) }, { snapshot: "e".repeat(63) },
    { selectionDigest: "" }, { snapshot: "" },
    { partition: ["garden"] }, { fence: true }, { members: [{ ...a, storeId: 1 }, b] },
    { lexical: [{ ...block("a"), block: ["a"] }] }, { lexical: [{ ...block("a"), block: 1n }] },
  ])("rejects malformed build metadata %#", async change => {
    const pending = buildProjection({ ...input, ...change } as ProjectionInput);
    await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
    await expect(pending).rejects.toHaveProperty("code", "invalid_input");
  });

  it("excludes extra source fields from storage and the generation", async () => {
    const wider = <T,>(row: T) => ({ ...row, privateField: "excluded" });
    const p = await buildProjection({ ...input, records: input.records.map(wider),
      lexical: input.lexical.map(wider), assertions: input.assertions.map(wider) });
    expect(p.header.generation).toBe("b5f699d930df9ca7b0c83a9399e55a196d798ac240af6eb9c44f12bcdeb0963e");
    expect(JSON.stringify(p)).not.toContain("privateField");
  });

  it("keeps optional assertion fields including empty strings", async () => {
    const optional = { status: "", evidence: "", qualifiers: { rank: 0, possible: false } };
    const p = await buildProjection({ ...input, assertions: [{ ...claim("p"), ...optional }] });
    expect(p.assertions[0]).toMatchObject(optional);
  });

  it.each([{ partition: "" }, { partition: ["garden"] }, { selectionDigest: "" },
    { selectionDigest: "D".repeat(64) }, { generation: "" }, { generation: "g".repeat(64) }])(
    "refuses malformed read scopes before contacting even a matching head %#", async change => {
      const set = { ...input, generation: "a".repeat(64), ...change } as ProjectionSet;
      const { driver, head } = emptyDriver(set.generation);
      const pending = projectionReader(driver, set).members([entry]);
      await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
      await expect(pending).rejects.toHaveProperty("code", "stale_snapshot");
      expect(head).not.toHaveBeenCalled();
    });

  it("passes the caller's signal to both head checks and all six indexes", async () => {
    const { signal } = new AbortController();
    const set = { partition: "garden", selectionDigest: "d".repeat(64), generation: "a".repeat(64) };
    const { driver, head, index } = emptyDriver(set.generation);
    const read = projectionReader(driver, set);
    for (const method of Object.values(read)) await method([], signal);
    expect(index).toHaveBeenCalledTimes(6);
    for (const [batch] of index.mock.calls) expect(batch.signal).toBe(signal);
    expect(head).toHaveBeenCalledTimes(12);
    for (const [, forwarded] of head.mock.calls) expect(forwarded).toBe(signal);
  });

  // Independent Node SHA-256 vectors over sorted v1 JSON, including derived entry keys.
  it("binds every table to the generation regardless of input order", async () => {
    const expected = "b5f699d930df9ca7b0c83a9399e55a196d798ac240af6eb9c44f12bcdeb0963e";
    const reversed = { ...input, members: [b, a], records: [y, x],
      lexical: [block("b"), block("a")], assertions: [claim("q"), claim("p")] };
    const projection = await buildProjection(input);
    expect(projection.header.generation).toBe(expected);
    expect(await buildProjection(reversed)).toStrictEqual(projection);
    expect(projection.records.map(r => r.key)).toEqual([x.key, y.key]);
    expect(projection.lexical.map(r => r.block)).toEqual(["a", "b"]);
    expect(projection.assertions.map(r => r.key)).toEqual([claim("p").key, claim("q").key]);
  });

  it.each([
    [{ fence: "winter" }, "d0ba77d8349d9362a6d67ae2aee149115596a640376f493409d4a7de4653be24"],
    [{ records: [{ ...x, label: "Pine" }, y] }, "f1f5e93509fea6b34f2a7a0316ee00ed36e19e265bb42082c2885ff2ad741ace"],
    [{ members: [{ ...a, storeId: "db/new" }, b] }, "508f0b9fb6f89b1ac6c58cf42e14d679020302ea0b59a35ef60c93cbbd6eff65"],
    [{ assertions: [claim("p")] }, "9922c1d154bbfa5f5bde711d4831ef7e5229cc4edc6d2152b5e41126279babe2"],
    [{ lexical: [block("a")] }, "9b93e93c5e612238d8cea0638633a0172833e8e803ba366c4320e6c001eac594"],
  ] as const)("binds content change %#", async (change, expected) => {
    expect((await buildProjection({ ...input, ...change })).header.generation).toBe(expected);
  });

  it("detaches staged rows from mutable caller data before hashing", async () => {
    const row = { ...x };
    const pending = buildProjection({ ...input, records: [row] });
    row.label = "changed";
    const projected = await pending;
    expect(projected.records[0]?.label).toBe("Fern");
    expect(Object.isFrozen(projected.records[0])).toBe(true);
    expect(Object.isFrozen(projected.lexical[0]?.shard.dictionary)).toBe(true);
  });

  it.each([
    { members: [a, b, { ...a, storeId: "other" }] },
    { lexical: [block("a"), block("a")] },
    { records: [x, x] },
    { records: [{ ...x, key: entry }] },
    { assertions: [{ ...claim("p"), key: x.key }] },
    { assertions: [{ ...claim("p"), owner: "engram:example-catalog/BETA/entry/" }] },
    { assertions: [claim("p"), claim("p")] },
    { lexical: [{ ...block("a"), entry: "engram:example-catalog/GAMMA/entry/" }] },
    { records: [{ ...x, key: "engram:example-catalog/GAMMA/record/x" }] },
    { records: [{ ...x, label: "\ud800" }] },
    { lexical: [{ ...block("a"), shard: buildLexicalShard([
      { key: y.key, sourceOrdinal: 0, name: "Oak", kind: "tree", extra: "" },
    ]) }] },
  ])("rejects duplicate or inconsistent rows %#", async change => {
    const pending = buildProjection({ ...input, ...change });
    await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
    await expect(pending).rejects.toHaveProperty("code", "integrity_failure");
  });
});
