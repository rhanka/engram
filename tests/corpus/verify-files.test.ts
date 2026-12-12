import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  cpSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type * as ApacheArrow from "apache-arrow";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Binary as FbBinary } from "apache-arrow/fb/binary";
import { Endianness } from "apache-arrow/fb/endianness";
import { Block as FbBlock } from "apache-arrow/fb/block";
import { BodyCompression } from "apache-arrow/fb/body-compression";
import { BodyCompressionMethod } from "apache-arrow/fb/body-compression-method";
import { Buffer as FbBuffer } from "apache-arrow/fb/buffer";
import { CompressionType } from "apache-arrow/fb/compression-type";
import { Field as FbField } from "apache-arrow/fb/field";
import { FieldNode as FbFieldNode } from "apache-arrow/fb/field-node";
import { FixedSizeBinary as FbFixedSizeBinary } from "apache-arrow/fb/fixed-size-binary";
import { FloatingPoint as FbFloatingPoint } from "apache-arrow/fb/floating-point";
import { Footer } from "apache-arrow/fb/footer";
import { Int as FbInt } from "apache-arrow/fb/int";
import { KeyValue } from "apache-arrow/fb/key-value";
import { Message } from "apache-arrow/fb/message";
import { MessageHeader } from "apache-arrow/fb/message-header";
import { MetadataVersion } from "apache-arrow/fb/metadata-version";
import { RecordBatch as FbRecordBatch } from "apache-arrow/fb/record-batch";
import { Schema as FbSchema } from "apache-arrow/fb/schema";
import { Type as FbType } from "apache-arrow/fb/type";
import { Utf8 as FbUtf8 } from "apache-arrow/fb/utf8";
import { Builder, ByteBuffer } from "flatbuffers";
import {
  bindArrowProfile,
  physicalDataType,
  type ArrowFieldDescriptor,
  type BoundArrowProfile,
  type BoundArrowTable,
} from "../../src/corpus/arrow.js";
import { stageKitTree } from "../../src/corpus/contract-assets.js";
import type { CorpusShard } from "../../src/corpus/shards.js";
import { containedDirectory, sameIdentity, VerifyFilesError, verifyCorpusFiles } from "../../src/corpus/verify-files.js";
import { replayL04 } from "./l04-replay.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

let profile: BoundArrowProfile;
let root: string;
let kit: string;
let replayA: ReturnType<typeof replayL04>;
let replayB: ReturnType<typeof replayL04>;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "p15-verify-"));
  kit = mkdtempSync(join(tmpdir(), "p15-kit-"));
  stageKitTree({ repoRoot: REPO, kitDir: kit });
  profile = await bindArrowProfile(kit);
  replayA = replayL04(profile, root, "A");
  replayB = replayL04(profile, root, "B");
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(kit, { recursive: true, force: true });
});

function freshCopy(replay: ReturnType<typeof replayL04>): { dir: string; files: CorpusShard[] } {
  const dir = mkdtempSync(join(root, "copy-"));
  cpSync(replay.directory, dir, { recursive: true });
  const files = JSON.parse(JSON.stringify(replay.envelope.files)) as CorpusShard[];
  return { dir, files };
}

