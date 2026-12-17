import { DatabaseSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { describe, expect, it, onTestFinished } from "vitest";
import { buildProjection, projectionReader, type Projection } from "../src/retrieval/linked/projection.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { alpha, claim, source, target, input, original, refused } from "./linked-sqlite-fixture.js";

async function setup() {
  const db = new DatabaseSync(":memory:"), driver = sqliteProjectionDriver(db);
  onTestFinished(() => db.close());
  const p = await buildProjection(input);
  await driver.replace(p);
  const next = await buildProjection({ ...input, fence: "winter",
    records: [{ key: source, label: "Changed" }, input.records[1]!] });
  async function retained() {
    expect(db.isTransaction).toBe(false);
    expect(await driver.head(input)).toBe(original);
    const read = projectionReader(driver, p.header);
    expect((await read.records([source, target])).map(r => r.label)).toEqual(["Seed", "Sprout"]);
    expect((await read.members([alpha])).map(m => m.blocks)).toEqual([["terms"]]);
    expect((await read.lexical([{ entry: alpha, block: "terms" }])).map(b => b.shard.postings)).toEqual([[[0], [0]]]);
    expect((await read.outgoing([source])).map(a => a.status)).toEqual(["confirmed"]);
    expect(db.prepare("SELECT DISTINCT generation FROM linked_rows").all()).toEqual([{ generation: original }]);
    expect(db.prepare("SELECT count(*) AS n FROM linked_stage").get()).toEqual({ n: 0 });
    await refused(projectionReader(driver, next.header).records([source]), "stale_snapshot");
  }
  return { db, driver, next, retained };
}

describe.skipIf(!hasNodeSqlite)("linked-sqlite-activation", () => {
  it("refuses a forged generation, derived keys, membership and each incident pin", async () => {
    const { driver, next, retained } = await setup();
    const [a, b, c] = next.members, [x, y] = next.records, edge = next.assertions[0]!, block = next.lexical[0]!;
    const changes: Partial<Projection>[] = [
      { header: { ...next.header, generation: original } },
      { header: { ...next.header, version: 2 as 1 } },
      { records: [{ ...x!, label: "Forged" }, y!] },
      { records: [{ ...x!, localId: "wrong" }, y!] },
      { records: [{ ...x!, generation: original }, y!] },
      { records: [{ ...x!, entryPin: b!.binding }, y!] },
      { members: [{ ...a!, blocks: [] }, b!, c!] },
      { members: [a!, b!] },
      { lexical: [{ ...block, entryPin: b!.binding }] },
      { assertions: [{ ...edge, ownerPin: a!.binding }] },
      { assertions: [{ ...edge, sourcePin: b!.binding }] },
      { assertions: [{ ...edge, targetPin: c!.binding }] },
    ];
    for (const change of changes) {
      await refused(driver.replace({ ...next, ...change }), "integrity_failure");
      await retained();
    }
  });

  it("checks joins and shard contents even with a matching digest", async () => {
    const { driver, retained } = await setup();
    const block = input.lexical[0]!, binding = input.members[0]!.binding;
    for (const change of [
      { records: [{ ...input.records[0]!, label: 4 as unknown as string }, input.records[1]!] },
      { records: [input.records[1]!], assertions: [] },
      { assertions: [{ ...claim, predicate: "" }] },
      { assertions: [{ ...claim, source: source + "-missing" }] },
      { assertions: [{ ...claim, target: target + "-missing" }] },
      { lexical: [{ ...block, shard: { ...block.shard, postings: [] } }] },
      { members: [{ storeId: "invalid", binding: { ...binding, pin: { ...binding.pin, version: "*" } } },
        ...input.members.slice(1)] },
    ]) {
      await refused(driver.replace(await buildProjection({ ...input, ...change })), "integrity_failure");
      await retained();
    }
  });

  it("validates the actual staging table before publishing", async () => {
    const { db, driver, next, retained } = await setup();
    db.exec(`CREATE TEMP TRIGGER corrupt AFTER INSERT ON linked_stage WHEN NEW.kind = 'records'
      BEGIN UPDATE linked_stage SET body = '{}' WHERE rowid = NEW.rowid; END`);
    await refused(driver.replace(next), "integrity_failure");
    await retained();
  });

  it.each([
    "BEFORE INSERT ON linked_rows WHEN NEW.kind = 'records' BEGIN SELECT RAISE(IGNORE); END",
    "BEFORE UPDATE ON linked_heads BEGIN SELECT RAISE(IGNORE); END",
    "AFTER UPDATE ON linked_heads BEGIN SELECT RAISE(ROLLBACK, 'injected'); END",
  ])("handles skipped writes and automatic rollback %#", async sql => {
    const { db, driver, next, retained } = await setup();
    db.exec("CREATE TRIGGER interrupt " + sql);
    await refused(driver.replace(next), "unavailable_data");
    await retained();
  });

  it("preserves a transaction already owned by the caller", async () => {
    const { db, driver, next, retained } = await setup();
    db.exec("BEGIN");
    await refused(driver.replace(next), "unavailable_data");
    expect(db.isTransaction).toBe(true);
    db.exec("ROLLBACK");
    await retained();
  });

  it("rolls back an interrupted head switch and permits a retry", async () => {
    const { db, driver, next, retained } = await setup();
    db.exec(`CREATE TRIGGER interrupt AFTER UPDATE ON linked_heads
      BEGIN SELECT RAISE(ABORT, 'injected'); END`);
    await refused(driver.replace(next), "unavailable_data");
    await retained();
    db.exec("DROP TRIGGER interrupt");
    await driver.replace(next);
    expect((await projectionReader(driver, next.header).records([source])).map(r => r.label)).toEqual(["Changed"]);
  });
});
