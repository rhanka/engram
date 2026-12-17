import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import { sqliteReader } from "../src/retrieval/linked/sqlite-read.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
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

describe("linked-sqlite-stale", () => {
  it.each([{ partition: "other" }, { selectionDigest: "4".repeat(64) }, { generation: "5".repeat(64) }])(
    "rejects opening a missing head tuple %#", async change => {
      const { db, p } = await setup();
      await refused(Promise.resolve().then(() =>
        sqliteReader(db, { ...p.header, ...change }, entries, () => input.fence)), "stale_snapshot");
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
