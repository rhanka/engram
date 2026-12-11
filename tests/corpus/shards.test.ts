import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Endianness } from "apache-arrow/fb/endianness";
import { Footer } from "apache-arrow/fb/footer";
import { Message } from "apache-arrow/fb/message";
import { RecordBatch } from "apache-arrow/fb/record-batch";
import { ByteBuffer } from "flatbuffers";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { bindArrowProfile, type BoundArrowProfile } from "../../src/corpus/arrow.js";
import { stageKitTree } from "../../src/corpus/contract-assets.js";
import { writeCorpusShards, type CorpusTables } from "../../src/corpus/shards.js";
import { golden, readCorpusShard, replayL04 } from "./l04-replay.js";

const labels = ["A", "B"] as const;
let profile: BoundArrowProfile;
let root: string;
let kit: string;

beforeAll(async () => {
  kit = mkdtempSync(join(tmpdir(), "p13-kit-"));
  stageKitTree({ repoRoot: fileURLToPath(new URL("../../", import.meta.url)), kitDir: kit });
  profile = await bindArrowProfile(kit);
});
afterAll(() => {
  rmSync(kit, { recursive: true, force: true });
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "p13-shards-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const bytesAt = (table: string, shard: number, directory = root) => readFileSync(join(directory, table, `shard-${shard}.arrow`));
const decode = (table: string, shard: number, directory = root) => readCorpusShard(profile, profile.byName.get(table)!, bytesAt(table, shard, directory));
const entities = (...ids: string[]) => ({ entities: ids.map((entity_id) => ({ ...golden.releases.A.rows["entities"]![0]!, entity_id })) });

const footerOf = (bytes: Buffer) => {
  const offset = bytes.length - 10 - bytes.readInt32LE(bytes.length - 10);
  return Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(offset)));
};

/** Assert every record-batch message in one IPC file is metadata V5 with no compression. Returns the batch count inspected. */
const assertEveryBatchV5Uncompressed = (bytes: Buffer): number => {
  const footer = footerOf(bytes);
  expect(footer.version()).toBe(profile.arrow.MetadataVersion.V5);
  const count = footer.recordBatchesLength();
  for (let index = 0; index < count; index++) {
    const messageOffset = Number(footer.recordBatches(index)!.offset());
    expect(bytes.readInt32LE(messageOffset)).toBe(-1);
    const message = Message.getRootAsMessage(new ByteBuffer(bytes.subarray(messageOffset + 8)));
    expect(message.version()).toBe(profile.arrow.MetadataVersion.V5);
    expect(message.header(new RecordBatch())?.compression()).toBeNull();
  }
  return count;
};

interface CatalogueRow { role: string; shard: number; path: string; schema_version: number; rows: string }
const catalogueOf = (files: readonly CatalogueRow[]): CatalogueRow[] =>
  files.map(({ role, shard, path, schema_version, rows }) => ({ role, shard, path, schema_version, rows }));

/** Independently computed catalogue: UTF-8 canonical primary-key sort, then row i to shard i mod 2. */
const expectedCatalogue = (tables: CorpusTables): CatalogueRow[] => {
  const expected: CatalogueRow[] = [];
  for (const table of profile.tables) {
    const input = tables[table.name] ?? [];
    const key = (row: (typeof input)[number]) => Buffer.from(JSON.stringify(table.primaryKey.map((field) => row[field])));
    const sorted = [...input].sort((a, b) => Buffer.compare(key(a), key(b)));
    for (const shard of [0, 1]) {
      expected.push({
        role: table.name, shard, path: `${table.name}/shard-${shard}.arrow`,
        schema_version: profile.descriptor.schemaMajor,
        rows: String(sorted.filter((_, index) => index % 2 === shard).length),
      });
    }
  }
  return expected;
};

const reversedTables = (tables: CorpusTables): CorpusTables =>
  Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, [...rows].reverse()]));
const rotatedTables = (tables: CorpusTables, by = 1): CorpusTables =>
  Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, [...rows.slice(by), ...rows.slice(0, by)]]));

