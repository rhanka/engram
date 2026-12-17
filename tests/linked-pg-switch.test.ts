import { expect, it } from "vitest";
import { LinkedRefusal, type EntryPin } from "../src/retrieval/linked/index.js";
import { pgStage } from "../src/retrieval/linked/pg-stage.js";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import fixture from "./fixtures/linked/three-graphs.json";

const input = { partition: "garden", selectionDigest: "d".repeat(64), snapshot: "e".repeat(64),
  fence: "spring", members: [], records: [], lexical: [], assertions: [] };
const prior = "3808987a0498ec7933898772c35ea676442b9ab5ef7ed3ea87f7f437c80261fe";
const next = "99532f6443d631fe237ca42853f5504d2c6f754f00ea5d2dfacca4db374b62bf";

async function refused(pending: Promise<unknown>, code: string) {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toHaveProperty("code", code);
}

it.each([
  ["switch", "unavailable_data"], ["wrong head", "integrity_failure"],
  ["validation", "integrity_failure"], ["missing result", "integrity_failure"],
  ["conflict", "integrity_failure"], ["stage", "unavailable_data"], ["commit", "unavailable_data"],
])("linked-pg-switch rolls back on %s and retains the previous generation", async (failure, code) => {
  let active = prior, saved = "", switched = false;
  const calls: string[] = [];
  const driver = pgStage({ async query(sql, params) {
    calls.push(sql);
    if (sql === "BEGIN") saved = active;
    if (sql === "ROLLBACK") active = saved;
    if (sql.startsWith("INSERT INTO ") && failure === "conflict") throw Object.assign(new Error(), { code: "23505" });
    if (sql.startsWith("INSERT INTO ") && failure === "stage") throw new Error();
    if (sql.startsWith("WITH m")) return { rows: failure === "missing result" ? [] : [{ valid: failure !== "validation" }] };
    if (sql.startsWith("INSERT INTO linked_heads")) {
      active = String(params![2]);
      switched = true;
      if (failure === "switch") throw new Error();
      if (failure === "wrong head") return { rows: [{ generation: prior }] };
    }
    if (sql === "COMMIT" && failure === "commit") throw new Error();
    return { rows: [{ generation: active }] };
  } });
  const replacement = await buildProjection({ ...input, fence: "winter" });
  expect(replacement.header.generation).toBe(next);
  await refused(driver.replace(replacement), code);
  expect(switched).toBe(["switch", "wrong head", "commit"].includes(failure));
  expect(calls.filter(sql => ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql))).toEqual(
    failure === "commit" ? ["BEGIN", "COMMIT", "ROLLBACK"] : ["BEGIN", "ROLLBACK"]);
  expect(calls.at(-1)).toBe("ROLLBACK");
  expect(await driver.head(input)).toBe(prior);
});

it("returns no head before initialization and refuses a failed read", async () => {
  for (const code of ["42P01", "08006"]) {
    const driver = pgStage({ async query() { throw Object.assign(new Error(), { code }); } });
    if (code === "42P01") expect(await driver.head(input)).toBeUndefined();
    else await refused(driver.head(input), "unavailable_data");
  }
});

it("refuses an aborted head check before querying", async () => {
  const calls: string[] = [];
  const driver = pgStage({ async query(sql) { calls.push(sql); return { rows: [] }; } });
  await refused(driver.head(input, AbortSignal.abort()), "cancellation");
  expect(calls).toEqual([]);
});

it.skipIf(!process.env.GRAPHIFY_TEST_POSTGRES_URL)("publishes and rolls back on PostgreSQL", async () => {
  const { Client } = await import("pg");
  const client = new Client({ connectionString: process.env.GRAPHIFY_TEST_POSTGRES_URL });
  const schema = `"linked_test_${crypto.randomUUID()}"`;
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    try {
      await client.query(`SET search_path TO ${schema}`);
      const driver = pgStage(client);
      expect(await driver.head(input)).toBeUndefined();
      const first = await buildProjection(input);
      await driver.replace(first);
      expect(await driver.head(input)).toBe(prior);
      const records = fixture.entries.flatMap(e => e.graph.records);
      const members = fixture.entries.map(e => ({ binding: e.binding as EntryPin, storeId: e.binding.pin.id }));
      const claim = fixture.entries[2]!.graph.assertions[0]!;
      const entry = fixture.entries[0]!.graph.key;
      const row = { key: claim.source, name: "Seed", kind: "seed", sourceOrdinal: 0, extra: "" };
      const lexical = [{ entry, block: "terms", shard: { rows: [row], dictionary: ["seed"], postings: [[0]] } }];
      const data = { ...input, members, records, lexical, assertions: [claim, { ...claim,
        key: claim.key + "-entry", source: entry, target: fixture.entries[1]!.graph.key }] };
      for (const change of [{ records: records.slice(0, 1) }, { records: records.slice(1) },
        { assertions: [], records: [] }]) {
        await refused(driver.replace(await buildProjection({ ...data, ...change })), "integrity_failure");
        expect(await driver.head(input)).toBe(prior);
      }
      const replacement = await buildProjection(data);
      await client.query(`ALTER TABLE linked_heads ADD CONSTRAINT pinned CHECK (generation='${prior}')`);
      await refused(driver.replace(replacement), "unavailable_data");
      expect(await driver.head(input)).toBe(prior);
      await client.query("ALTER TABLE linked_heads DROP CONSTRAINT pinned");
      await driver.replace(replacement);
      await driver.replace(replacement);
      expect(await driver.head(input)).toBe("b24f58355ddab4da1104da233ab06912057a4efcb59d3adf0197646d98cfdb76");
      expect(await driver.head({ ...input, partition: "other" })).toBeUndefined();
      expect(await driver.head({ ...input, selectionDigest: "a".repeat(64) })).toBeUndefined();
    } finally {
      await client.query(`DROP SCHEMA ${schema} CASCADE`);
    }
  } finally {
    await client.end();
  }
});

it("discards a head result after cancellation", async () => {
  const controller = new AbortController();
  const driver = pgStage({ async query() {
    controller.abort();
    return { rows: [{ generation: prior }] };
  } });
  await refused(driver.head(input, controller.signal), "cancellation");
});

it("distinguishes an empty scope from an invalid stored generation", async () => {
  const empty = pgStage({ async query() { return { rows: [] }; } });
  expect(await empty.head(input)).toBeUndefined();
  const malformed = pgStage({ async query() { return { rows: [{ generation: "invalid" }] }; } });
  await refused(malformed.head(input), "integrity_failure");
});