function entryIndex(files: readonly CorpusShard[], role: string, shard: number): number {
  const index = files.findIndex((file) => file.role === role && file.shard === shard);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

function resealEntry(dir: string, files: CorpusShard[], index: number): void {
  const bytes = readFileSync(join(dir, files[index]!.path));
  files[index]!.bytes = String(bytes.length);
  files[index]!.sha256 = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function expectRefusal(run: () => void, code: string, pathPart: string, detail?: string): void {
  let caught: unknown = null;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(VerifyFilesError);
  const failure = caught as VerifyFilesError;
  expect(failure.code).toBe(code);
  expect(failure.message).toContain(pathPart);
  if (detail !== undefined) {
    expect(failure.message).toContain(detail);
  }
}

function dummyFor(field: ArrowFieldDescriptor): unknown {
  switch (field.type) {
    case "Utf8": {
      return "x";
    }
    case "FixedSizeBinary[32]": {
      return new Uint8Array(32);
    }
    case "Binary": {
      return new Uint8Array([1, 2]);
    }
    case "Int64":
    case "UInt64": {
      return 1n;
    }
    case "UInt32": {
      return 1;
    }
    case "Float64": {
      return 1.5;
    }
  }
}

function arrowFieldFrom(field: ArrowFieldDescriptor, typeOverride?: ApacheArrow.DataType, nullableOverride?: boolean): ApacheArrow.Field {
  const meta = new Map<string, string>();
  if (field.unit !== null) {
    meta.set("engram.unit", field.unit);
  }
  if (field.logicalType !== null) {
    meta.set("engram.logical_type", field.logicalType);
  }
  const type = typeOverride ?? physicalDataType(profile.arrow, field.type);
  const nullable = nullableOverride ?? field.nullable;
  return new profile.arrow.Field(field.name, type, nullable, meta.size > 0 ? meta : null);
}

function schemaMetaFor(tableName: string, overrides: Record<string, string> = {}): Map<string, string> {
  const meta = new Map(Object.entries(profile.descriptor.schemaMetadata));
  meta.set("engram.table", tableName);
  meta.set("engram.required_features", JSON.stringify(profile.descriptor.requiredFeatures));
  for (const [key, value] of Object.entries(overrides)) {
    meta.set(key, value);
  }
  return meta;
}

interface VariantSpec {
  fields: ApacheArrow.Field[];
  metadata: Map<string, string>;
}

function writeVariant(
  tableName: string,
  make: (bound: BoundArrowTable) => VariantSpec,
  rowCount = 1,
  blank?: { column: number; row: number },
): Buffer {
  const bound = profile.byName.get(tableName)!;
  const spec = make(bound);
  const schema = new profile.arrow.Schema(spec.fields, spec.metadata, null, profile.arrow.MetadataVersion.V5);
  const rows = Array.from({ length: rowCount }, (_, row) => bound.fields.map((field, column) => (
    blank !== undefined && blank.row === row && blank.column === column ? null : dummyFor(field)
  )));
  const children = spec.fields.map((field, index) => {
    const values = rows.map((row) => row[index] as never);
    return profile.arrow.vectorFromArray(values, field.type as never).data[0]!;
  });
  const data = profile.arrow.makeData({ type: new profile.arrow.Struct(spec.fields), children, length: rowCount });
  const batch = new profile.arrow.RecordBatch(schema, data);
  const writer = new profile.arrow.RecordBatchFileWriter({ compressionType: null });
  writer.reset(undefined, schema);
  writer.write(batch);
  return Buffer.from(writer.finish().toUint8Array(true));
}

function applyVariant(dir: string, files: CorpusShard[], tableName: string, shard: number, bytes: Buffer, rows = "1"): void {
  const path = `${tableName}/shard-${shard}.arrow`;
  writeFileSync(join(dir, path), bytes);
  const index = entryIndex(files, tableName, shard);
  files[index]!.bytes = String(bytes.length);
  files[index]!.sha256 = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  files[index]!.rows = rows;
}

function footerStartOf(bytes: Buffer): number {
  return bytes.length - 10 - bytes.readInt32LE(bytes.length - 10);
}

/** Where a block body starts, read from its own metadata prefix and not from the footer. */
function bodyStartOf(bytes: Buffer, offset: number): number {
  const prefixLength = bytes.readInt32LE(offset + 4);
  return offset + 8 + prefixLength;
}

interface BlockSpec {
  offset: bigint;
  metaDataLength: number;
  bodyLength: bigint;
}

function blockSpecs(count: number, get: (index: number) => FbBlock | null): BlockSpec[] {
  return Array.from({ length: count }, (_, index) => {
    const block = get(index);
    if (block === null) {
      throw new Error("test helper: missing block");
    }
    return { offset: block.offset(), metaDataLength: block.metaDataLength(), bodyLength: block.bodyLength() };
  });
}

type MetaMode = "plain" | "duplicate" | "emptyKey";

function metadataVector(
  builder: Builder,
  count: number,
  get: (index: number) => KeyValue | null,
  mode: MetaMode = "plain",
): number {
  if (count === 0) {
    return 0;
  }
  const pairs = Array.from({ length: count }, (_, index): [string, string] => {
    const item = get(index);
    return [item?.key() ?? "", item?.value() ?? ""];
  });
  if (mode === "duplicate") {
    const extra = [...pairs];
    pairs.push(...extra);
  }
  if (mode === "emptyKey") {
    pairs.push(["", "x"]);
  }
  const offsets = pairs.map(([key, value]) => KeyValue.createKeyValue(builder, builder.createString(key), builder.createString(value)));
  builder.startVector(4, offsets.length, 4);
  for (const offset of [...offsets].reverse()) {
    builder.addOffset(offset);
  }
  return builder.endVector();
}

function concreteTypeOffset(builder: Builder, field: FbField): number {
  switch (field.typeType()) {
    case FbType.Utf8: {
      return FbUtf8.createUtf8(builder);
    }
    case FbType.Binary: {
      return FbBinary.createBinary(builder);
    }
    case FbType.FixedSizeBinary: {
      const concrete = field.type(new FbFixedSizeBinary());
      return FbFixedSizeBinary.createFixedSizeBinary(builder, concrete.byteWidth());
    }
    case FbType.Int: {
      const concrete = field.type(new FbInt());
      return FbInt.createInt(builder, concrete.bitWidth(), concrete.isSigned());
    }
    case FbType.FloatingPoint: {
      const concrete = field.type(new FbFloatingPoint());
      return FbFloatingPoint.createFloatingPoint(builder, concrete.precision());
    }
    default: {
      throw new Error(`test helper cannot copy field type ${field.typeType()}`);
    }
  }
}

function copyField(builder: Builder, field: FbField): number {
  const nameOffset = builder.createString(field.name() ?? "");
  const typeOffset = concreteTypeOffset(builder, field);
  const metaOffset = metadataVector(builder, field.customMetadataLength(), (index) => field.customMetadata(index));
  FbField.startField(builder);
  FbField.addName(builder, nameOffset);
  FbField.addNullable(builder, field.nullable());
  FbField.addTypeType(builder, field.typeType());
  FbField.addType(builder, typeOffset);
  if (metaOffset !== 0) {
    FbField.addCustomMetadata(builder, metaOffset);
  }
  return FbField.endField(builder);
}

function copySchema(
  builder: Builder,
  schema: FbSchema,
  options: { endianness?: Endianness; feature?: boolean; metadata?: MetaMode } = {},
): number {
  const fieldOffsets = Array.from({ length: schema.fieldsLength() }, (_, index) => {
    const field = schema.fields(index);
    if (field === null) {
      throw new Error("test helper: missing field");
    }
    return copyField(builder, field);
  });
  FbSchema.startFieldsVector(builder, fieldOffsets.length);
  for (const offset of [...fieldOffsets].reverse()) {
    FbSchema.addFields(builder, offset);
  }
  const fieldsOffset = builder.endVector();
  const metaOffset = metadataVector(builder, schema.customMetadataLength(), (index) => schema.customMetadata(index), options.metadata);
  let featuresOffset = 0;
  if (options.feature === true) {
    FbSchema.startFeaturesVector(builder, 1);
    builder.addInt64(1n);
    featuresOffset = builder.endVector();
  }
  const endianness = options.endianness ?? schema.endianness();
  return FbSchema.createSchema(builder, endianness, fieldsOffset, metaOffset, featuresOffset);
}

function blockVector(builder: Builder, blocks: BlockSpec[], startVector: (b: Builder, n: number) => void): number {
  if (blocks.length === 0) {
    return 0;
  }
  startVector(builder, blocks.length);
  for (const block of [...blocks].reverse()) {
    FbBlock.createBlock(builder, block.offset, block.metaDataLength, block.bodyLength);
  }
  return builder.endVector();
}

interface FooterOverride {
  version?: MetadataVersion;
  blocks?: BlockSpec[];
  dictionaries?: BlockSpec[];
  endianness?: Endianness;
  omitSchema?: boolean;
  feature?: boolean;
  metadata?: MetaMode;
}

function rebuildFooterBytes(bytes: Buffer, overrides: FooterOverride = {}): Buffer {
  const start = footerStartOf(bytes);
  const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
  const schema = footer.schema();
  if (schema === null) {
    throw new Error("test helper: footer without schema");
  }
  const builder = new Builder(1024);
  const schemaOffset = copySchema(builder, schema, overrides);
  const blocks = overrides.blocks ?? blockSpecs(footer.recordBatchesLength(), (index) => footer.recordBatches(index));
  const blocksOffset = blockVector(builder, blocks, Footer.startRecordBatchesVector);
  const dicts = overrides.dictionaries ?? blockSpecs(footer.dictionariesLength(), (index) => footer.dictionaries(index));
  const dictsOffset = blockVector(builder, dicts, Footer.startDictionariesVector);
  const metaOffset = metadataVector(builder, footer.customMetadataLength(), (index) => footer.customMetadata(index));
  Footer.startFooter(builder);
  Footer.addVersion(builder, overrides.version ?? footer.version());
  if (overrides.omitSchema !== true) {
    Footer.addSchema(builder, schemaOffset);
  }
  if (blocksOffset !== 0) {
    Footer.addRecordBatches(builder, blocksOffset);
  }
  if (dictsOffset !== 0) {
    Footer.addDictionaries(builder, dictsOffset);
  }
  if (metaOffset !== 0) {
    Footer.addCustomMetadata(builder, metaOffset);
  }
  Footer.finishFooterBuffer(builder, Footer.endFooter(builder));
  const footerBytes = Buffer.from(builder.asUint8Array());
  const lengthBytes = Buffer.alloc(4);
  lengthBytes.writeInt32LE(footerBytes.length, 0);
  return Buffer.concat([bytes.subarray(0, start), footerBytes, lengthBytes, Buffer.from("ARROW1", "utf8")]);
}

interface MessageOverride {
  version?: MetadataVersion;
  compression?: boolean;
  bufferLength?: bigint;
  headerType?: MessageHeader;
  messageBodyLength?: bigint;
  dropNode?: boolean;
  nodeLength?: bigint;
  nullCount?: bigint;
  nodeNullCount?: Record<number, bigint>;
  dropBuffer?: boolean;
  buffers?: Record<number, bigint>;
  bufferOffsets?: Record<number, bigint>;
  omitHeader?: boolean;
}

function rebuildMessageBytes(bytes: Buffer, overrides: MessageOverride): Buffer {
  const start = footerStartOf(bytes);
  const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
  if (footer.recordBatchesLength() !== 1) {
    throw new Error("test helper: expected exactly one record batch");
  }
  const block = footer.recordBatches(0);
  if (block === null) {
    throw new Error("test helper: missing record batch block");
  }
  const offset = Number(block.offset());
  const bodyLength = block.bodyLength();
  const bodyStart = bodyStartOf(bytes, offset);
  const metaLength = bodyStart - offset;
  const body = bytes.subarray(bodyStart, bodyStart + Number(bodyLength));
  const message = Message.getRootAsMessage(new ByteBuffer(bytes.subarray(offset + 8)));
  const batch = message.header(new FbRecordBatch());
  if (batch === null) {
    throw new Error("test helper: missing record batch header");
  }
  const nodes = Array.from({ length: batch.nodesLength() }, (_, index) => {
    const node = batch.nodes(index)!;
    return { length: node.length(), nullCount: node.nullCount() };
  });
  if (overrides.dropNode === true) {
    nodes.pop();
  }
  if (overrides.nodeLength !== undefined) {
    nodes[0]!.length = overrides.nodeLength;
  }
  if (overrides.nullCount !== undefined) {
    nodes[0]!.nullCount = overrides.nullCount;
  }
  for (const [index, nulls] of Object.entries(overrides.nodeNullCount ?? {})) {
    const target = nodes[Number(index)];
    if (target === undefined) {
      throw new Error("test helper: node index out of range");
    }
    target.nullCount = nulls;
  }
  const buffers = Array.from({ length: batch.buffersLength() }, (_, index) => {
    const buffer = batch.buffers(index)!;
    return { offset: buffer.offset(), length: buffer.length() };
  });
  if (overrides.bufferLength !== undefined) {
    buffers[1]!.length = overrides.bufferLength;
  }
  if (overrides.dropBuffer === true) {
    buffers.pop();
  }
  for (const [index, length] of Object.entries(overrides.buffers ?? {})) {
    const target = buffers[Number(index)];
    if (target === undefined) {
      throw new Error("test helper: buffer index out of range");
    }
    target.length = length;
  }
  for (const [index, offset] of Object.entries(overrides.bufferOffsets ?? {})) {
    const target = buffers[Number(index)];
    if (target === undefined) {
      throw new Error("test helper: buffer index out of range");
    }
    target.offset = offset;
  }
  const builder = new Builder(1024);
  let compressionOffset = 0;
  if (overrides.compression === true) {
    compressionOffset = BodyCompression.createBodyCompression(builder, CompressionType.LZ4_FRAME, BodyCompressionMethod.BUFFER);
  }
  FbRecordBatch.startNodesVector(builder, nodes.length);
  for (const node of [...nodes].reverse()) {
    FbFieldNode.createFieldNode(builder, node.length, node.nullCount);
  }
  const nodesOffset = builder.endVector();
  FbRecordBatch.startBuffersVector(builder, buffers.length);
  for (const buffer of [...buffers].reverse()) {
    FbBuffer.createBuffer(builder, buffer.offset, buffer.length);
  }
  const buffersOffset = builder.endVector();
  FbRecordBatch.startRecordBatch(builder);
  FbRecordBatch.addLength(builder, batch.length());
  FbRecordBatch.addNodes(builder, nodesOffset);
  FbRecordBatch.addBuffers(builder, buffersOffset);
  if (compressionOffset !== 0) {
    FbRecordBatch.addCompression(builder, compressionOffset);
  }
  const batchOffset = FbRecordBatch.endRecordBatch(builder);
  const version = overrides.version ?? message.version();
  const headerType = overrides.headerType ?? MessageHeader.RecordBatch;
  const declaredBody = overrides.messageBodyLength ?? bodyLength;
  const messageOffset = Message.createMessage(builder, version, headerType, overrides.omitHeader === true ? 0 : batchOffset, declaredBody, 0);
  Message.finishMessageBuffer(builder, messageOffset);
  const metaBytes = Buffer.from(builder.asUint8Array());
  const padLength = (8 - (metaBytes.length % 8)) % 8;
  const prefix = Buffer.alloc(8);
  prefix.writeInt32LE(-1, 0);
  prefix.writeInt32LE(metaBytes.length + padLength, 4);
  const gap = bytes.subarray(bodyStart + Number(bodyLength), start);
  const assembled = Buffer.concat([
    bytes.subarray(0, offset),
    prefix,
    metaBytes,
    Buffer.alloc(padLength),
    body,
    gap,
    bytes.subarray(start),
  ]);
  const blocks: BlockSpec[] = [{
    offset: block.offset(),
    metaDataLength: 8 + metaBytes.length + padLength,
    bodyLength,
  }];
  return rebuildFooterBytes(assembled, { blocks });
}

function mutatedCopy(tableName: string, shard: number, mutate: (bytes: Buffer) => Buffer): { dir: string; files: CorpusShard[] } {
  const { dir, files } = freshCopy(replayA);
  const path = `${tableName}/shard-${shard}.arrow`;
  const original = readFileSync(join(dir, path));
  const mutated = mutate(original);
  writeFileSync(join(dir, path), mutated);
  resealEntry(dir, files, entryIndex(files, tableName, shard));
  return { dir, files };
}

it("the 24 files of both sealed L04 replays pass", () => {
  verifyCorpusFiles(profile, replayA.directory, replayA.envelope.files);
  verifyCorpusFiles(profile, replayB.directory, replayB.envelope.files);
  const { dir, files } = freshCopy(replayA);
  verifyCorpusFiles(profile, dir, files);
  const index = entryIndex(files, "entities", 0);
  const path = join(dir, files[index]!.path);
  const rebuilt = rebuildFooterBytes(readFileSync(path));
  writeFileSync(path, rebuilt);
  resealEntry(dir, files, index);
  verifyCorpusFiles(profile, dir, files);
});

it("a truncated footer and a wrong footer offset are refused", () => {
  const truncated = mutatedCopy("entities", 0, (bytes) => Buffer.from(bytes.subarray(0, bytes.length - 20)));
  expectRefusal(
    () => verifyCorpusFiles(profile, truncated.dir, truncated.files),
    "corpus-verify-footer",
    "entities/shard-0.arrow",
  );
  const huge = mutatedCopy("entities", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    copy.writeInt32LE(2147483647, copy.length - 10);
    return copy;
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, huge.dir, huge.files),
    "corpus-verify-footer-offset",
    "entities/shard-0.arrow",
  );
  const shifted = mutatedCopy("entities", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    const length = copy.readInt32LE(copy.length - 10);
    copy.writeInt32LE(length + 8, copy.length - 10);
    return copy;
  });
  let caught: unknown = null;
  try {
    verifyCorpusFiles(profile, shifted.dir, shifted.files);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(VerifyFilesError);
  expect((caught as VerifyFilesError).message).toContain("entities/shard-0.arrow");
});

it("a wrong IPC metadata version, a compressed column, a dictionary-encoded column, "
  + "a reordered field and a wrong physical type are refused", () => {
  const footerVersion = mutatedCopy("entities", 0, (bytes) => rebuildFooterBytes(bytes, { version: MetadataVersion.V4 }));
  expectRefusal(
    () => verifyCorpusFiles(profile, footerVersion.dir, footerVersion.files),
    "corpus-verify-version",
    "entities/shard-0.arrow",
  );
  const messageVersion = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { version: MetadataVersion.V4 }));
  expectRefusal(
    () => verifyCorpusFiles(profile, messageVersion.dir, messageVersion.files),
    "corpus-verify-version",
    "entities/shard-0.arrow",
  );
  const compressed = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { compression: true }));
  expectRefusal(
    () => verifyCorpusFiles(profile, compressed.dir, compressed.files),
    "corpus-verify-compression",
    "entities/shard-0.arrow",
  );
  const dictionaryCopy = freshCopy(replayA);
  const dictionaryBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field, index) => {
      if (index !== 0) {
        return arrowFieldFrom(field);
      }
      const type = new profile.arrow.Dictionary(new profile.arrow.Utf8(), new profile.arrow.Int32());
      return arrowFieldFrom(field, type);
    }),
    metadata: schemaMetaFor("entities"),
  }));
  applyVariant(dictionaryCopy.dir, dictionaryCopy.files, "entities", 0, dictionaryBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, dictionaryCopy.dir, dictionaryCopy.files),
    "corpus-verify-dictionary",
    "entities/shard-0.arrow",
  );
  const reorderCopy = freshCopy(replayA);
  const reorderBytes = writeVariant("sources", (bound) => {
    const fields = bound.fields.map((field) => arrowFieldFrom(field));
    const first = fields[0]!;
    fields[0] = fields[1]!;
    fields[1] = first;
    return { fields, metadata: schemaMetaFor("sources") };
  });
  applyVariant(reorderCopy.dir, reorderCopy.files, "sources", 0, reorderBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, reorderCopy.dir, reorderCopy.files),
    "corpus-verify-field",
    "sources/shard-0.arrow",
  );
  const typeCopy = freshCopy(replayA);
  const typeBytes = writeVariant("assertions", (bound) => ({
    fields: bound.fields.map((field) => {
      if (field.name !== "valid_from_ms") {
        return arrowFieldFrom(field);
      }
      return arrowFieldFrom(field, new profile.arrow.Uint64());
    }),
    metadata: schemaMetaFor("assertions"),
  }));
  applyVariant(typeCopy.dir, typeCopy.files, "assertions", 0, typeBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, typeCopy.dir, typeCopy.files),
    "corpus-verify-type",
    "assertions/shard-0.arrow",
  );
});