/** Write every permutation variant and require all 24 files and the returned catalogue to be byte-identical. */
const expectByteIdentical = (variants: CorpusTables[], prefix: string) => {
  const outputs = variants.map((tables, index) => writeCorpusShards(profile, join(root, `${prefix}-${index}`), tables));
  expect(outputs[0]).toHaveLength(24);
  for (const file of outputs[0]!) {
    const first = readFileSync(join(root, `${prefix}-0`, file.path));
    for (let index = 1; index < variants.length; index++) {
      expect(readFileSync(join(root, `${prefix}-${index}`, file.path))).toEqual(first);
    }
  }
  for (const output of outputs.slice(1)) {
    expect(output).toEqual(outputs[0]);
  }
};

it("each table is sorted by the UTF-8 bytes of the canonical primary-key array; "
  + "row i goes to shard i mod 2 and keeps its order within the shard", () => {
  writeCorpusShards(profile, root, entities("𐀀", '"', "z", "\uE000", "A", "é"));
  expect(decode("entities", 0).map((row) => row["entity_id"])).toEqual(["A", "z", "\uE000"]);
  expect(decode("entities", 1).map((row) => row["entity_id"])).toEqual(['"', "é", "𐀀"]);
  const directory = join(root, "golden");
  writeCorpusShards(profile, directory, golden.releases.A.rows);
  for (const table of profile.tables) {
    const input = golden.releases.A.rows[table.name]!;
    const key = (row: typeof input[number]) => Buffer.from(JSON.stringify(table.primaryKey.map((field) => row[field])));
    const sorted = [...input].sort((a, b) => Buffer.compare(key(a), key(b)));
    for (const shard of [0, 1]) {
      expect(decode(table.name, shard, directory)).toEqual(sorted.filter((_, index) => index % 2 === shard));
    }
  }
});

it("both files of every table are written as <table>/shard-0.arrow and <table>/shard-1.arrow, "
  + "an empty table included, as uncompressed little-endian Arrow IPC File V5", () => {
  const files = writeCorpusShards(profile, root, entities("a", "b"));
  expect(catalogueOf(files)).toEqual(expectedCatalogue(entities("a", "b")));
  expect(readdirSync(root).sort()).toEqual(profile.tables.map(({ name }) => name).sort());
  for (const { name, schema } of profile.tables) {
    expect(readdirSync(join(root, name)).sort()).toEqual(["shard-0.arrow", "shard-1.arrow"]);
    for (const shard of [0, 1]) {
      const bytes = bytesAt(name, shard);
      expect(bytes.subarray(0, 6).toString()).toBe("ARROW1");
      expect(bytes.subarray(-6).toString()).toBe("ARROW1");
      const footer = footerOf(bytes);
      expect(footer.version()).toBe(profile.arrow.MetadataVersion.V5);
      expect(footer.schema()?.endianness()).toBe(Endianness.Little);
      expect(footer.dictionariesLength()).toBe(0);
      const ipc = profile.arrow.RecordBatchReader.from(bytes).open();
      expect(ipc.schema.metadata).toEqual(schema.metadata);
      expect(ipc.schema.fields.map((field) => field.toString())).toEqual(schema.fields.map((field) => field.toString()));
      const decodedRows = decode(name, shard);
      expect(decodedRows).toHaveLength(name === "entities" ? 1 : 0);
      const inspected = assertEveryBatchV5Uncompressed(bytes);
      expect(inspected).toBe(name === "entities" ? 1 : 0);
      const readerRows = [...profile.arrow.RecordBatchReader.from(bytesAt(name, shard))]
        .reduce((sum, batch) => sum + batch.numRows, 0);
      expect(readerRows).toBe(decodedRows.length);
    }
  }
});

it("a record batch holds at most 64 rows: the 65th row of one shard starts a new batch", () => {
  const ids = Array.from({ length: 130 }, (_, index) => String(index).padStart(3, "0"));
  expect(new Set(ids).size).toBe(130);
  const input = entities(...ids);
  const files = writeCorpusShards(profile, root, input);
  const sizes = (shard: number) => [...profile.arrow.RecordBatchReader.from(bytesAt("entities", shard))].map(({ numRows }) => numRows);
  expect(sizes(0)).toEqual([64, 1]);
  expect(sizes(1)).toEqual([64, 1]);
  const table = profile.byName.get("entities")!;
  const key = (row: (typeof input.entities)[number]) => Buffer.from(JSON.stringify(table.primaryKey.map((field) => row[field])));
  const sorted = [...input.entities].sort((a, b) => Buffer.compare(key(a), key(b)));
  for (const shard of [0, 1]) {
    const expectedPks = sorted.filter((_, index) => index % 2 === shard)
      .map((row) => table.primaryKey.map((field) => row[field]));
    const decodedPks = decode("entities", shard).map((row) => table.primaryKey.map((field) => row[field]));
    expect(decodedPks).toEqual(expectedPks);
    expect(decodedPks).toHaveLength(65);
    expect(assertEveryBatchV5Uncompressed(bytesAt("entities", shard))).toBe(2);
  }
  expect(catalogueOf(files)).toEqual(expectedCatalogue(input));
});

