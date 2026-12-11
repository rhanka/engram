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
  writeCorpusShards(profile, root, entities("a", "b"));
  expect(readdirSync(root).sort()).toEqual(profile.tables.map(({ name }) => name).sort());
  for (const { name, schema } of profile.tables) {
    expect(readdirSync(join(root, name)).sort()).toEqual(["shard-0.arrow", "shard-1.arrow"]);
    for (const shard of [0, 1]) {
      const bytes = bytesAt(name, shard);
      expect(bytes.subarray(0, 6).toString()).toBe("ARROW1");
      expect(bytes.subarray(-6).toString()).toBe("ARROW1");
      const offset = bytes.length - 10 - bytes.readInt32LE(bytes.length - 10);
      const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(offset)));
      expect(footer.version()).toBe(profile.arrow.MetadataVersion.V5);
      expect(footer.schema()?.endianness()).toBe(Endianness.Little);
      expect(footer.dictionariesLength()).toBe(0);
      const ipc = profile.arrow.RecordBatchReader.from(bytes).open();
      expect(ipc.schema.metadata).toEqual(schema.metadata);
      expect(ipc.schema.fields.map((field) => field.toString())).toEqual(schema.fields.map((field) => field.toString()));
      expect(decode(name, shard)).toHaveLength(name === "entities" ? 1 : 0);
      if (name === "entities") {
        const messageOffset = Number(footer.recordBatches(0)!.offset());
        const message = Message.getRootAsMessage(new ByteBuffer(bytes.subarray(messageOffset + 8)));
        expect(message.version()).toBe(profile.arrow.MetadataVersion.V5);
        expect(message.header(new RecordBatch())?.compression()).toBeNull();
      }
    }
  }
});

it("a record batch holds at most 64 rows: the 65th row of one shard starts a new batch", () => {
  writeCorpusShards(profile, root, entities(...Array.from({ length: 129 }, (_, index) => String(index).padStart(3, "0"))));
  const sizes = (shard: number) => [...profile.arrow.RecordBatchReader.from(bytesAt("entities", shard))].map(({ numRows }) => numRows);
  expect(sizes(0)).toEqual([64, 1]);
  expect(sizes(1)).toEqual([64]);
});

it("the bytes of all 24 files are identical for any order of the input rows", () => {
  const input = { ...golden.releases.A.rows, hyperedges: [] };
  const permutations: CorpusTables[] = [input, Object.fromEntries(Object.entries(input).reverse().map(([name, rows]) => [name, [...rows].reverse()]))];
  permutations.push(Object.fromEntries(Object.entries(input).map(([name, rows]) => [name, [...rows.slice(1), ...rows.slice(0, 1)]])));
  const outputs = permutations.map((tables, index) => {
    const directory = join(root, String(index));
    return writeCorpusShards(profile, directory, tables);
  });
  expect(outputs[0]).toHaveLength(24);
  for (const { path } of outputs[0]!) {
    const first = readFileSync(join(root, "0", path));
    expect(readFileSync(join(root, "1", path))).toEqual(first);
    expect(readFileSync(join(root, "2", path))).toEqual(first);
  }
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
  }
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