it("a wrong engram.contract and an unknown required feature are refused", () => {
  const contractCopy = freshCopy(replayA);
  const contractBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entities", { "engram.contract": "engram_corpus_arrow_v2" }),
  }));
  applyVariant(contractCopy.dir, contractCopy.files, "entities", 0, contractBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, contractCopy.dir, contractCopy.files),
    "corpus-verify-contract",
    "entities/shard-0.arrow",
  );
  const featureCopy = freshCopy(replayA);
  const features = [...profile.descriptor.requiredFeatures, "unknown-feature"];
  const featureBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entities", { "engram.required_features": JSON.stringify(features) }),
  }));
  applyVariant(featureCopy.dir, featureCopy.files, "entities", 0, featureBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, featureCopy.dir, featureCopy.files),
    "corpus-verify-feature",
    "entities/shard-0.arrow",
  );
  const tableCopy = freshCopy(replayA);
  const tableBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entities", { "engram.table": "sources" }),
  }));
  applyVariant(tableCopy.dir, tableCopy.files, "entities", 0, tableBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, tableCopy.dir, tableCopy.files),
    "corpus-verify-schema",
    "entities/shard-0.arrow",
  );
});

it("a length, a SHA-256 and a row count that differ from the catalogue are refused", () => {
  const lengthCopy = freshCopy(replayA);
  const lengthIndex = entryIndex(lengthCopy.files, "sources", 0);
  lengthCopy.files[lengthIndex]!.bytes = String(Number(lengthCopy.files[lengthIndex]!.bytes) + 1);
  expectRefusal(
    () => verifyCorpusFiles(profile, lengthCopy.dir, lengthCopy.files),
    "corpus-verify-length",
    "sources/shard-0.arrow",
  );
  const shaCopy = freshCopy(replayA);
  const shaIndex = entryIndex(shaCopy.files, "sources", 0);
  shaCopy.files[shaIndex]!.sha256 = `sha256:${"0".repeat(64)}`;
  expectRefusal(
    () => verifyCorpusFiles(profile, shaCopy.dir, shaCopy.files),
    "corpus-verify-sha256",
    "sources/shard-0.arrow",
  );
  const rowsCopy = freshCopy(replayA);
  const rowsIndex = entryIndex(rowsCopy.files, "sources", 0);
  rowsCopy.files[rowsIndex]!.rows = String(Number(rowsCopy.files[rowsIndex]!.rows) + 1);
  expectRefusal(
    () => verifyCorpusFiles(profile, rowsCopy.dir, rowsCopy.files),
    "corpus-verify-rows",
    "sources/shard-0.arrow",
  );
});

