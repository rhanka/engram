import { DatabaseSync, StatementSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { buildAssertionIndex } from "../src/retrieval/linked/assertions.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { buildProjection, projectionReader, type Projection, type ProjectionDriver,
  type ReadBatch } from "../src/retrieval/linked/projection.js";
import { sqliteReader } from "../src/retrieval/linked/sqlite-read.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { walk, type WalkSource } from "../src/retrieval/linked/walk.js";
import { alpha, beta, gamma, claim, source, target, input, original } from "./linked-sqlite-fixture.js";

const entries = [gamma, beta, alpha];
async function setup(data = input) {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  const p = await buildProjection(data);
  await sqliteProjectionDriver(db).replace(p);
  return { p, reader: sqliteReader(db, p.header, entries, () => data.fence) };
}

function memory(p: Projection) {
  const select = <T, K = string>(rows: readonly T[], matches: (r: T, k: K) => boolean) =>
    async ({ keys }: ReadBatch<K>) => keys.flatMap(k => rows.filter(r => matches(r, k)));
  const driver: ProjectionDriver = {
    async head() { return original; }, async replace() {},
    members: select(p.members, (r, k) => r.entry === k),
    records: select(p.records, (r, k) => r.key === k),
    lexical: select(p.lexical, (r, k) => r.entry === k.entry && r.block === k.block),
    assertions: select(p.assertions, (r, k) => r.key === k),
    outgoing: select(p.assertions, (r, k) => r.source === k),
    incoming: select(p.assertions, (r, k) => r.target === k),
  };
  return projectionReader(driver, p.header);
}

describe.skipIf(!hasNodeSqlite)("linked-sqlite-read", () => {
  it("matches the in-memory batches, preserving key order and multiplicity", async () => {
    const { reader, p } = await setup(), fake = memory(p);
    const keys = [target, source, target], ids = [claim.key, claim.key];
    const members = await reader.readDirectory(entries);
    expect(members).toStrictEqual(await fake.members(entries));
    expect(members.map(m => m.blocks)).toEqual([[], [], ["terms"]]);
    const rows = await reader.readRecords(keys);
    expect(rows).toStrictEqual(await fake.records(keys));
    expect(rows.map(r => r.label)).toEqual(["Sprout", "Seed", "Sprout"]);
    const terms = await reader.readLexical(entries);
    expect(terms).toStrictEqual(await fake.lexical([{ entry: alpha, block: "terms" }]));
    expect(terms.map(t => t.shard.dictionary)).toEqual([["green", "seed"]]);
    const edges = await reader.assertions(ids);
    expect(edges).toStrictEqual(await fake.assertions(ids));
    expect(edges.map(e => e.evidence)).toEqual(["observation-1", "observation-1"]);
    for (const [direction, method, count] of [["in", "incoming", 2], ["out", "outgoing", 1]] as const) {
      const result = await reader.readIncident(keys, direction);
      expect(result).toStrictEqual(await fake[method](keys));
      expect(result.map(e => e.predicate)).toEqual(Array(count).fill("develops_into"));
    }
    expect(await reader.readRecords([])).toEqual([]);
  });

  it("fetches each lexical inventory once in first-seen entry order and sorted block order", async () => {
    const empty = buildLexicalShard([]);
    const { reader } = await setup({ ...input, lexical: [...input.lexical,
      { entry: alpha, block: '"first"', shard: empty }, { entry: beta, block: "terms", shard: empty }] });
    const calls = vi.spyOn(StatementSync.prototype, "all");
    onTestFinished(() => calls.mockRestore());
    const rows = await reader.readLexical([beta, alpha, beta, alpha, beta]);
    expect(rows.map(r => [r.entry, r.block])).toEqual([[beta, "terms"], [alpha, '"first"'], [alpha, "terms"]]);
    expect(calls).toHaveBeenCalledTimes(2);
    expect(calls.mock.results.map(call => call.value.length)).toEqual([2, 3]);
  });

  it.each(["out", "in"] as const)("matches the literal path and independent memory walk %s", async direction => {
    const { reader } = await setup();
    const [seed, reached] = direction === "out" ? [source, target] : [target, source];
    const visit = { reached, traversed: direction, assertion: {
      key: "engram:example-catalog/GAMMA/assertion/growth", owner: gamma, source, target,
      predicate: "develops_into", status: "confirmed", evidence: "observation-1",
    } };
    const expected = { snapshot: "2".repeat(64), complete: true, partial: false, reasons: [], assertions: [visit],
      vertices: [{ key: seed, distance: 0, seedRank: 0, path: [] },
        { key: reached, distance: 1, seedRank: 0, path: [visit] }] };
    const graph: WalkSource = {
      snapshot: input.snapshot, blocks: () => [{ owner: gamma, block: "links" }],
      read: () => buildAssertionIndex({ pins: input.members.map(m => m.binding), stubs: [] }, [
        { ...claim, id: "growth", source_ref: source, relation_type: "develops_into", target_ref: target },
      ]),
    };
    const result = await reader.walk([seed], { direction });
    expect(result).toStrictEqual(expected);
    expect(result).toStrictEqual(await walk(graph, [seed], { direction }));
  });

  it("reads a new frontier for a reverse second hop and preserves the stored endpoints", async () => {
    const other = { ...claim, key: "engram:example-catalog/BETA/assertion/second",
      owner: beta, source: gamma, predicate: "describes" };
    const { reader } = await setup({ ...input, assertions: [other, claim] });
    const result = await reader.walk([source], { direction: "both" });
    const first = { assertion: claim, traversed: "out", reached: target };
    const second = { assertion: other, traversed: "in", reached: gamma };
    expect(result.assertions).toStrictEqual([first, second]);
    expect(result.vertices).toStrictEqual([
      { key: source, seedRank: 0, distance: 0, path: [] },
      { key: target, seedRank: 0, distance: 1, path: [first] },
      { key: gamma, seedRank: 0, distance: 2, path: [first, second] },
    ]);
  });

  it("shares both incident batches across owners and frontier keys", async () => {
    const local = { ...claim, owner: alpha, key: "engram:example-catalog/ALPHA/assertion/bud",
      predicate: "buds", qualifiers: { rank: 1 } };
    const { reader } = await setup({ ...input, assertions: [claim, local] });
    const calls = vi.spyOn(StatementSync.prototype, "all");
    onTestFinished(() => calls.mockRestore());
    const result = await reader.walk([target, source], { direction: "both", hops: 1 });
    expect(result.assertions).toStrictEqual([local, claim].map(assertion => ({ assertion, reached: source, traversed: "in" })));
    expect(calls).toHaveBeenCalledTimes(3);
  });
});
