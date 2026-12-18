import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { main } from "../src/cli.js";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { DatabaseSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { alpha, beta, gamma, input, original, source, target, refused } from "./linked-sqlite-fixture.js";

async function run(...args: string[]) {
  const argv = process.argv;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const exit = vi.spyOn(process, "exit").mockImplementation(() => { throw Error("unexpected exit"); });
  process.argv = ["node", "engram", "answer", "seed", "--json", ...args];
  try {
    await main();
    expect(log).toHaveBeenCalledTimes(1);
    return JSON.parse(log.mock.calls[0]![0]);
  } finally { process.argv = argv; log.mockRestore(); exit.mockRestore(); }
}

function host() {
  mkdirSync(".tmp", { recursive: true });
  const dir = mkdtempSync(resolve(".tmp/linked-answer-"));
  const locks = join(dir, "locks.json"), sqlite = join(dir, "store.db");
  vi.stubEnv("ENGRAM_LINKED_LOCKS", locks);
  vi.stubEnv("ENGRAM_POSTGRES_URL", undefined);
  onTestFinished(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
  const publish = (value: unknown) => writeFileSync(locks, JSON.stringify({ garden: value }));
  const { partition, snapshot, selectionDigest } = input;
  publish({ partition, snapshot, selectionDigest, generation: original, entries: [alpha], sqlite });
  return { sqlite, publish, dir, locks };
}

it.skipIf(!hasNodeSqlite)("linked-answer dispatches the CLI to the selected SQLite lock and restores SIGINT", async () => {
  const { sqlite, publish } = host();
  const db = new DatabaseSync(sqlite);
  const p = await buildProjection(input);
  try { await sqliteProjectionDriver(db).replace(p); } finally { db.close(); }
  publish({ ...p.header, entries: [alpha, beta, gamma], sqlite });
  const before = process.listeners("SIGINT");
  expect(await run("--ontology-set", "garden", "--store", "sqlite")).toMatchObject({
    schema: "engram_linked_evidence_v1", answer: null, seeds: [{ nodeId: source }],
    paths: [{ key: target, steps: [{ traversed: "out" }] }],
  });
  expect(process.listeners("SIGINT")).toEqual(before);
});

it("linked-answer retains the standalone graph CLI", async () => {
  const { dir } = host();
  const graph = join(dir, "graph.json");
  writeFileSync(graph, JSON.stringify({ nodes: [{ id: "seed", label: "Seed" }], links: [] }));
  expect(await run("--graph", graph)).toMatchObject({ schema: "engram_answer_pack_v1", answer: null });
});

it.each([
  ["--ontology-set", "garden"], ["--store", "sqlite"],
  ["--ontology-set", "garden", "--store", "memory"],
  ["--ontology-set", "garden", "--store", "sqlite", "--graph", "other"],
])("linked-answer refuses ambiguous or incomplete CLI mode %#", async (...args) => {
  host();
  await refused(run(...args), "invalid_input");
});

it("linked-answer refuses an unknown host lock before opening a database", async () => {
  host();
  await refused(run("--ontology-set", "../missing", "--store", "sqlite"), "unavailable_data");
});

it("linked-answer maps unreadable host settings to a typed refusal", async () => {
  const { locks } = host();
  writeFileSync(locks, "invalid");
  await refused(run("--ontology-set", "garden", "--store", "sqlite"), "unavailable_data");
});

it.skipIf(!hasNodeSqlite)("linked-answer rejects a revoked registry during a SQLite read", async () => {
  const { sqlite, publish } = host();
  const db = new DatabaseSync(sqlite);
  const p = await buildProjection(input);
  try { await sqliteProjectionDriver(db).replace(p); } finally { db.close(); }
  publish({ ...p.header, entries: [alpha, beta, gamma], sqlite });
  const { StatementSync } = await import("./linked-sqlite-engine.js");
  const original = StatementSync.prototype.all;
  const spy = vi.spyOn(StatementSync.prototype, "all").mockImplementationOnce(function (...args) {
    publish(null);
    return original.apply(this, args);
  });
  try { await refused(run("--ontology-set", "garden", "--store", "sqlite"), "stale_snapshot"); }
  finally { spy.mockRestore(); }
});

it("linked-answer requires an authorized lock and configured PostgreSQL host before connecting", async () => {
  host();
  const { Client } = await import("pg");
  const connect = vi.spyOn(Client.prototype, "connect").mockRejectedValue(new Error("unexpected connect"));
  const end = vi.spyOn(Client.prototype, "end").mockResolvedValue(undefined);
  try {
    await refused(run("--ontology-set", "garden", "--store", "postgres"), "unavailable_data");
    vi.stubEnv("ENGRAM_POSTGRES_URL", "postgres://unused/unused");
    await refused(run("--ontology-set", "unknown", "--store", "postgres"), "unavailable_data");
    expect(connect).not.toHaveBeenCalled();
  } finally { connect.mockRestore(); end.mockRestore(); }
});

it("linked-answer forwards SIGINT while connecting and releases the host client", async () => {
  const { publish } = host();
  const p = await buildProjection(input);
  publish({ ...p.header, entries: [alpha, beta, gamma], storeIds: [], erased: [] });
  vi.stubEnv("ENGRAM_POSTGRES_URL", "postgres://unused/unused");
  const { Client } = await import("pg");
  const previous = process.listeners("SIGINT");
  const connect = vi.spyOn(Client.prototype, "connect").mockImplementation(async () => {
    const handler = process.listeners("SIGINT").find(fn => !previous.includes(fn));
    handler?.("SIGINT");
  });
  const query = vi.spyOn(Client.prototype, "query").mockRejectedValue(new Error("unexpected query"));
  const end = vi.spyOn(Client.prototype, "end").mockResolvedValue(undefined);
  try {
    await refused(run("--ontology-set", "garden", "--store", "postgres"), "cancellation");
    expect(end).toHaveBeenCalledOnce();
    expect(query).not.toHaveBeenCalled();
    expect(process.listeners("SIGINT")).toEqual(previous);
  } finally { connect.mockRestore(); end.mockRestore(); query.mockRestore(); }
});