it("a catalogue that omits or repeats a required shard is refused", () => {
  const omitted = freshCopy(replayA);
  omitted.files = omitted.files.slice(1);
  expectRefusal(
    () => verifyCorpusFiles(profile, omitted.dir, omitted.files),
    "corpus-verify-catalogue",
    "sources/shard-0.arrow",
  );
  const repeated = freshCopy(replayA);
  repeated.files = [...repeated.files, repeated.files[0]!];
  expectRefusal(
    () => verifyCorpusFiles(profile, repeated.dir, repeated.files),
    "corpus-verify-catalogue",
    "sources/shard-0.arrow",
  );
  const reversed = freshCopy(replayA);
  reversed.files.reverse();
  expectRefusal(
    () => verifyCorpusFiles(profile, reversed.dir, reversed.files),
    "corpus-verify-catalogue",
    "coverage/shard-1.arrow",
  );
});

it("each of the 24 shards, removed in turn, is reported missing by its path", () => {
  const { dir, files } = freshCopy(replayA);
  expect(files).toHaveLength(24);
  for (const entry of files) {
    const target = join(dir, entry.path);
    const hidden = `${target}.hidden`;
    renameSync(target, hidden);
    expectRefusal(() => verifyCorpusFiles(profile, dir, files), "corpus-verify-missing", entry.path);
    renameSync(hidden, target);
  }
  verifyCorpusFiles(profile, dir, files);
});

