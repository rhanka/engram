// Corpus physical verification: IPC structure checks before open (plan/11 P15).
import { Endianness } from "apache-arrow/fb/endianness";
import { MetadataVersion } from "apache-arrow/fb/metadata-version";
import { Precision } from "apache-arrow/fb/precision";
import { Type } from "apache-arrow/fb/type";
import type { ArrowFieldDescriptor, BoundArrowProfile, BoundArrowTable } from "./arrow.js";
import { fail } from "./verify-error.js";
import { type FbTable, FlatBuffer } from "./verify-flatbuffer.js";

export { VerifyFilesError } from "./verify-error.js";

/** Vtable slots of Footer, Schema, Field and KeyValue. */
export const FOOTER = { version: 0, schema: 1, dictionaries: 2, recordBatches: 3 };
const SCHEMA = { endianness: 0, fields: 1, customMetadata: 2, features: 3 };
const FIELD = { name: 0, nullable: 1, typeType: 2, type: 3, dictionary: 4, customMetadata: 6 };
const KEY_VALUE = { key: 0, value: 1 };
const MESSAGE = { version: 0, headerType: 1, header: 2, bodyLength: 3 };
const INT_NAMES: Record<string, string> = { "32:false": "UInt32", "64:true": "Int64", "64:false": "UInt64" };

/** The footer table of a shard, read through a window that stops at its trailer. */
export interface CorpusFooter { readonly root: FbTable; readonly start: number; }

function metadataMap(table: FbTable, slot: number, path: string, what: string): Map<string, string> {
  const vector = table.vector(slot, 4, `${what} custom_metadata`);
  const meta = new Map<string, string>();
  for (let index = 0; index < vector.length; index++) {
    const entry = table.element(vector.at + index * 4, `${what} custom_metadata ${index}`);
    const key = entry.text(KEY_VALUE.key, `${what} metadata key ${index}`);
    const value = entry.text(KEY_VALUE.value, `${what} metadata value ${index}`);
    if (key === null || value === null || key.length === 0) { fail("corpus-verify-metadata", path, `${what} metadata entry ${index} is malformed`); }
    if (meta.has(key)) { fail("corpus-verify-metadata", path, `${what} metadata key ${key} is repeated`); }
    meta.set(key, value);
  }
  return meta;
}

function sameMeta(actual: Map<string, string>, expected: ReadonlyMap<string, string>): boolean {
  return actual.size === expected.size && [...expected].every(([key, value]) => actual.get(key) === value);
}

function physicalName(path: string, field: FbTable, name: string): string {
  const kind = field.uint8(FIELD.typeType, `field ${name} type`, Type.NONE);
  switch (kind) {
    case Type.Utf8: { return "Utf8"; }
    case Type.Binary: { return "Binary"; }
    case Type.FixedSizeBinary: {
      const concrete = field.table(FIELD.type, `field ${name} FixedSizeBinary`);
      const width = concrete === null ? -1 : concrete.int32(0, `field ${name} byteWidth`, -1);
      return `FixedSizeBinary[${width}]`;
    }
    case Type.Int: {
      const concrete = field.table(FIELD.type, `field ${name} Int`);
      const bits = concrete === null ? 0 : concrete.int32(0, `field ${name} bitWidth`, 0);
      const signed = concrete !== null && concrete.flag(1, `field ${name} isSigned`, false);
      return INT_NAMES[`${bits}:${signed}`] ?? `${bits}:${signed}`;
    }
    case Type.FloatingPoint: {
      const concrete = field.table(FIELD.type, `field ${name} FloatingPoint`);
      const precision = concrete === null ? Precision.HALF : concrete.int16(0, `field ${name} precision`, Precision.HALF);
      return precision === Precision.DOUBLE ? "Float64" : `FloatingPoint(${precision})`;
    }
    default: { return `Type(${kind})`; }
  }
}

function checkField(path: string, field: FbTable, expected: ArrowFieldDescriptor): void {
  if (field.table(FIELD.dictionary, `field ${expected.name} dictionary`) !== null) {
    fail("corpus-verify-dictionary", path, `field ${expected.name} is dictionary-encoded`);
  }
  const name = field.text(FIELD.name, `field ${expected.name} name`);
  if (name !== expected.name) { fail("corpus-verify-field", path, `field is ${name}, wanted ${expected.name}`); }
  if (field.flag(FIELD.nullable, `field ${expected.name} nullable`, false) !== expected.nullable) {
    fail("corpus-verify-field", path, `field ${expected.name} nullability differs`);
  }
  const actualType = physicalName(path, field, expected.name);
  if (actualType !== expected.type) { fail("corpus-verify-type", path, `field ${expected.name} is ${actualType}, wanted ${expected.type}`); }
  const meta = metadataMap(field, FIELD.customMetadata, path, `field ${expected.name}`);
  const expectedMeta = new Map<string, string>();
  if (expected.unit !== null) { expectedMeta.set("engram.unit", expected.unit); }
  if (expected.logicalType !== null) { expectedMeta.set("engram.logical_type", expected.logicalType); }
  if (!sameMeta(meta, expectedMeta)) { fail("corpus-verify-field", path, `field ${expected.name} metadata differs`); }
}

export function parseFooter(path: string, bytes: Buffer, start: number): CorpusFooter {
  return { root: new FlatBuffer(bytes, path, start, bytes.length - 10).root("footer"), start };
}

export function checkSchema(path: string, footer: CorpusFooter, table: BoundArrowTable, profile: BoundArrowProfile): void {
  const version = footer.root.int16(FOOTER.version, "footer version", MetadataVersion.V1);
  if (version !== MetadataVersion.V5) { fail("corpus-verify-version", path, `footer version ${version}, wanted V5`); }
  const schema = footer.root.table(FOOTER.schema, "footer schema");
  if (schema === null) { fail("corpus-verify-schema", path, "footer carries no schema"); }
  const endianness = schema.int16(SCHEMA.endianness, "schema endianness", Endianness.Little);
  if (endianness !== Endianness.Little) { fail("corpus-verify-schema", path, `schema endianness is ${endianness}`); }
  if (schema.vector(SCHEMA.features, 8, "schema features").length !== 0) { fail("corpus-verify-feature", path, "schema declares optional features"); }
  const meta = metadataMap(schema, SCHEMA.customMetadata, path, "schema");
  const expectedMeta = new Map(Object.entries(profile.descriptor.schemaMetadata));
  expectedMeta.set("engram.table", table.name);
  expectedMeta.set("engram.required_features", JSON.stringify(profile.descriptor.requiredFeatures));
  const contract = meta.get("engram.contract");
  if (contract !== expectedMeta.get("engram.contract")) { fail("corpus-verify-contract", path, `contract is ${contract}`); }
  const features = meta.get("engram.required_features");
  if (features !== expectedMeta.get("engram.required_features")) { fail("corpus-verify-feature", path, `required_features is ${features}`); }
  if (!sameMeta(meta, expectedMeta)) { fail("corpus-verify-schema", path, "schema metadata differs from the bound profile"); }
  const fields = schema.vector(SCHEMA.fields, 4, "schema fields");
  if (fields.length !== table.fields.length) { fail("corpus-verify-schema", path, `${fields.length} fields, wanted ${table.fields.length}`); }
  for (let index = 0; index < table.fields.length; index++) {
    checkField(path, schema.element(fields.at + index * 4, `schema field ${index}`), table.fields[index]!);
  }
}
