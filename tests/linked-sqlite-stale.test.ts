import { DatabaseSync, StatementSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import { sqliteReader } from "../src/retrieval/linked/sqlite-read.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import type { WalkOptions } from "../src/retrieval/linked/walk.js";
import { alpha, beta, gamma, claim, source, target, input, refused } from "./linked-sqlite-fixture.js";

const entries = [alpha, beta, gamma];
async function setup() {
  const db = new DatabaseSync(":memory:"), driver = sqliteProjectionDriver(db);
  onTestFinished(() => db.close());
  const p = await buildProjection(input);
  await driver.replace(p);
  const open = (fence = () => input.fence) => sqliteReader(db, p.header, entries, fence);
  return { driver, open, db, p };
}

describe.skipIf(!hasNodeSqlite)("linked-sqlite-stale", () => {
  it.each([{ partition: "other" }, { selectionDigest: "4".repeat(64) }, { generation: "5".repeat(64) }])(
    "rejects opening a missing head tuple %#", async change => {
      const { db, p } = await setup();
      await refused(Promise.resolve().then(() =>
        sqliteReader(db, { ...p.header, ...change }, entries, () => input.fence)), "stale_snapshot");
    });

  it("refuses to open inside a caller transaction before schema setup or head lookup", async () => {
    const { db, open } = await setup();
    db.exec("BEGIN");
    const exec = vi.spyOn(db, "exec"), prepare = vi.spyOn(db, "prepare");
    await refused(Promise.resolve().then(() => open()), "unavailable_data");
    expect(exec).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(db.isTransaction).toBe(true);
    db.exec("ROLLBACK");
  });

  it.each([
    { options: null }, { options: 1 }, { options: [] },
    // Shadow Array.prototype.entries so the numeric limit check cannot mask the array guard.
    { options: Object.assign([], { entries: 1 }) },
    { options: { hops: -1 } }, { options: { hops: 1.5 } }, { options: { hops: 5 } },
    { options: { direction: "sideways" } }, { options: { signal: {} } },
    { options: { scope: [source] } }, { options: { scope: null } },
    { options: { predicates: "p" } }, { options: { statuses: [false] } },
  ])("rejects invalid walk options %# ($options) before checking a stale head or transaction", async ({ options }) => {
    const { db, open } = await setup(), reader = open(() => "revoked");
    const get = vi.spyOn(StatementSync.prototype, "get"), all = vi.spyOn(StatementSync.prototype, "all");
    onTestFinished(() => { get.mockRestore(); all.mockRestore(); });
    const attempt = () => reader.walk([source], options as WalkOptions);
    await refused(attempt(), "invalid_input");
    expect(get).not.toHaveBeenCalled();
    expect(all).not.toHaveBeenCalled();
    db.exec("BEGIN");
    await refused(attempt(), "invalid_input");
    db.exec("ROLLBACK");
  });

  it("checks the seed list and cancellation before touching a caller transaction", async () => {
    const { db, open } = await setup(), reader = open();
    db.exec("BEGIN");
    await refused(reader.walk(source as unknown as string[]), "invalid_input");
    await refused(reader.walk([source], { signal: AbortSignal.abort() }), "cancellation");
    db.exec("ROLLBACK");
  });

  it("refuses reads under a caller's transaction without ending it", async () => {
    const { db, open } = await setup(), reader = open();
    db.exec("BEGIN");
    await refused(reader.readRecords([source]), "unavailable_data");
    expect(db.isTransaction).toBe(true);
    db.exec("ROLLBACK");
  });

  it("refuses every old read after switching generations in the same scope", async () => {
    const { driver, open, db } = await setup(), old = open();
    expect((await old.readRecords([source])).map(r => r.label)).toEqual(["Seed"]);
    const next = await buildProjection({ ...input, records: [{ key: source, label: "Root" }, input.records[1]!] });
    await driver.replace(next);
    for (const read of [
      () => old.readDirectory(entries), () => old.readLexical(entries), () => old.readRecords([source]),
      () => old.assertions([claim.key]), () => old.readIncident([source], "out"), () => old.readIncident([target], "in"),
      () => old.walk([source]), () => old.walk([], { hops: 0 }),
    ]) await refused(read(), "stale_snapshot");
    const active = sqliteReader(db, next.header, entries, () => input.fence);
    expect((await active.readRecords([source])).map(r => r.label)).toEqual(["Root"]);
  });

  it("discards lexical results on a live fence change during the block batch", async () => {
    const { open } = await setup();
    let checks = 0;
    const reader = open(() => ++checks < 4 ? input.fence : "revoked");
    await refused(reader.readLexical(entries), "stale_snapshot");
  });

  it("checks authority after traversal even for a seed-only walk", async () => {
    const { open } = await setup();
    let checks = 0;
    const reader = open(() => ++checks <= 2 ? input.fence : "revoked");
    await refused(reader.walk([source], { hops: 0 }), "stale_snapshot");
  });

  it("propagates cancellation for batches and walks", async () => {
    const { open } = await setup(), reader = open(), signal = AbortSignal.abort();
    await refused(reader.readRecords([source], signal), "cancellation");
    await refused(reader.readIncident([target], "in", signal), "cancellation");
    await refused(reader.readLexical(entries, signal), "cancellation");
    await refused(reader.walk([source], { signal }), "cancellation");
  });
});