it("a catalogue path that resolves outside the release directory is refused", () => {
  const escaped = freshCopy(replayA);
  escaped.files[0]!.path = "../escape.arrow";
  expectRefusal(
    () => verifyCorpusFiles(profile, escaped.dir, escaped.files),
    "corpus-verify-path",
    "../escape.arrow",
  );
  const elsewhere = freshCopy(replayA);
  elsewhere.files[0]!.path = "../absent/escape.arrow";
  expectRefusal(
    () => verifyCorpusFiles(profile, elsewhere.dir, elsewhere.files),
    "corpus-verify-path",
    "../absent/escape.arrow",
  );
  const nested = freshCopy(replayA);
  nested.files[0]!.path = "sources/../../escape.arrow";
  expectRefusal(
    () => verifyCorpusFiles(profile, nested.dir, nested.files),
    "corpus-verify-path",
    "escape.arrow",
  );
  const absolute = freshCopy(replayA);
  absolute.files[0]!.path = join(root, "outside.arrow");
  expectRefusal(
    () => verifyCorpusFiles(profile, absolute.dir, absolute.files),
    "corpus-verify-path",
    "outside.arrow",
  );
  const linked = freshCopy(replayA);
  const target = join(linked.dir, "sources/shard-0.arrow");
  const outside = join(root, "outside-target.arrow");
  cpSync(target, outside);
  rmSync(target);
  symlinkSync(outside, target);
  expectRefusal(
    () => verifyCorpusFiles(profile, linked.dir, linked.files),
    "corpus-verify-path",
    "sources/shard-0.arrow",
  );
});

it("buffer lengths and offsets are checked with overflow-safe arithmetic", () => {
  const hugeBlock = mutatedCopy("entities", 0, (bytes) => {
    const start = footerStartOf(bytes);
    const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
    const block = footer.recordBatches(0)!;
    const blocks: BlockSpec[] = [{
      offset: block.offset(),
      metaDataLength: block.metaDataLength(),
      bodyLength: 1n << 62n,
    }];
    return rebuildFooterBytes(bytes, { blocks });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, hugeBlock.dir, hugeBlock.files),
    "corpus-verify-bounds",
    "entities/shard-0.arrow",
    "escapes the file",
  );
  const hugeBuffer = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { bufferLength: 1n << 62n }));
  expectRefusal(
    () => verifyCorpusFiles(profile, hugeBuffer.dir, hugeBuffer.files),
    "corpus-verify-bounds",
    "entities/shard-0.arrow",
  );
  const badPrefix = mutatedCopy("entities", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    const start = footerStartOf(copy);
    const footer = Footer.getRootAsFooter(new ByteBuffer(copy.subarray(start)));
    const at = Number(footer.recordBatches(0)!.offset());
    copy.writeInt32LE(0, at);
    return copy;
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, badPrefix.dir, badPrefix.files),
    "corpus-verify-bounds",
    "entities/shard-0.arrow",
  );
});

it("a record batch over the profile maximum is refused", () => {
  const copy = freshCopy(replayA);
  const bytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entities"),
  }), 65);
  applyVariant(copy.dir, copy.files, "entities", 0, bytes);
  copy.files[entryIndex(copy.files, "entities", 0)]!.rows = "65";
  expectRefusal(
    () => verifyCorpusFiles(profile, copy.dir, copy.files),
    "corpus-verify-rows",
    "entities/shard-0.arrow",
  );
});

it("a tiny file and a bad leading magic are refused", () => {
  const tiny = mutatedCopy("entities", 0, () => Buffer.from("ARROW1", "utf8"));
  expectRefusal(
    () => verifyCorpusFiles(profile, tiny.dir, tiny.files),
    "corpus-verify-footer",
    "entities/shard-0.arrow",
  );
  const leading = mutatedCopy("entities", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    copy[0] = 88;
    return copy;
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, leading.dir, leading.files),
    "corpus-verify-footer",
    "entities/shard-0.arrow",
  );
});

it("a wrong field nullability, field metadata and field count are refused", () => {
  const nullableCopy = freshCopy(replayA);
  const nullableBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field, index) => {
      if (index !== 0) {
        return arrowFieldFrom(field);
      }
      return arrowFieldFrom(field, undefined, !field.nullable);
    }),
    metadata: schemaMetaFor("entities"),
  }));
  applyVariant(nullableCopy.dir, nullableCopy.files, "entities", 0, nullableBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, nullableCopy.dir, nullableCopy.files),
    "corpus-verify-field",
    "entities/shard-0.arrow",
  );
  const metaCopy = freshCopy(replayA);
  const metaBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field, index) => {
      if (index !== 0) {
        return arrowFieldFrom(field);
      }
      const type = physicalDataType(profile.arrow, field.type);
      const meta = new Map<string, string>([["engram.unit", "wrong"]]);
      return new profile.arrow.Field(field.name, type, field.nullable, meta);
    }),
    metadata: schemaMetaFor("entities"),
  }));
  applyVariant(metaCopy.dir, metaCopy.files, "entities", 0, metaBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, metaCopy.dir, metaCopy.files),
    "corpus-verify-field",
    "entities/shard-0.arrow",
  );
  const countCopy = freshCopy(replayA);
  const countBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.slice(0, -1).map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entities"),
  }));
  applyVariant(countCopy.dir, countCopy.files, "entities", 0, countBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, countCopy.dir, countCopy.files),
    "corpus-verify-schema",
    "entities/shard-0.arrow",
  );
});

it("a footer without a schema and a big-endian schema are refused", () => {
  const noSchema = mutatedCopy("entities", 0, (bytes) => rebuildFooterBytes(bytes, { omitSchema: true }));
  expectRefusal(
    () => verifyCorpusFiles(profile, noSchema.dir, noSchema.files),
    "corpus-verify-schema",
    "entities/shard-0.arrow",
  );
  const bigEndian = mutatedCopy("entities", 0, (bytes) => rebuildFooterBytes(bytes, { endianness: Endianness.Big }));
  expectRefusal(
    () => verifyCorpusFiles(profile, bigEndian.dir, bigEndian.files),
    "corpus-verify-schema",
    "entities/shard-0.arrow",
  );
});