it("the bytes of all 24 files are identical for any order of the input rows", () => {
  for (const label of labels) {
    const input = golden.releases[label].rows;
    expectByteIdentical([input, reversedTables(input), rotatedTables(input)], `golden-${label}`);
  }
  const emptyVariant = { ...golden.releases.A.rows, hyperedges: [] };
  expectByteIdentical([emptyVariant, reversedTables(emptyVariant), rotatedTables(emptyVariant)], "empty-hyperedges");
  const ids = Array.from({ length: 130 }, (_, index) => String(index).padStart(3, "0"));
  const multi = entities(...ids);
  expectByteIdentical([multi, reversedTables(multi), rotatedTables(multi, 65), rotatedTables(multi, 1)], "multi-batch");
});

it("the replay adapter feeds the twelve golden tables of L04 release A and of release B to the writer, "
  + "35 rows each, and the decoded rows equal /releases/{A,B}/rows", () => {
  for (const label of labels) {
    const { directory, tables, envelope } = replayL04(profile, root, label);
    const { rows, manifest } = golden.releases[label];
    expect(Object.keys(tables)).toHaveLength(12);
    expect(Object.values(tables).flat()).toHaveLength(35);
    for (const { name } of profile.tables) {
      expect(tables[name]).toEqual(rows[name]);
    }
    expect(envelope).toMatchObject({
      source_plan: manifest.source_plan, source_versions: manifest.source_versions, split_manifest: manifest.split_manifest,
      policies: manifest.policies, lifecycle: manifest.lifecycle, producer_versions: manifest.producer_versions,
      cursor_by_authority: manifest.body.cursor_by_authority, ontology: manifest.body.ontology, producer: manifest.producer, release_label: label,
    });
    expect(envelope.files).toHaveLength(24);
    for (const { path, bytes, sha256 } of envelope.files) {
      const ipc = readFileSync(join(directory, path));
      expect(String(ipc.length)).toBe(bytes);
      expect(sha256).toBe(`sha256:${createHash("sha256").update(ipc).digest("hex")}`);
    }
    expect(profile.descriptor.schemaMajor).toBe(1);
    expect(catalogueOf(envelope.files)).toEqual(expectedCatalogue(rows));
    expect(catalogueOf(envelope.files)).toEqual(catalogueOf(manifest.files));
    let inspectedTotal = 0;
    for (const file of envelope.files) {
      const inspected = assertEveryBatchV5Uncompressed(readFileSync(join(directory, file.path)));
      expect(inspected).toBe(Math.ceil(Number(file.rows) / 64));
      inspectedTotal += inspected;
      expect(decode(file.role, file.shard, directory)).toHaveLength(Number(file.rows));
    }
    expect(inspectedTotal).toBe(24);
  }
  const single = entities("only");
  const singleDirectory = join(root, "single");
  const singleFiles = writeCorpusShards(profile, singleDirectory, single);
  expect(catalogueOf(singleFiles)).toEqual(expectedCatalogue(single));
  expect(catalogueOf(singleFiles).find((file) => file.role === "entities" && file.shard === 1)).toEqual({
    role: "entities", shard: 1, path: "entities/shard-1.arrow", schema_version: 1, rows: "0",
  });
  expect(decode("entities", 1, singleDirectory)).toHaveLength(0);
  expect(assertEveryBatchV5Uncompressed(bytesAt("entities", 1, singleDirectory))).toBe(0);
});

