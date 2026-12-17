import { expect, it } from "vitest";
import { LinkedRefusal, type EntryPin } from "../src/retrieval/linked/index.js";
import { pgStage, pgTables } from "../src/retrieval/linked/pg-stage.js";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import fixture from "./fixtures/linked/three-graphs.json";

const partition = "orchard", selectionDigest = "1".repeat(64);
const generation = "dbcf27c27b4204f99737a89cb9db76132bd3b0463ca87e282cd8e251618c14dd";
const meta = { partition, selectionDigest, snapshot: "2".repeat(64), fence: "season" };
const members = fixture.entries.map(e => ({ binding: e.binding as EntryPin, storeId: "local/" + e.binding.pin.id }));
const records = fixture.entries.flatMap(e => e.graph.records);
const assertions = fixture.entries[2]!.graph.assertions;
const display = { key: records[0]!.key, name: "Seed", kind: "seed", sourceOrdinal: 7, extra: "green" };
const lexical = [{ entry: fixture.entries[0]!.graph.key, block: "terms",
  shard: { rows: [display], dictionary: ["green", "seed"], postings: [[0], [0]] } }];
const input = { ...meta, members, records, assertions, lexical };
const suffix = "288nwntCBPmXN6icudt2EyvTsEY8qH4oLNjiUWGMFN0";
const m = `"linked_members_${suffix}"`, r = `"linked_records_${suffix}"`;
const l = `"linked_lexical_${suffix}"`, a = `"linked_assertions_${suffix}"`;
const shard = { dictionary: ["green", "seed"], postings: [[0], [0]],
  rows: [{ extra: "green", key: records[0]!.key, kind: "seed", name: "Seed", sourceOrdinal: 7 }] };
const columns = 'partition text COLLATE "C", key text COLLATE "C", data jsonb NOT NULL';
const validation = `WITH m AS (SELECT key, data->'binding' AS pin, data->'blocks' AS blocks FROM ${m} WHERE partition=$1),
r AS (SELECT t.key, m.pin FROM ${r} t JOIN m ON m.pin=t.data->'entryPin' WHERE t.partition=$1),
l AS (SELECT t.data, m.pin FROM ${l} t JOIN m ON m.key=t.key AND m.pin=t.data->'entryPin'
  AND m.blocks ? t.block WHERE t.partition=$1),
a AS (SELECT t.* FROM ${a} t JOIN m ON m.key=t.owner AND m.pin=t.owner_pin WHERE t.partition=$1),
vertices AS (SELECT key, pin FROM m UNION ALL SELECT key, pin FROM r UNION ALL SELECT key, owner_pin FROM a
  UNION ALL SELECT j->>'key', pin FROM l, jsonb_array_elements(data->'shard'->'rows') j
  WHERE split_part(j->>'key','/',3)='presentation')
SELECT (SELECT count(*) FROM m)=$2 AND (SELECT count(*) FROM r)=$3 AND (SELECT count(*) FROM l)=$4
  AND (SELECT count(*) FROM a WHERE EXISTS (SELECT FROM vertices WHERE key=a.source AND pin=a.source_pin)
    AND EXISTS (SELECT FROM vertices WHERE key=a.target AND pin=a.target_pin))=$5
  AND NOT EXISTS (SELECT FROM l, jsonb_array_elements(data->'shard'->'rows') j
    WHERE NOT EXISTS (SELECT FROM vertices WHERE key=j->>'key' AND pin=l.pin)) AS valid`;