it("a malformed record batch header is refused before open", () => {
  const headerType = mutatedCopy("entities", 0, (bytes) => {
    return rebuildMessageBytes(bytes, { headerType: MessageHeader.Schema });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, headerType.dir, headerType.files),
    "corpus-verify-message",
    "entities/shard-0.arrow",
  );
  const bodyLength = mutatedCopy("entities", 0, (bytes) => {
    return rebuildMessageBytes(bytes, { messageBodyLength: 1n << 40n });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, bodyLength.dir, bodyLength.files),
    "corpus-verify-bounds",
    "entities/shard-0.arrow",
    "body length differs from its block",
  );
  const dropNode = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { dropNode: true }));
  expectRefusal(
    () => verifyCorpusFiles(profile, dropNode.dir, dropNode.files),
    "corpus-verify-nodes",
    "entities/shard-0.arrow",
  );
  const nodeLength = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { nodeLength: 99n }));
  expectRefusal(
    () => verifyCorpusFiles(profile, nodeLength.dir, nodeLength.files),
    "corpus-verify-message",
    "entities/shard-0.arrow",
  );
  const corrupt = mutatedCopy("entities", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    const start = footerStartOf(copy);
    const footer = Footer.getRootAsFooter(new ByteBuffer(copy.subarray(start)));
    const at = Number(footer.recordBatches(0)!.offset());
    copy.writeInt32LE(1073741823, at + 8);
    return copy;
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, corrupt.dir, corrupt.files),
    "corpus-verify-flatbuffer",
    "entities/shard-0.arrow",
  );
});

interface FooterTable { root: number; vtable: number; }

function footerTable(bytes: Buffer): FooterTable {
  const start = footerStartOf(bytes);
  const root = start + bytes.readUInt32LE(start);
  return { root, vtable: root - bytes.readInt32LE(root) };
}

function slotPosition(bytes: Buffer, table: FooterTable, index: number): number {
  return table.root + bytes.readUInt16LE(table.vtable + 4 + index * 2);
}

function indirectAt(bytes: Buffer, fieldPos: number): number {
  return fieldPos + bytes.readUInt32LE(fieldPos);
}

function tableAt(bytes: Buffer, root: number): FooterTable {
  return { root, vtable: root - bytes.readInt32LE(root) };
}

/** Absolute offset of the first batch's buffer `index`, body included. */
function bufferAt(bytes: Buffer, index: number): number {
  const start = footerStartOf(bytes);
  const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
  const block = footer.recordBatches(0)!;
  const at = Number(block.offset());
  const message = Message.getRootAsMessage(new ByteBuffer(bytes.subarray(at + 8)));
  const region = message.header(new FbRecordBatch())!.buffers(index)!;
  return bodyStartOf(bytes, at) + Number(region.offset());
}

it("the IPC block extent is exactly its padded metadata prefix, and a stream without an end marker still passes", () => {
  const noEnd = mutatedCopy("entities", 0, (bytes) => {
    const start = footerStartOf(bytes);
    return Buffer.concat([bytes.subarray(0, start - 8), bytes.subarray(start)]);
  });
  verifyCorpusFiles(profile, noEnd.dir, noEnd.files);
  for (const delta of [1, -1, 8, -8]) {
    const resized = mutatedCopy("entities", 0, (bytes) => {
      const start = footerStartOf(bytes);
      const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
      const block = footer.recordBatches(0)!;
      const spec: BlockSpec = {
        offset: block.offset(),
        metaDataLength: block.metaDataLength() + delta,
        bodyLength: block.bodyLength(),
      };
      return rebuildFooterBytes(bytes, { blocks: [spec] });
    });
    expectRefusal(
      () => verifyCorpusFiles(profile, resized.dir, resized.files),
      "corpus-verify-bounds",
      "entities/shard-0.arrow",
    );
  }
});

it("a metadata extent below the 8-byte IPC prefix is refused before its prefix fields are read", () => {
  for (let extent = 0; extent < 8; extent++) {
    const copy = mutatedCopy("entities", 0, (bytes) => {
      const start = footerStartOf(bytes);
      const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
      const block = footer.recordBatches(0)!;
      const spec: BlockSpec = { offset: block.offset(), metaDataLength: extent, bodyLength: block.bodyLength() };
      return rebuildFooterBytes(bytes, { blocks: [spec] });
    });
    let caught: unknown = null;
    try {
      verifyCorpusFiles(profile, copy.dir, copy.files);
    } catch (error) {
      caught = error;
    }
    expect(caught).not.toBeInstanceOf(RangeError);
    expect(caught).toBeInstanceOf(VerifyFilesError);
    const failure = caught as VerifyFilesError;
    expect(failure.code).toBe("corpus-verify-bounds");
    expect(failure.message).toContain("entities/shard-0.arrow");
    expect(failure.message).toContain(`extent ${extent} is smaller than its 8-byte prefix`);
  }
  const past = mutatedCopy("entities", 0, (bytes) => {
    const start = footerStartOf(bytes);
    const offset = BigInt(Math.ceil((bytes.length + 1024) / 8) * 8);
    const spec: BlockSpec = { offset, metaDataLength: start - Number(offset), bodyLength: 0n };
    return rebuildFooterBytes(bytes, { blocks: [spec] });
  });
  let caught: unknown = null;
  try {
    verifyCorpusFiles(profile, past.dir, past.files);
  } catch (error) {
    caught = error;
  }
  expect(caught).not.toBeInstanceOf(RangeError);
  expect(caught).toBeInstanceOf(VerifyFilesError);
  expect((caught as VerifyFilesError).code).toBe("corpus-verify-bounds");
  expect((caught as VerifyFilesError).message).toContain("is smaller than its 8-byte prefix");
});

it("a block off an 8-byte boundary and a prefix length off an 8-byte boundary are refused", () => {
  const shifted = mutatedCopy("entities", 0, (bytes) => {
    const start = footerStartOf(bytes);
    const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
    const block = footer.recordBatches(0)!;
    const spec: BlockSpec = {
      offset: block.offset() + 1n,
      metaDataLength: block.metaDataLength(),
      bodyLength: block.bodyLength(),
    };
    return rebuildFooterBytes(bytes, { blocks: [spec] });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, shifted.dir, shifted.files),
    "corpus-verify-bounds",
    "entities/shard-0.arrow",
    "not on an 8-byte boundary",
  );
  const unaligned = mutatedCopy("entities", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    const start = footerStartOf(copy);
    const footer = Footer.getRootAsFooter(new ByteBuffer(copy.subarray(start)));
    const block = footer.recordBatches(0)!;
    const at = Number(block.offset());
    copy.writeInt32LE(copy.readInt32LE(at + 4) - 1, at + 4);
    const spec: BlockSpec = {
      offset: block.offset(),
      metaDataLength: block.metaDataLength() - 1,
      bodyLength: block.bodyLength(),
    };
    return rebuildFooterBytes(copy, { blocks: [spec] });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, unaligned.dir, unaligned.files),
    "corpus-verify-bounds",
    "entities/shard-0.arrow",
    "not 8-byte aligned",
  );
});

it("a batch whose buffers, validity bitmap or value extents do not match its fields is refused", () => {
  const cases: [MessageOverride, string][] = [
    [{ dropBuffer: true }, "corpus-verify-buffers"],
    [{ buffers: { 0: 8n } }, "corpus-verify-buffers"],
    [{ nullCount: 2n }, "corpus-verify-message"],
    [{ nullCount: 1n }, "corpus-verify-buffers"],
    [{ buffers: { 1: 4n } }, "corpus-verify-buffers"],
    [{ buffers: { 1: 0n } }, "corpus-verify-buffers"],
    [{ buffers: { 16: 16n } }, "corpus-verify-buffers"],
  ];
  for (const [override, code] of cases) {
    const copy = mutatedCopy("sources", 0, (bytes) => rebuildMessageBytes(bytes, override));
    expectRefusal(
      () => verifyCorpusFiles(profile, copy.dir, copy.files),
      code,
      "sources/shard-0.arrow",
    );
  }
});

