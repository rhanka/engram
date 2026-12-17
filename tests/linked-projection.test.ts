import { describe, expect, it } from "vitest";
import { buildAssertionIndex } from "../src/retrieval/linked/assertions.js";
import { LinkedRefusal, type EntryPin } from "../src/retrieval/linked/index.js";
import { buildLexicalShard } from "../src/retrieval/linked/literal.js";
import { buildProjection, projectionReader, type ProjectionDriver, type Projection,
  type ProjectionSet, type ReadBatch } from "../src/retrieval/linked/projection.js";
import fixture from "./fixtures/linked/three-graphs.json";

const [alpha, beta, gamma] = fixture.entries.map(e => e.graph.key) as [string, string, string];
const pins = fixture.entries.map(e => e.binding as EntryPin);
const members = pins.map(binding => ({ binding, storeId: "local/" + binding.pin.id }));
const claim = fixture.entries[2]!.graph.assertions[0]!;
const { owner, source, target, status, evidence } = claim;
const records = fixture.entries.flatMap(e => e.graph.records);
const display = { key: source, name: "Seed", kind: "seed", sourceOrdinal: 7, extra: "green" };
const lexical = [{ entry: alpha, block: "terms", shard: buildLexicalShard([display]) }];
const scope = { partition: "orchard", selectionDigest: "1".repeat(64) };
const metadata = { ...scope, snapshot: "2".repeat(64), fence: "season" };

async function project() {
  const { assertions } = await buildAssertionIndex({ pins, stubs: [] }, [
    { id: "growth", owner, source_ref: source, target_ref: target, relation_type: "develops_into", status, evidence },
  ]);
  return buildProjection({ ...metadata, members: [...members].reverse(), records, lexical, assertions });
}

function index<T extends ProjectionSet, K>(rows: readonly T[], key: (row: T) => K) {
  const buckets = new Map<string, T[]>();
  function id(set: ProjectionSet, value: K) {
    return JSON.stringify([set.partition, set.selectionDigest, set.generation, value]);
  }
  for (const row of rows) {
    const k = id(row, key(row));
    buckets.set(k, [...(buckets.get(k) ?? []), row]);
  }
  return async (batch: ReadBatch<K>) => batch.keys.flatMap(k => buckets.get(id(batch, k)) ?? []);
}

function memory(projection: Projection) {
  let active: string | undefined;
  const indexes = (p: Projection) => ({
    members: index(p.members, r => r.entry),
    records: index(p.records, r => r.key),
    lexical: index(p.lexical, r => ({ entry: r.entry, block: r.block })),
    assertions: index(p.assertions, r => r.key),
    outgoing: index(p.assertions, r => r.source),
    incoming: index(p.assertions, r => r.target),
  });
  const driver: ProjectionDriver = {
    ...indexes(projection),
    async replace(next) {
      Object.assign(driver, indexes(next));
      active = next.header.generation;
    },
    async head(key) {
      if (key.partition === scope.partition && key.selectionDigest === scope.selectionDigest) return active;
      return undefined;
    },
  };
  return driver;
}

async function refused(pending: Promise<unknown>, code: "stale_snapshot" | "integrity_failure") {
  await expect(pending).rejects.toBeInstanceOf(LinkedRefusal);
  await expect(pending).rejects.toHaveProperty("code", code);
}

describe("linked-projection", () => {
  it("scopes sorted membership, records, postings and cross claims to a set", async () => {
    const p = await project();
    const set = { ...scope, generation: "dbcf27c27b4204f99737a89cb9db76132bd3b0463ca87e282cd8e251618c14dd" };
    expect(p.header).toStrictEqual({ ...metadata, version: 1, generation: set.generation });
    expect(p.members).toStrictEqual([alpha, beta, gamma].map((entry, i) => ({ ...set, entry, ...members[i] })));
    expect(p.records).toStrictEqual([
      { ...set, key: source, localId: "seed", label: "Seed", entryPin: pins[0] },
      { ...set, key: target, localId: "sprout", label: "Sprout", entryPin: pins[1] },
    ]);
    expect(p.lexical).toStrictEqual([{ ...set, entry: alpha, block: "terms", entryPin: pins[0],
      shard: { rows: [display], dictionary: ["green", "seed"], postings: [[0], [0]] } }]);
    expect(p.assertions).toStrictEqual([{ ...set, ...claim, ownerPin: pins[2], sourcePin: pins[0], targetPin: pins[1] }]);
  });

  it.each(["ALPHA", "BETA", "GAMMA"])("requires the %s binding even for an assertion alone", id =>
    refused(buildProjection({ ...metadata, members: members.filter(m => m.binding.pin.id !== id),
      records: [], lexical: [], assertions: [claim] }), "integrity_failure"));

  it("answers batches by generation and by either endpoint without reversing the claim", async () => {
    const p = await project(), driver = memory(p);
    await driver.replace(p);
    const read = projectionReader(driver, p.header);
    expect(await read.members([gamma, beta])).toEqual([p.members[2], p.members[1]]);
    expect(await read.records([source, target])).toEqual(p.records);
    expect(await read.lexical([{ entry: alpha, block: "terms" }])).toEqual(p.lexical);
    expect(await read.assertions([claim.key])).toEqual(p.assertions);
    expect(await read.outgoing([source])).toEqual(p.assertions);
    expect(await read.incoming([target])).toEqual(p.assertions);
    expect(await read.incoming([source])).toEqual([]);
    expect(await read.outgoing([target])).toEqual([]);
  });

  it("refuses absent, foreign and superseded heads before any indexed read", async () => {
    const p = await project(), driver = memory(p);
    driver.records = async () => { throw new Error("stale batch ran"); };
    const read = projectionReader(driver, p.header);
    await refused(read.records([source]), "stale_snapshot");
    await refused(projectionReader(driver, scope as ProjectionSet).records([source]), "stale_snapshot");
    await driver.replace(p);
    driver.records = async () => { throw new Error("stale batch ran"); };
    for (const change of [{ partition: "elsewhere" }, { selectionDigest: "0".repeat(64) }, { generation: "f".repeat(64) }]) {
      await refused(projectionReader(driver, { ...p.header, ...change }).records([source]), "stale_snapshot");
    }
    const next = await buildProjection({ ...metadata, members, records, lexical, assertions: [] });
    await driver.replace(next);
    expect(await projectionReader(driver, next.header).members([alpha])).toStrictEqual([
      { ...scope, generation: "0b6c3240f031f48c062d12673937d5f5e0d7d52950090e56ce94a60152423991",
        entry: alpha, ...members[0] },
    ]);
    expect(await projectionReader(driver, next.header).incoming([target])).toEqual([]);
    await refused(read.records([source]), "stale_snapshot");
  });

  it.each([{ partition: "elsewhere" }, { selectionDigest: "3".repeat(64) }, { generation: "4".repeat(64) }])(
    "rejects a mixed batch even when the head remains stable %#", async change => {
      const p = await project(), driver = memory(p);
      await driver.replace(p);
      driver.records = async () => [p.records[0]!, { ...p.records[1]!, ...change }];
      await refused(projectionReader(driver, p.header).records([source, target]), "stale_snapshot");
    });

  it("discards lexical hits if the active generation changes during a batch", async () => {
    const p = await project(), driver = memory(p);
    await driver.replace(p);
    driver.lexical = async () => {
      await driver.replace(await buildProjection({ ...metadata, members, records, lexical, assertions: [] }));
      return p.lexical;
    };
    await refused(projectionReader(driver, p.header).lexical([{ entry: alpha, block: "terms" }]), "stale_snapshot");
  });
});