it("the replay covers the multibyte literal, the null offset, the cross-shard mapping, the unresolved reference, "
  + "the two supports and both kinds of hyperedge", () => {
  for (const label of labels) {
    const { directory, tables } = replayL04(profile, root, label);
    if (label === "A") {
      expect(tables["assertions"]).toContainEqual(expect.objectContaining({ literal_bytes: golden.unicode.sliceBase64url }));
    }
    expect(tables["evidence"]).toContainEqual(expect.objectContaining({ start: null, end: null }));
    expect(decode("entity_mappings", 0, directory)).toContainEqual(expect.objectContaining({ mapping_id: "alias-redirect", canonical_id: "dispatch" }));
    expect(decode("entities", 1, directory)).toContainEqual(expect.objectContaining({ entity_id: "dispatch" }));
    expect(tables["entity_mappings"]).toContainEqual(expect.objectContaining({ kind: "unlinked", canonical_id: null }));
    expect(tables["mentions"]).toContainEqual(expect.objectContaining({ status: "ambiguous" }));
    const supports = tables["assertions"]!.filter((row) => row["subject_id"] === "dispatch" && row["predicate"] === "default_backend");
    expect(supports).toHaveLength(2);
    expect(supports[0]!["fact_key"]).toBe(supports[1]!["fact_key"]);
    expect(supports[0]!["assertion_id"]).not.toBe(supports[1]!["assertion_id"]);
    expect(tables["hyperedges"]!.map((row) => row["kind"]).sort()).toEqual(["ast", "semantic"]);
  }
});

it("a physical null has a null bitmap entry; decoded 64-bit integers are canonical decimal strings, "
  + "binary is unpadded base64url and logical JSON columns are parsed values", () => {
  const goldenRows = golden.releases.A.rows;
  const assertions = [{ ...goldenRows["assertions"]![0]!, valid_from_ms: "-9223372036854775808", qualifiers: "[]" }];
  const evidence = [{ ...goldenRows["evidence"]!.find((row) => row["start"] === null)!, end: "18446744073709551615" }];
  writeCorpusShards(profile, root, { assertions, evidence });
  const physical = profile.arrow.tableFromIPC(bytesAt("evidence", 0)).getChild("start")!;
  expect(physical.data[0]!.nullBitmap[0]! & 1).toBe(0);
  expect(physical.data[0]!.nullBitmap.byteLength).toBeGreaterThan(0);
  expect(decode("evidence", 0)[0]).toMatchObject({ start: null, end: "18446744073709551615", locator: { line: 1 } });
  expect(decode("assertions", 0)[0]).toMatchObject({ valid_from_ms: "-9223372036854775808", literal_bytes: "8J-UkWXMgQ", qualifiers: [] });
});

it("canonical physical values are rejected when non-canonical: padded base64url, non-canonical decimals, "
  + "a negative UInt64 and signed or unsigned overflow", () => {
  const assertion = golden.releases.A.rows["assertions"]![0]!;
  const evidence = golden.releases.A.rows["evidence"]!.find((row) => row["start"] === null)!;
  const cases: [CorpusTables, RegExp][] = [
    [{ assertions: [{ ...assertion, literal_bytes: "8J-UkWXMgQ==" }] }, /Invalid Binary value for literal_bytes/],
    [{ assertions: [{ ...assertion, valid_from_ms: "01" }] }, /Invalid Int64 value for valid_from_ms/],
    [{ assertions: [{ ...assertion, valid_from_ms: "-0" }] }, /Invalid Int64 value for valid_from_ms/],
    [{ assertions: [{ ...assertion, valid_from_ms: "+1" }] }, /Invalid Int64 value for valid_from_ms/],
    [{ evidence: [{ ...evidence, end: "01" }] }, /Invalid UInt64 value for end/],
    [{ evidence: [{ ...evidence, end: "-1" }] }, /Invalid UInt64 value for end/],
    [{ assertions: [{ ...assertion, valid_from_ms: "9223372036854775808" }] }, /Invalid Int64 value for valid_from_ms/],
    [{ assertions: [{ ...assertion, valid_from_ms: "-9223372036854775809" }] }, /Invalid Int64 value for valid_from_ms/],
    [{ evidence: [{ ...evidence, end: "18446744073709551616" }] }, /Invalid UInt64 value for end/],
  ];
  cases.forEach(([tables, error], index) => {
    expect(() => writeCorpusShards(profile, join(root, `reject-${index}`), tables)).toThrow(error);
  });
});