it("variable-width offsets that decrease or reach beyond their data are refused", () => {
  const decreased = mutatedCopy("sources", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    copy.writeInt32LE(-1, bufferAt(copy, 1));
    return copy;
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, decreased.dir, decreased.files),
    "corpus-verify-offsets",
    "sources/shard-0.arrow",
  );
  const beyond = mutatedCopy("sources", 0, (bytes) => {
    const copy = Buffer.from(bytes);
    copy.writeInt32LE(1 << 20, bufferAt(copy, 1) + 4);
    return copy;
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, beyond.dir, beyond.files),
    "corpus-verify-offsets",
    "sources/shard-0.arrow",
  );
});

it("a footer whose root, vtable or vector escapes its extent is refused", () => {
  const patches: [(bytes: Buffer, table: FooterTable) => void, string][] = [
    [(bytes) => { bytes.writeUInt32LE(0, footerStartOf(bytes)); }, "root offset 0 is too small"],
    [(bytes, table) => { bytes.writeInt32LE(-1000000, table.root); }, "escapes its buffer"],
    [(bytes, table) => { bytes.writeUInt16LE(2, table.vtable); }, "vtable length 2 is invalid"],
    [(bytes, table) => { bytes.writeUInt16LE(5, table.vtable); }, "vtable length 5 is invalid"],
    [(bytes, table) => { bytes.writeUInt16LE(2, table.vtable + 10); }, "field 3 sits at 2"],
    [(bytes, table) => {
      const at = slotPosition(bytes, table, 3);
      bytes.writeUInt32LE(1000000, at + bytes.readUInt32LE(at));
    }, "escapes its buffer"],
    [(bytes, table) => {
      const schema = tableAt(bytes, indirectAt(bytes, slotPosition(bytes, table, 1)));
      const vector = indirectAt(bytes, slotPosition(bytes, schema, 2));
      const entry = tableAt(bytes, indirectAt(bytes, vector + 4));
      bytes.writeUInt32LE(10000, indirectAt(bytes, slotPosition(bytes, entry, 0)));
    }, "escapes its buffer"],
  ];
  for (const [patch, detail] of patches) {
    const copy = mutatedCopy("entities", 0, (bytes) => {
      const target = Buffer.from(bytes);
      patch(target, footerTable(target));
      return target;
    });
    expectRefusal(
      () => verifyCorpusFiles(profile, copy.dir, copy.files),
      "corpus-verify-flatbuffer",
      "entities/shard-0.arrow",
      detail,
    );
  }
});

it("dictionary blocks, overlapping record batches and optional schema features are refused", () => {
  const dictionaries = mutatedCopy("entities", 0, (bytes) => {
    const start = footerStartOf(bytes);
    const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
    const block = footer.recordBatches(0)!;
    const spec: BlockSpec = { offset: block.offset(), metaDataLength: block.metaDataLength(), bodyLength: block.bodyLength() };
    return rebuildFooterBytes(bytes, { dictionaries: [spec] });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, dictionaries.dir, dictionaries.files),
    "corpus-verify-dictionary-block",
    "entities/shard-0.arrow",
  );
  const overlapping = mutatedCopy("entities", 0, (bytes) => {
    const start = footerStartOf(bytes);
    const footer = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(start)));
    const block = footer.recordBatches(0)!;
    const spec: BlockSpec = { offset: block.offset(), metaDataLength: block.metaDataLength(), bodyLength: block.bodyLength() };
    return rebuildFooterBytes(bytes, { blocks: [spec, spec] });
  });
  expectRefusal(
    () => verifyCorpusFiles(profile, overlapping.dir, overlapping.files),
    "corpus-verify-batch-overlap",
    "entities/shard-0.arrow",
  );
  const styled = mutatedCopy("entities", 0, (bytes) => rebuildFooterBytes(bytes, { feature: true }));
  expectRefusal(
    () => verifyCorpusFiles(profile, styled.dir, styled.files),
    "corpus-verify-feature",
    "entities/shard-0.arrow",
  );
});

it("repeated and empty metadata keys are refused", () => {
  for (const mode of ["duplicate", "emptyKey"] as const) {
    const copy = mutatedCopy("entities", 0, (bytes) => rebuildFooterBytes(bytes, { metadata: mode }));
    expectRefusal(
      () => verifyCorpusFiles(profile, copy.dir, copy.files),
      "corpus-verify-metadata",
      "entities/shard-0.arrow",
    );
  }
});

it("a path that does not resolve, a symlink loop and a directory are refused", () => {
  const blank = freshCopy(replayA);
  blank.files[0]!.path = "";
  expectRefusal(
    () => verifyCorpusFiles(profile, blank.dir, blank.files),
    "corpus-verify-path",
    "catalogue path is empty",
  );
  const loopedParent = freshCopy(replayA);
  const loopPath = join(loopedParent.dir, "sources");
  rmSync(loopPath, { recursive: true });
  symlinkSync(loopPath, loopPath);
  expectRefusal(
    () => verifyCorpusFiles(profile, loopedParent.dir, loopedParent.files),
    "corpus-verify-path",
    "sources/shard-0.arrow",
  );
  const linkedDir = freshCopy(replayA);
  const outside = join(root, "outside-dir");
  mkdirSync(outside, { recursive: true });
  cpSync(join(linkedDir.dir, "entities"), outside, { recursive: true });
  rmSync(join(linkedDir.dir, "entities"), { recursive: true });
  symlinkSync(outside, join(linkedDir.dir, "entities"));
  expectRefusal(
    () => verifyCorpusFiles(profile, linkedDir.dir, linkedDir.files),
    "corpus-verify-path",
    "entities/shard-0.arrow",
  );
  const gone = freshCopy(replayA);
  rmSync(join(gone.dir, "entities"), { recursive: true });
  expectRefusal(
    () => verifyCorpusFiles(profile, gone.dir, gone.files),
    "corpus-verify-missing",
    "entities/shard-0.arrow",
  );
  const loopedFile = freshCopy(replayA);
  const filePath = join(loopedFile.dir, "entities/shard-0.arrow");
  rmSync(filePath);
  symlinkSync(filePath, filePath);
  expectRefusal(
    () => verifyCorpusFiles(profile, loopedFile.dir, loopedFile.files),
    "corpus-verify-path",
    "entities/shard-0.arrow",
  );
  const asDirectory = freshCopy(replayA);
  const directoryPath = join(asDirectory.dir, "entities/shard-0.arrow");
  rmSync(directoryPath);
  mkdirSync(directoryPath);
  expectRefusal(
    () => verifyCorpusFiles(profile, asDirectory.dir, asDirectory.files),
    "corpus-verify-path",
    "entities/shard-0.arrow",
  );
});

