import { DatabaseSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { describe, expect, it, vi } from "vitest";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { buildProjection, projectionReader, type Projection, type ProjectionDriver,
  type ReadBatch } from "../src/retrieval/linked/projection.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { alpha, beta, gamma, claim, source, target, input, original, refused } from "./linked-sqlite-fixture.js";

function memory(p: Projection): ProjectionDriver {
  const index = <T, K = string>(rows: readonly T[], matches: (row: T, key: K) => boolean) =>
    async ({ keys }: ReadBatch<K>) => keys.flatMap(key => rows.filter(row => matches(row, key)));
  return {
    async replace() {}, async head() { return original; },
    members: index(p.members, (r, k) => r.entry === k),
    records: index(p.records, (r, k) => r.key === k),
    lexical: index(p.lexical, (r, k) => r.entry === k.entry && r.block === k.block),
    assertions: index(p.assertions, (r, k) => r.key === k),
    outgoing: index(p.assertions, (r, k) => r.source === k),
    incoming: index(p.assertions, (r, k) => r.target === k),
  };
}

describe.skipIf(!hasNodeSqlite)("linked-sqlite-stage", () => {
  it("matches the fixture at all six indexes without preparing statements during reads", async ({ onTestFinished }) => {
    const db = new DatabaseSync(":memory:");
    onTestFinished(() => db.close());
    const driver = sqliteProjectionDriver(db), p = await buildProjection(input);
    expect(await driver.head(input)).toBeUndefined();
    await driver.replace(p);
    expect(await driver.head(input)).toBe(original);
    const read = projectionReader(sqliteProjectionDriver(db), p.header);
    const prepare = vi.spyOn(db, "prepare");
    const fake = projectionReader(memory(p), p.header);
    const entries = [gamma, beta, alpha], keys = [target, source, target];
    const blocks = [{ block: "terms", entry: beta }, { block: "terms", entry: alpha }];
    const members = await read.members(entries), records = await read.records(keys), lexical = await read.lexical(blocks);
    expect(members).toStrictEqual(await fake.members(entries));
    expect(members.map(m => [m.storeId, m.blocks])).toEqual([
      ["local/GAMMA", []], ["local/BETA", []], ["local/ALPHA", ["terms"]],
    ]);
    expect(records).toStrictEqual(await fake.records(keys));
    expect(records.map(r => r.label)).toEqual(["Sprout", "Seed", "Sprout"]);
    expect(lexical).toStrictEqual(await fake.lexical(blocks));
    expect(lexical.map(r => r.shard.dictionary)).toEqual([["green", "seed"]]);
    for (const [method, refs] of [["assertions", [claim.key]], ["incoming", [target]], ["outgoing", [source]]] as const) {
      const rows = await read[method](refs);
      expect(rows).toStrictEqual(await fake[method](refs));
      expect(rows.map(r => [r.predicate, r.ownerPin.pin.id, r.sourcePin.pin.id, r.targetPin.pin.id]))
        .toEqual([["develops_into", "GAMMA", "ALPHA", "BETA"]]);
    }
    expect(await read.incoming([source])).toEqual([]);
    expect(await read.outgoing([target])).toEqual([]);
    expect(await read.records([])).toEqual([]);
    expect(prepare).toHaveBeenCalledTimes(0);
    const signal = AbortSignal.abort();
    await refused(driver.head(input, signal), "cancellation");
    await refused(driver.incoming({ ...p.header, keys: [target], signal }), "cancellation");
  });

  it("accepts presentation and entry endpoints and retains canonical incident order", async ({ onTestFinished }) => {
    const db = new DatabaseSync(":memory:");
    onTestFinished(() => db.close());
    const driver = sqliteProjectionDriver(db);
    const key = "engram:example-catalog/ALPHA/presentation/card", block = 'a"b/雪';
    const shard = buildLexicalShard([{ key, name: "Card", kind: "page", extra: "", sourceOrdinal: 0 }]);
    const p = await buildProjection({ ...input, records: [], lexical: [{ entry: alpha, block, shard }],
      assertions: ["z", "a"].map(id => ({ ...claim, key: claim.key + id, source: key, target: beta, evidence: id })) });
    await driver.replace(p);
    const read = projectionReader(driver, p.header);
    expect((await read.lexical([{ entry: alpha, block }])).map(b => b.block)).toEqual(['a"b/雪']);
    expect((await read.incoming([beta, beta])).map(r => r.evidence)).toEqual(["a", "z", "a", "z"]);
    expect((await read.outgoing([key])).map(r => r.evidence)).toEqual(["a", "z"]);
  });

  it("replaces only the intended head, including on an idempotent retry", async ({ onTestFinished }) => {
    const db = new DatabaseSync(":memory:");
    onTestFinished(() => db.close());
    const driver = sqliteProjectionDriver(db), p = await buildProjection(input);
    const other = await buildProjection({ ...input, partition: "elsewhere" });
    const sibling = await buildProjection({ ...input, selectionDigest: "3".repeat(64) });
    const next = await buildProjection({ ...input, assertions: [] });
    for (const set of [p, other, sibling, next, next]) await driver.replace(set);
    expect(await driver.head(input)).toBe("0b6c3240f031f48c062d12673937d5f5e0d7d52950090e56ce94a60152423991");
    expect(await projectionReader(driver, next.header).outgoing([source])).toEqual([]);
    await refused(projectionReader(driver, p.header).records([source]), "stale_snapshot");
    for (const set of [other, sibling]) {
      const rows = await projectionReader(driver, set.header).incoming([target]);
      expect(rows.map(r => r.evidence)).toEqual(["observation-1"]);
    }
  });
});