it("linked-pg-stage issues the complete parameterized publication transaction", async () => {
  const calls: unknown[] = [];
  const driver = pgStage({ async query(sql, params) {
    calls.push([sql, params]);
    return { rows: [{ valid: true, generation }] };
  } });
  await driver.replace(await buildProjection(input));
  expect(await driver.head(meta)).toBe(generation);
  const scope = { partition, selectionDigest, generation };
  const [alpha, beta, gamma] = members.map(row => row.binding);
  const insert = " FROM jsonb_array_elements($2::jsonb) j EXCEPT SELECT * FROM ";
  expect(calls).toStrictEqual([
    ["BEGIN", undefined],
    ['CREATE TABLE IF NOT EXISTS linked_heads (partition text COLLATE "C", selection text COLLATE "C", generation text NOT NULL, header jsonb NOT NULL, PRIMARY KEY(partition, selection))', undefined],
    [`CREATE TABLE IF NOT EXISTS ${m} (${columns}, PRIMARY KEY(partition, key))`, undefined],
    [`CREATE TABLE IF NOT EXISTS ${r} (${columns}, PRIMARY KEY(partition, key))`, undefined],
    [`CREATE TABLE IF NOT EXISTS ${l} (${columns}, block text COLLATE "C", PRIMARY KEY(partition, key, block))`, undefined],
    [`CREATE TABLE IF NOT EXISTS ${a} (${columns}, source text COLLATE "C", target text COLLATE "C", owner text COLLATE "C", owner_pin jsonb, source_pin jsonb, target_pin jsonb, PRIMARY KEY(partition, key))`, undefined],
    [`CREATE INDEX IF NOT EXISTS "linked_source_${suffix}" ON ${a} (partition, source) INCLUDE (key, owner, owner_pin, source_pin, target_pin)`, undefined],
    [`CREATE INDEX IF NOT EXISTS "linked_target_${suffix}" ON ${a} (partition, target) INCLUDE (key, owner, owner_pin, source_pin, target_pin)`, undefined],
    [`INSERT INTO ${m} SELECT $1, j->>'entry', j` + insert + m + " WHERE partition=$1",
      [partition, JSON.stringify(members.map(({ binding, storeId }, i) =>
        ({ binding, entry: fixture.entries[i]!.graph.key, storeId, blocks: i ? [] : ["terms"], ...scope })))]],
    [`INSERT INTO ${r} SELECT $1, j->>'key', j` + insert + r + " WHERE partition=$1", [partition, JSON.stringify([
      { ...records[0], localId: "seed", entryPin: alpha, ...scope },
      { ...records[1], localId: "sprout", entryPin: beta, ...scope },
    ])]],
    [`INSERT INTO ${l} SELECT $1, j->>'entry', j, j->>'block'` + insert + l + " WHERE partition=$1",
      [partition, JSON.stringify([{ block: "terms", entry: fixture.entries[0]!.graph.key, shard, entryPin: alpha, ...scope }])]],
    [`INSERT INTO ${a} SELECT $1, j->>'key', j, j->>'source', j->>'target', j->>'owner', j->'ownerPin', j->'sourcePin', j->'targetPin'` + insert + a + " WHERE partition=$1",
      [partition, JSON.stringify([{ ...assertions[0], ownerPin: gamma, sourcePin: alpha, targetPin: beta, ...scope }])]],
    [validation, [partition, 3, 2, 1, 1]],
    [`INSERT INTO linked_heads VALUES ($1, $2, $3, $4)
ON CONFLICT (partition, selection) DO UPDATE SET generation=excluded.generation, header=excluded.header
RETURNING generation`, [partition, selectionDigest, generation, JSON.stringify({ version: 1, ...meta, generation })]],
    ["COMMIT", undefined],
    ["SELECT generation FROM linked_heads WHERE partition=$1 AND selection=$2", [partition, selectionDigest]],
  ]);
});

it.each(["scope", "blocks", "ownerPin", "sourcePin", "targetPin", "digest"])(
  "refuses a forged %s before staging", async field => {
    const p = structuredClone(await buildProjection(input));
    const patch = field === "scope" ? [p.records[0], { partition: "elsewhere" }]
      : field === "blocks" ? [p.members[0], { blocks: [] }]
      : field === "digest" ? [p.header, { generation: "f".repeat(64) }]
      : [p.assertions[0], { [field]: p.members[field === "sourcePin" ? 1 : 0]!.binding }];
    Object.assign(patch[0]!, patch[1]);
    const calls: string[] = [];
    const pending = pgStage({ async query(sql) { calls.push(sql); return { rows: [] }; } }).replace(p);
    await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
    await expect(pending).rejects.toHaveProperty("code", "integrity_failure");
    expect(calls).toEqual([]);
  });

it("rejects a noncanonical name before hex decoding can truncate it", () => {
  const bad = () => pgTables(generation + "g");
  expect(bad).toThrow(LinkedRefusal);
  expect(bad).toThrow(expect.objectContaining({ code: "invalid_input" }));
});

it("refuses a non-boolean validation result and hides rollback errors", async () => {
  for (const rollbackFails of [false, true]) {
    const driver = pgStage({ async query(sql) {
      if (sql === "ROLLBACK" && rollbackFails) throw new Error();
      return { rows: [{ valid: "false", generation }] };
    } });
    const pending = driver.replace(await buildProjection(input));
    await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
    await expect(pending).rejects.toHaveProperty("code", rollbackFails ? "unavailable_data" : "integrity_failure");
  }
});
