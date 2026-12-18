import { expect, it } from "vitest";
import { answerLinked } from "../src/linked-answer.js";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import { pgStage } from "../src/retrieval/linked/pg-stage.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { DatabaseSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { alpha, beta, gamma, input, source, target, refused } from "./linked-sqlite-fixture.js";

const entries = [alpha, beta, gamma];
const access = { fence: input.fence, storeIds: input.members.map(m => m.storeId), erased: [] };

it("linked-answer discards PostgreSQL results aborted at final authorization", async () => {
  const p = await buildProjection(input);
  const lock = { ...p.header, entries };
  const cancel = new AbortController();
  let checks = 0;
  const authorize = async () => {
    if (++checks === 2) cancel.abort();
    return access;
  };
  const client = { async query(sql: string) {
    if (sql.startsWith("SELECT generation")) return { rows: [{ generation: lock.generation }] };
    const rows = sql.includes("FROM m t") ? p.members : sql.includes("t.block=k.block") ? p.lexical : [];
    return { rows: rows.map((data, ord) => ({ data, ord })) };
  } };
  await refused(answerLinked("seed", lock, { store: "postgres", client, authorize },
    { hops: 0, signal: cancel.signal }), "cancellation");
  expect(checks).toBe(2);
});

it.skipIf(!hasNodeSqlite || !Object.hasOwn(process.env, "GRAPHIFY_TEST_POSTGRES_URL"))(
  "linked-answer compares real PostgreSQL and SQLite evidence on the same generation", async () => {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: process.env.GRAPHIFY_TEST_POSTGRES_URL });
    const schema = `"linked_answer_${crypto.randomUUID()}"`;
    const db = new DatabaseSync(":memory:");
    try {
      await client.connect();
      await client.query(`CREATE SCHEMA ${schema}`);
      try {
        await client.query(`SET search_path TO ${schema}`);
        const p = await buildProjection(input);
        const lock = { ...p.header, entries };
        await pgStage(client).replace(p);
        await sqliteProjectionDriver(db).replace(p);
        const postgres = { store: "postgres" as const, client, authorize: async () => access };
        const sqlite = { store: "sqlite" as const, db, entries, currentFence: () => input.fence };
        const expected = {
          schema: "engram_linked_evidence_v1", answer: null, complete: true, reasons: [],
          seeds: [{ nodeId: source, fusedRank: 1 }], coverage: { searchableRecords: 1, walkableSubjects: 2 },
          paths: [{ key: target, steps: [{ traversed: "out", assertion: { owner: gamma, evidence: "observation-1" } }] }],
        };
        const left = await answerLinked("seed", lock, sqlite);
        const right = await answerLinked("seed", lock, postgres);
        expect(left).toMatchObject(expected);
        expect(right).toStrictEqual(left);
        await refused(answerLinked("seed", lock, { ...postgres,
          authorize: async () => ({ ...access, erased: [source] }) }), "unavailable_data");
      } finally { await client.query(`DROP SCHEMA ${schema} CASCADE`); }
    } finally { db.close(); await client.end(); }
  });

it("linked-answer reads a PostgreSQL frontier inside the transaction and rechecks the head", async () => {
  const p = await buildProjection(input);
  const sqlCalls: string[] = [], batches: unknown[] = [];
  const client = { async query(sql: string, values?: unknown[]) {
    sqlCalls.push(sql);
    if (sql.startsWith("SELECT generation")) return { rows: [{ generation: p.header.generation }] };
    if (!sql.startsWith("WITH")) return { rows: [] };
    batches.push(values![5]);
    const rows = sql.includes("FROM m t") ? p.members :
      sql.includes("t.block=k.block") ? p.lexical :
      p.assertions.filter(a => (values![5] as string[]).includes(sql.includes("t.source=k.id") ? a.source : a.target));
    return { rows: rows.map((data, ord) => ({ data, ord })) };
  } };
  const backend = { store: "postgres" as const, client, authorize: async () => access };
  const pack = await answerLinked("seed", { ...p.header, entries }, backend);
  expect(pack).toMatchObject({
    snapshot: "2".repeat(64), answer: null, seeds: [{ nodeId: source, fusedScore: 2 / 61 }],
    paths: [{ key: target, score: 0.4096385056387013, steps: [{ reached: target, traversed: "out",
      assertion: { owner: gamma, predicate: "develops_into" } }] }],
  });
  expect(batches).toEqual([[alpha, beta, gamma], [alpha], [source], [source], [target], [target]]);
  expect(sqlCalls[0]).toBe("BEGIN ISOLATION LEVEL REPEATABLE READ");
  expect(sqlCalls.at(-2)).toBe("COMMIT");
  expect(sqlCalls.at(-1)).toMatch(/^SELECT generation FROM linked_heads/);
});
