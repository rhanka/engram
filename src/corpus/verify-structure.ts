// Corpus physical verification: IPC structure checks before open (plan/11 P15).
import { Endianness } from "apache-arrow/fb/endianness";
import { FixedSizeBinary as FbFixedSizeBinary } from "apache-arrow/fb/fixed-size-binary";
import { FloatingPoint as FbFloatingPoint } from "apache-arrow/fb/floating-point";
import type { Field as FbField } from "apache-arrow/fb/field";
import { Footer } from "apache-arrow/fb/footer";
import { Int as FbInt } from "apache-arrow/fb/int";
import type { KeyValue } from "apache-arrow/fb/key-value";
import { Message } from "apache-arrow/fb/message";
import { MessageHeader } from "apache-arrow/fb/message-header";
import { MetadataVersion } from "apache-arrow/fb/metadata-version";
import { Precision } from "apache-arrow/fb/precision";
import { RecordBatch as FbRecordBatch } from "apache-arrow/fb/record-batch";
import { Type as FbType } from "apache-arrow/fb/type";
import { ByteBuffer } from "flatbuffers";
import type { ArrowFieldDescriptor, BoundArrowProfile, BoundArrowTable } from "./arrow.js";
export class VerifyFilesError extends Error {
  constructor(readonly code: string, readonly path: string, detail: string) {
    super(`${path}: ${detail} [${code}]`);
    this.name = "VerifyFilesError";
  }
}
export function fail(code: string, path: string, detail: string): never {
  throw new VerifyFilesError(code, path, detail);
}
const INT_NAMES: Record<string, string> = { "32:false": "UInt32", "64:true": "Int64", "64:false": "UInt64" };
function metadataMap(count: number, get: (index: number) => KeyValue | null): Map<string, string> {
  const meta = new Map<string, string>();
  for (let index = 0; index < count; index++) {
    const item = get(index);
    meta.set(item?.key() ?? "", item?.value() ?? "");
  }
  return meta;
}
function sameMeta(actual: Map<string, string>, expected: ReadonlyMap<string, string>): boolean {
  return actual.size === expected.size && [...expected].every(([key, value]) => actual.get(key) === value);
}
function physicalName(field: FbField): string {
  switch (field.typeType()) {
    case FbType.Utf8: { return "Utf8"; }
    case FbType.Binary: { return "Binary"; }
    case FbType.FixedSizeBinary: {
      const concrete = field.type(new FbFixedSizeBinary());
      return `FixedSizeBinary[${concrete.byteWidth()}]`;
    }
    case FbType.Int: {
      const concrete = field.type(new FbInt());
      const key = `${concrete.bitWidth()}:${concrete.isSigned()}`;
      return INT_NAMES[key] ?? key;
    }
    case FbType.FloatingPoint: {
      const concrete = field.type(new FbFloatingPoint());
      return concrete.precision() === Precision.DOUBLE ? "Float64" : `FloatingPoint(${concrete.precision()})`;
    }
    default: { return `Type(${field.typeType()})`; }
  }
}
function checkField(path: string, actual: FbField, expected: ArrowFieldDescriptor): void {
  if (actual.dictionary() !== null) { fail("corpus-verify-dictionary", path, `field ${expected.name} is dictionary-encoded`); }
  if (actual.name() !== expected.name) { fail("corpus-verify-field", path, `field is ${actual.name()}, wanted ${expected.name}`); }
  if (actual.nullable() !== expected.nullable) { fail("corpus-verify-field", path, `field ${expected.name} nullability differs`); }
  const actualType = physicalName(actual);
  if (actualType !== expected.type) { fail("corpus-verify-type", path, `field ${expected.name} is ${actualType}, wanted ${expected.type}`); }
  const meta = metadataMap(actual.customMetadataLength(), (index) => actual.customMetadata(index));
  const expectedMeta = new Map<string, string>();
  if (expected.unit !== null) { expectedMeta.set("engram.unit", expected.unit); }
  if (expected.logicalType !== null) { expectedMeta.set("engram.logical_type", expected.logicalType); }
  if (!sameMeta(meta, expectedMeta)) { fail("corpus-verify-field", path, `field ${expected.name} metadata differs`); }
}
export function checkSchema(path: string, footer: Footer, table: BoundArrowTable, profile: BoundArrowProfile): void {
  if (footer.version() !== MetadataVersion.V5) { fail("corpus-verify-version", path, `footer version ${footer.version()}, wanted V5`); }
  const schema = footer.schema();
  if (schema === null) { fail("corpus-verify-schema", path, "footer carries no schema"); }
  if (schema.endianness() !== Endianness.Little) { fail("corpus-verify-schema", path, "schema is not little-endian"); }
  const meta = metadataMap(schema.customMetadataLength(), (index) => schema.customMetadata(index));
  const expectedMeta = new Map(Object.entries(profile.descriptor.schemaMetadata));
  expectedMeta.set("engram.table", table.name);
  expectedMeta.set("engram.required_features", JSON.stringify(profile.descriptor.requiredFeatures));
  const contract = meta.get("engram.contract");
  if (contract !== expectedMeta.get("engram.contract")) { fail("corpus-verify-contract", path, `contract is ${contract}`); }
  const features = meta.get("engram.required_features");
  if (features !== expectedMeta.get("engram.required_features")) { fail("corpus-verify-feature", path, `required_features is ${features}`); }
  if (!sameMeta(meta, expectedMeta)) { fail("corpus-verify-schema", path, "schema metadata differs from the bound profile"); }
  if (schema.fieldsLength() !== table.fields.length) { fail("corpus-verify-schema", path, `${schema.fieldsLength()} fields, wanted ${table.fields.length}`); }
  for (let index = 0; index < table.fields.length; index++) {
    const field = schema.fields(index);
    if (field === null) { fail("corpus-verify-schema", path, `schema field ${index} is missing`); }
    checkField(path, field, table.fields[index]!);
  }
}
export function checkBatches(path: string, bytes: Buffer, start: number, footer: Footer, table: BoundArrowTable, maxRows: number): bigint {
  let total = 0n;
  for (let index = 0; index < footer.recordBatchesLength(); index++) {
    const block = footer.recordBatches(index);
    if (block === null) { fail("corpus-verify-bounds", path, `batch ${index} block is missing`); }
    const offset = block.offset();
    const metaLength = block.metaDataLength();
    const bodyLength = block.bodyLength();
    const end = offset + 8n + BigInt(metaLength) + bodyLength;
    if (offset < 8n || metaLength < 0 || bodyLength < 0n || end > BigInt(start)) { fail("corpus-verify-bounds", path, `batch ${index} escapes the file`); }
    const at = Number(offset);
    const prefixLength = bytes.readInt32LE(at + 4);
    const prefixBad = bytes.readInt32LE(at) !== -1 || prefixLength < 0 || BigInt(prefixLength) > BigInt(metaLength);
    if (prefixBad) { fail("corpus-verify-bounds", path, `batch ${index} prefix invalid`); }
    let message: Message;
    try {
      message = Message.getRootAsMessage(new ByteBuffer(bytes.subarray(at + 8, at + 8 + prefixLength)));
    } catch {
      fail("corpus-verify-message", path, `batch ${index} message is unparseable`);
    }
    if (message.version() !== MetadataVersion.V5) { fail("corpus-verify-version", path, `batch ${index} version ${message.version()}, wanted V5`); }
    if (message.headerType() !== MessageHeader.RecordBatch) { fail("corpus-verify-message", path, `batch ${index} header is not a record batch`); }
    if (message.bodyLength() !== bodyLength) { fail("corpus-verify-bounds", path, `batch ${index} body length differs from its block`); }
    const batch = message.header(new FbRecordBatch());
    if (batch === null) { fail("corpus-verify-message", path, `batch ${index} header is missing`); }
    if (batch.compression() !== null) { fail("corpus-verify-compression", path, `batch ${index} is compressed`); }
    if (batch.length() < 0n || batch.length() > BigInt(maxRows)) { fail("corpus-verify-rows", path, `batch ${index} has ${batch.length()} rows`); }
    total += batch.length();
    if (batch.nodesLength() !== table.fields.length) { fail("corpus-verify-message", path, `batch ${index} has ${batch.nodesLength()} field nodes`); }
    for (let node = 0; node < batch.nodesLength(); node++) {
      if (batch.nodes(node)?.length() !== batch.length()) { fail("corpus-verify-message", path, `batch ${index} field ${node} length differs`); }
    }
    for (let buffer = 0; buffer < batch.buffersLength(); buffer++) {
      const region = batch.buffers(buffer);
      if (region === null) { fail("corpus-verify-bounds", path, `batch ${index} buffer ${buffer} is missing`); }
      const bad = region.offset() < 0n || region.length() < 0n || region.offset() + region.length() > bodyLength;
      if (bad) { fail("corpus-verify-bounds", path, `batch ${index} buffer ${buffer} escapes the body`); }
    }
  }
  return total;
}
