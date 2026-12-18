import { DatabaseSync, StatementSync, hasNodeSqlite } from "./linked-sqlite-engine.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { buildProjection } from "../src/retrieval/linked/projection.js";
import { sqliteReader } from "../src/retrieval/linked/sqlite-read.js";
import { sqliteProjectionDriver } from "../src/retrieval/linked/sqlite-stage.js";
import { alpha, beta, gamma, claim, source, target, input, refused } from "./linked-sqlite-fixture.js";

const entries = [alpha, beta, gamma], keys = [source, target];
const block = { entry: alpha, block: "terms" };
async function setup() {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  const driver = sqliteProjectionDriver(db), p = await buildProjection(input);
  await driver.replace(p);
  return { db, driver, p, open: (scope: string[], set = p.header) => sqliteReader(db, set, scope, () => input.fence) };
}

describe.skipIf(!hasNodeSqlite)("linked-sqlite-scope", () => {
  it.each(entries)("requires the owner and both endpoints when excluding %s", async excluded => {
    const { open } = await setup();
    const scope = entries.filter(e => e !== excluded);
    const reader = open([...scope]);
    const sql = vi.spyOn(StatementSync.prototype, "all");
    onTestFinished(() => sql.mockRestore());
    expect(await reader.assertions([claim.key])).toEqual([]);
    expect(await reader.readIncident(keys, "out")).toEqual([]);
    expect(await reader.readIncident(keys, "in")).toEqual([]);
    expect(sql.mock.results.map(r => r.value)).toEqual([[], [], []]);
    expect((await reader.readDirectory(entries)).map(m => m.entry)).toEqual(scope);
    expect((await reader.readRecords(keys)).map(r => r.label)).toEqual(
      excluded === alpha ? ["Sprout"] : excluded === beta ? ["Seed"] : ["Seed", "Sprout"]);
    expect((await reader.readLexical(entries)).map(b => b.block)).toEqual(excluded === alpha ? [] : ["terms"]);
    expect((await reader.lexical([block])).map(b => b.block)).toEqual(excluded === alpha ? [] : ["terms"]);
    const result = await reader.walk(keys, { direction: "both" });
    expect(result.assertions).toEqual([]);
    expect(result.vertices.map(v => v.key)).toEqual(excluded === alpha ? [target] : excluded === beta ? [source] : keys);
  });

  it("allows a narrower walk scope and never widens the reader grant", async () => {
    const { open } = await setup();
    const reader = open([alpha, gamma]);
    expect((await reader.walk(keys, { scope: entries })).vertices.map(v => v.key)).toEqual([source]);
    expect((await reader.walk(keys, { scope: [beta] })).vertices).toEqual([]);
    expect((await open(entries).walk([source], { scope: [alpha, beta] })).assertions).toEqual([]);
    await refused(reader.walk(keys, { scope: [source] }), "invalid_input");
    await refused(reader.walk(keys, { scope: new Set(entries) as unknown as string[] }), "invalid_input");
    await refused(reader.readIncident(keys, "sideways" as "in"), "invalid_input");
  });

  it.each(["partition", "selection", "generation", "kind"])(
    "keeps %s isolated on both sides of the membership join", async field => {
      const { db, open } = await setup();
      const reader = open(entries);
      db.prepare("UPDATE linked_rows SET " + field + "='foreign' WHERE ref=?").run(alpha);
      expect(await reader.readRecords([source])).toEqual([]);
      db.prepare("UPDATE linked_rows SET " + field + "='foreign' WHERE ref=?").run(target);
      expect(await reader.readRecords([target])).toEqual([]);
    });

  it("requires the entire binding for records, blocks and declarations", async () => {
    const { db, open } = await setup();
    db.prepare("UPDATE linked_rows SET body=json_set(body, '$.binding.pin.version', '2') WHERE ref=?").run(alpha);
    const reader = open(entries);
    expect(await reader.readRecords([source])).toEqual([]);
    expect(await reader.lexical([block])).toEqual([]);
    expect(await reader.assertions([claim.key])).toEqual([]);
  });

  it("narrows incident SQL itself when a walk drops the owner or an endpoint", async () => {
    const { open } = await setup();
    const reader = open(entries);
    const sql = vi.spyOn(StatementSync.prototype, "all");
    onTestFinished(() => sql.mockRestore());
    for (const scope of [[alpha, beta], [alpha, gamma]]) {
      const result = await reader.walk([source], { scope, hops: 1 });
      expect(result.assertions).toEqual([]);
      expect(sql.mock.results.at(-1)?.value).toEqual([]);
    }
  });

  it("copies the authority scope, including an empty grant", async () => {
    const { open } = await setup(), grant: string[] = [];
    const read = open(grant);
    grant.push(...entries);
    expect(await read.readRecords(keys)).toEqual([]);
    expect(await read.readDirectory(entries)).toEqual([]);
    expect(await read.readLexical(entries)).toEqual([]);
    expect((await read.walk(keys)).vertices).toEqual([]);
  });

  it.each(entries)("erases %s and dependent rows on the next activation", async erased => {
    const { db, driver, open } = await setup();
    const next = await buildProjection({ ...input, assertions: [],
      members: input.members.filter((_, i) => entries[i] !== erased),
      records: input.records.filter((_, i) => entries[i] !== erased),
      lexical: input.lexical.filter(b => b.entry !== erased) });
    await driver.replace(next);
    const reader = open(entries, next.header);
    expect(await reader.readDirectory([erased])).toEqual([]);
    expect((await reader.readRecords(keys)).map(r => r.label)).toEqual(
      erased === alpha ? ["Sprout"] : erased === beta ? ["Seed"] : ["Seed", "Sprout"]);
    expect((await reader.readLexical(entries)).map(b => b.block)).toEqual(erased === alpha ? [] : ["terms"]);
    expect(await reader.readIncident(keys, "out")).toEqual([]);
    expect(await reader.readIncident(keys, "in")).toEqual([]);
    expect(await reader.assertions([claim.key])).toEqual([]);
    expect((await reader.walk([erased])).vertices).toEqual([]);
    expect(db.prepare("SELECT ref FROM linked_rows WHERE generation<>? OR ref=? OR kind='assertions'")
      .all(next.header.generation, erased)).toEqual([]);
  });

  it("does not borrow a missing membership from a sibling selection or partition", async () => {
    const { db, driver, open, p } = await setup();
    await driver.replace(await buildProjection({ ...input, partition: "garden" }));
    await driver.replace(await buildProjection({ ...input, selectionDigest: "3".repeat(64) }));
    db.prepare("DELETE FROM linked_rows WHERE generation=? AND ref=?").run(p.header.generation, alpha);
    const reader = open(entries);
    expect(await reader.readRecords([source])).toEqual([]);
    expect(await reader.lexical([block])).toEqual([]);
    expect(await reader.readIncident([target], "in")).toEqual([]);
  });
});