it("a record batch without a header is refused", () => {
  const copy = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { omitHeader: true }));
  expectRefusal(
    () => verifyCorpusFiles(profile, copy.dir, copy.files),
    "corpus-verify-header",
    "entities/shard-0.arrow",
  );
});

it("a negative buffer offset, then a negative buffer length, is refused on its own predicate", () => {
  const negativeOffset = mutatedCopy("sources", 0, (bytes) => rebuildMessageBytes(bytes, { bufferOffsets: { 1: -1n } }));
  expectRefusal(
    () => verifyCorpusFiles(profile, negativeOffset.dir, negativeOffset.files),
    "corpus-verify-bounds",
    "sources/shard-0.arrow",
    "values offset -1 is negative",
  );
  const negativeLength = mutatedCopy("sources", 0, (bytes) => rebuildMessageBytes(bytes, { buffers: { 1: -1n } }));
  expectRefusal(
    () => verifyCorpusFiles(profile, negativeLength.dir, negativeLength.files),
    "corpus-verify-bounds",
    "sources/shard-0.arrow",
    "values length -1 is negative",
  );
});

it("a non-nullable field that declares a null is refused, and so is a bitmap that disagrees with its null count", () => {
  const declared = mutatedCopy("entities", 0, (bytes) => rebuildMessageBytes(bytes, { nullCount: 1n }));
  expectRefusal(
    () => verifyCorpusFiles(profile, declared.dir, declared.files),
    "corpus-verify-buffers",
    "entities/shard-0.arrow",
    "declares 1 nulls but is not nullable",
  );
  const carried = freshCopy(replayA);
  const carriedBytes = writeVariant("entities", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entities"),
  }), 1, { column: 0, row: 0 });
  applyVariant(carried.dir, carried.files, "entities", 0, carriedBytes);
  expectRefusal(
    () => verifyCorpusFiles(profile, carried.dir, carried.files),
    "corpus-verify-buffers",
    "entities/shard-0.arrow",
    "is not nullable",
  );
  const disagreeing = freshCopy(replayA);
  const disagreeingBytes = writeVariant("entity_mappings", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entity_mappings"),
  }), 3, { column: 4, row: 1 });
  applyVariant(disagreeing.dir, disagreeing.files, "entity_mappings", 0, disagreeingBytes, "3");
  const renumbered = readFileSync(join(disagreeing.dir, "entity_mappings/shard-0.arrow"));
  const mapped = rebuildMessageBytes(renumbered, { nodeNullCount: { 4: 2n } });
  writeFileSync(join(disagreeing.dir, "entity_mappings/shard-0.arrow"), mapped);
  resealEntry(disagreeing.dir, disagreeing.files, entryIndex(disagreeing.files, "entity_mappings", 0));
  expectRefusal(
    () => verifyCorpusFiles(profile, disagreeing.dir, disagreeing.files),
    "corpus-verify-buffers",
    "entity_mappings/shard-0.arrow",
    "validity marks 1 nulls, declared 2",
  );
  const missing = freshCopy(replayA);
  const missingBytes = writeVariant("entity_mappings", (bound) => ({
    fields: bound.fields.map((field) => arrowFieldFrom(field)),
    metadata: schemaMetaFor("entity_mappings"),
  }), 3);
  applyVariant(missing.dir, missing.files, "entity_mappings", 0, missingBytes, "3");
  const unbacked = rebuildMessageBytes(readFileSync(join(missing.dir, "entity_mappings/shard-0.arrow")), {
    nodeNullCount: { 4: 1n },
  });
  writeFileSync(join(missing.dir, "entity_mappings/shard-0.arrow"), unbacked);
  resealEntry(missing.dir, missing.files, entryIndex(missing.files, "entity_mappings", 0));
  expectRefusal(
    () => verifyCorpusFiles(profile, missing.dir, missing.files),
    "corpus-verify-buffers",
    "entity_mappings/shard-0.arrow",
    "validity is 0 bytes for 3 values",
  );
});

it("a catalogue entry that alone declares another schema version is refused", () => {
  const copy = freshCopy(replayA);
  const index = entryIndex(copy.files, "entities", 0);
  copy.files[index]!.schema_version = profile.descriptor.schemaMajor + 1;
  expectRefusal(
    () => verifyCorpusFiles(profile, copy.dir, copy.files),
    "corpus-verify-catalogue",
    "entities/shard-0.arrow",
    `schema version ${profile.descriptor.schemaMajor + 1}`,
  );
});

/** The string object a Footer → Schema → Field → name slot points at. */
function schemaFieldNameString(bytes: Buffer): number {
  const root = footerTable(bytes);
  const schema = tableAt(bytes, indirectAt(bytes, slotPosition(bytes, root, 1)));
  const fields = indirectAt(bytes, slotPosition(bytes, schema, 1));
  const field = tableAt(bytes, indirectAt(bytes, fields + 4));
  return indirectAt(bytes, slotPosition(bytes, field, 0));
}

it("a FlatBuffer object extent, a slot outside its object and an unterminated string are refused", () => {
  const patches: [(bytes: Buffer, table: FooterTable) => void, string][] = [
    [(bytes, table) => { bytes.writeUInt16LE(60000, table.vtable + 2); }, "object escapes its buffer"],
    [(bytes, table) => {
      const object = bytes.readUInt16LE(table.vtable + 2);
      bytes.writeUInt16LE(object - 2, table.vtable + 4 + 3 * 2);
    }, "escapes its"],
    [(bytes) => {
      const start = schemaFieldNameString(bytes);
      bytes[start + 4 + bytes.readUInt32LE(start)] = 88;
    }, "is not NUL terminated"],
  ];
  for (const [patch, detail] of patches) {
    const copy = mutatedCopy("entities", 0, (bytes) => {
      const target = Buffer.from(bytes);
      patch(target, footerTable(target));
      return target;
    });
    expectRefusal(
      () => verifyCorpusFiles(profile, copy.dir, copy.files),
      "corpus-verify-flatbuffer",
      "entities/shard-0.arrow",
      detail,
    );
  }
});

it("a handle on another object, and a directory that is not its own real path, are refused", () => {
  const { dir, files } = freshCopy(replayA);
  const mine = join(dir, files[entryIndex(files, "entities", 0)]!.path);
  const other = join(dir, files[entryIndex(files, "sources", 0)]!.path);
  const handle = openSync(mine, constants.O_RDONLY);
  try {
    sameIdentity(handle, mine, "entities/shard-0.arrow");
    expectRefusal(
      () => sameIdentity(handle, other, "entities/shard-0.arrow"),
      "corpus-verify-path",
      "entities/shard-0.arrow",
      "is not",
    );
  } finally {
    closeSync(handle);
  }
  const real = join(root, "identity-dir");
  const linked = join(root, "identity-link");
  mkdirSync(real, { recursive: true });
  symlinkSync(real, linked);
  containedDirectory(real, "entities/shard-0.arrow");
  expectRefusal(
    () => containedDirectory(linked, "entities/shard-0.arrow"),
    "corpus-verify-path",
    "entities/shard-0.arrow",
    "changed under the release",
  );
});
