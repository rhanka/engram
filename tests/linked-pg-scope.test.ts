import { expect, it } from "vitest";
import { LinkedRefusal, type EntryPin } from "../src/retrieval/linked/index.js";
import { pgRead } from "../src/retrieval/linked/pg-read.js";
import { pgStage } from "../src/retrieval/linked/pg-stage.js";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import fixture from "./fixtures/linked/three-graphs.json";

const partition = "garden's plot", selectionDigest = "a".repeat(64), generation = "b".repeat(64);
const set = { partition, selectionDigest, generation };
const [alpha, beta, gamma] = fixture.entries.map(e => e.graph.key) as [string, string, string];
const claim = fixture.entries[2]!.graph.assertions[0]!;
const { source, target } = claim;
const storeIds = ["db/'a", "db/b", "db/g"], fence = "season's end";
const erased = [gamma, source, target, claim.key];
const access = { storeIds, erased, fence };

it("linked-pg-scope binds principal stores and erasures for owners, endpoints, assertions and shards", async () => {
  const queries: string[] = [];
  const calls: unknown[] = [];
  await pgRead({ async query(sql, values) {
    if (sql.startsWith("WITH")) {
      queries.push(sql);
      calls.push(values?.slice(0, 5));
    }
    return { rows: sql.startsWith("SELECT") ? [{ generation }] : [] };
  } }, set, async scope => {
    expect(scope).toStrictEqual({ partition, selectionDigest });
    return access;
  }, async read => {
    await read.members([gamma]);
    await read.records([target]);
    await read.lexical([{ entry: alpha, block: "'terms" }]);
    await read.assertions([claim.key]);
    await read.outgoing([source]);
    await read.incoming([target]);
  });
  expect(calls).toEqual(Array(6).fill([partition, selectionDigest, generation, storeIds, erased]));
  for (const sql of queries) {
    expect(sql).toContain("partition=$1 AND data->>'selectionDigest'=$2 AND data->>'generation'=$3");
    expect(sql).toContain("data->>'storeId'=ANY($4::text[]) AND NOT (key=ANY($5::text[]))");
    for (const value of [partition, ...storeIds, ...erased, "'terms"]) expect(sql).not.toContain(value);
  }
  expect(queries[1]).toContain("NOT (t.key=ANY($5::text[]))");
  expect(queries[2]).toContain("m.data->'blocks' ? t.block");
  expect(queries[2]).toContain("j->>'key'=ANY($5::text[])");
  expect(queries[2]).toContain("NOT EXISTS (SELECT FROM a WHERE a.key=j->>'key')");
  for (const sql of queries.slice(2)) {
    expect(sql).toContain("o.key=t.owner AND o.pin=t.owner_pin");
    expect(sql).toContain("s.pin=t.source_pin");
    expect(sql).toContain("d.pin=t.target_pin");
    expect(sql).toContain("NOT (ARRAY[t.key,t.source,t.target] && $5::text[])");
  }
});

it.skipIf(!process.env.GRAPHIFY_TEST_POSTGRES_URL)("filters live rows and detects a concurrent switch on PostgreSQL", async () => {
  const { Client } = await import("pg");
  const connect = () => new Client({ connectionString: process.env.GRAPHIFY_TEST_POSTGRES_URL });
  const reader = connect(), writer = connect();
  const schema = `"linked_read_${crypto.randomUUID()}"`;
  await writer.connect();
  try {
    await writer.query(`CREATE SCHEMA ${schema}`);
    try {
      await reader.connect();
      for (const client of [reader, writer]) await client.query(`SET search_path TO ${schema}`);
      const members = fixture.entries.map((e, i) => ({ binding: e.binding as EntryPin, storeId: storeIds[i]! }));
      const records = fixture.entries.flatMap(e => e.graph.records);
      const block = (entry: string, key: string) => ({ entry, block: "terms", shard: {
        rows: [{ key, sourceOrdinal: 0, name: "Seed", kind: "seed", extra: "" }],
        dictionary: ["seed"], postings: [[0]],
      } });
      const data = { partition, selectionDigest, snapshot: "d".repeat(64), fence, members, records,
        assertions: [claim], lexical: [block(alpha, source), block(gamma, claim.key)] };
      const first = await buildProjection(data);
      const stage = pgStage(writer);
      await stage.replace(first);
      for (const [scope, grant] of [
        [{ ...first.header, partition: "other" }, access],
        [{ ...first.header, selectionDigest: "c".repeat(64) }, access],
        [first.header, { ...access, fence: "changed" }],
      ] as const) {
        const denied = pgRead(reader, scope, async () => grant, read => read.members([alpha]));
        await expect(denied).rejects.toBeInstanceOf(LinkedRefusal);
        await expect(denied).rejects.toHaveProperty("code", "stale_snapshot");
      }
      for (const [hidden, removed] of [[[], []], [[source], []], [[target], []], [[claim.key], []],
        [[gamma], []], [[alpha], []], [[beta], []], [[], [0]], [[], [1]], [[], [2]]] as [string[], number[]][]) {
        const allowed = storeIds.filter((_, i) => !removed.includes(i));
        const result = await pgRead(reader, first.header, async () => ({ fence, storeIds: allowed, erased: hidden }),
          async read => ({
            directory: (await read.members([gamma, beta, alpha])).map(m => m.entry),
            keys: (await read.records([target, source])).map(r => r.key),
            blocks: (await read.lexical([alpha, beta, gamma].map(entry => ({ entry, block: "terms" })))).map(b => b.entry),
            direct: (await read.assertions([claim.key])).map(a => a.key),
            forward: (await read.outgoing([source])).map(a => a.target),
            reverse: (await read.incoming([target])).map(a => a.source),
          }));
        const live = hidden.length + removed.length === 0;
        const visible = (entry: string, i: number) => !hidden.includes(entry) && !removed.includes(i);
        const seed = visible(alpha, 0) && !hidden.includes(source);
        const sprout = visible(beta, 1) && !hidden.includes(target);
        expect(result).toEqual({
          directory: [gamma, beta, alpha].filter((e, i) => visible(e, 2 - i)),
          keys: [...sprout ? [target] : [], ...seed ? [source] : []],
          blocks: [...seed ? [alpha] : [], ...live ? [gamma] : []],
          direct: live ? [claim.key] : [], forward: live ? [target] : [], reverse: live ? [source] : [],
        });
      }
      let observed: string | undefined;
      const pending = pgRead(reader, first.header, async () => ({ fence, storeIds, erased: [] }), async read => {
        await read.records([source]);
        await stage.replace(await buildProjection({ ...data, snapshot: "e".repeat(64) }));
        observed = await pgStage(reader).head(first.header);
        return read.incoming([target]);
      });
      await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
      await expect(pending).rejects.toHaveProperty("code", "stale_snapshot");
      expect(observed).toBe("e69db651221629bcfebdd7a1dcb7c5c7e6d11d03d541678f95fa97ccb80fcba2");
    } finally {
      await reader.end();
      await writer.query(`DROP SCHEMA ${schema} CASCADE`);
    }
  } finally {
    await writer.end();
  }
});
