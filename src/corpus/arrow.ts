// Corpus physical schema: Arrow descriptor binding and lazy host (plan/11 P12).
import { createHash } from "node:crypto";
import type * as ApacheArrow from "apache-arrow";
import { readKitAsset, readKitAssetFromEnv } from "./contract-assets.js";
export const ARROW_DESCRIPTOR_ASSET = "schemas/engram-corpus-arrow-v1.json";
export const ARROW_PROFILE_SHA256 = "cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3";
export const ARROW_PHYSICAL_TYPES = ["Utf8", "FixedSizeBinary[32]", "Binary", "UInt64", "Int64", "UInt32", "Float64"] as const;
export type ArrowHost = typeof ApacheArrow;
export type ArrowPhysicalTypeName = (typeof ARROW_PHYSICAL_TYPES)[number];
export interface ArrowFieldDescriptor { name: string; type: ArrowPhysicalTypeName; nullable: boolean; unit: string | null; logicalType: string | null; }
export interface ArrowTableDescriptor { group: string; name: string; primaryKey: string[]; fields: ArrowFieldDescriptor[]; }
export interface ArrowFormatDescriptor { container: string; metadataVersion: string; endianness: string; compression: string; maxBatchRows: number; shardCount: number; }
export interface ArrowProfileDescriptor { schema: string; schemaMajor: number; format: ArrowFormatDescriptor; schemaMetadata: Record<string, string>; requiredFeatures: string[]; tables: ArrowTableDescriptor[]; }
export interface LoadedArrowDescriptor { rawBytes: Buffer; rawSha256: string; profileDigest: string; descriptor: ArrowProfileDescriptor; }
export interface BoundArrowTable { group: string; name: string; primaryKey: readonly string[]; fields: readonly ArrowFieldDescriptor[]; schema: ApacheArrow.Schema; }
export interface BoundArrowProfile extends LoadedArrowDescriptor { arrow: ArrowHost; tables: readonly BoundArrowTable[]; byName: ReadonlyMap<string, BoundArrowTable>; }
export class CorpusArrowError extends Error {
  constructor(readonly code: string, detail: string, cause?: unknown) {
    super(`${detail} [${code}]`, cause !== undefined ? { cause } : undefined);
    this.name = "CorpusArrowError";
  }
}
const VALID_TYPES = new Set<string>(ARROW_PHYSICAL_TYPES);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isPosInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
function badDescriptor(detail: string): never { throw new CorpusArrowError("corpus-arrow-descriptor-invalid", detail); }
function parseField(raw: unknown, tableName: string): ArrowFieldDescriptor {
  if (!isObj(raw) || !isStr(raw["name"]) || !isStr(raw["type"]) || !VALID_TYPES.has(raw["type"]) || typeof raw["nullable"] !== "boolean") {
    badDescriptor(`invalid field in table ${tableName}`);
  }
  const unit = raw["unit"] === undefined ? null : raw["unit"];
  const logicalType = raw["logicalType"] === undefined ? null : raw["logicalType"];
  if ((unit !== null && !isStr(unit)) || (logicalType !== null && !isStr(logicalType))) {
    badDescriptor(`invalid metadata on ${tableName}.${raw["name"]}`);
  }
  return { name: raw["name"], type: raw["type"] as ArrowPhysicalTypeName, nullable: raw["nullable"], unit, logicalType };
}
function parseTable(raw: unknown): ArrowTableDescriptor {
  if (!isObj(raw) || !isStr(raw["group"]) || !isStr(raw["name"]) || !Array.isArray(raw["fields"]) || raw["fields"].length === 0 || !Array.isArray(raw["primaryKey"]) || raw["primaryKey"].length === 0) {
    badDescriptor("invalid table descriptor");
  }
  const fields = raw["fields"].map((f) => parseField(f, raw["name"] as string));
  const fieldNames = new Set(fields.map((f) => f.name));
  if (fieldNames.size !== fields.length) badDescriptor(`duplicate field name in table ${raw["name"]}`);
  if (!raw["primaryKey"].every((k) => isStr(k) && fieldNames.has(k)) || new Set(raw["primaryKey"]).size !== raw["primaryKey"].length) {
    badDescriptor(`invalid primaryKey in table ${raw["name"]}`);
  }
  return { group: raw["group"], name: raw["name"], primaryKey: [...(raw["primaryKey"] as string[])], fields };
}
export function parseArrowDescriptor(rawBytes: Buffer): ArrowProfileDescriptor {
  let doc: unknown;
  try { doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes)); }
  catch (cause) { throw new CorpusArrowError("corpus-arrow-descriptor-invalid", "descriptor is not valid UTF-8 JSON", cause); }
  if (!isObj(doc) || doc["schema"] !== "engram_corpus_arrow_v1" || doc["schemaMajor"] !== 1) badDescriptor("unsupported Arrow profile schema");
  const fmt = doc["format"];
  if (!isObj(fmt) || fmt["container"] !== "Arrow IPC File" || fmt["metadataVersion"] !== "V5" || fmt["endianness"] !== "little" || fmt["compression"] !== "none" || !isPosInt(fmt["maxBatchRows"]) || !isPosInt(fmt["shardCount"])) {
    badDescriptor("unsupported Arrow IPC format settings");
  }
  const metaRaw = doc["schemaMetadata"];
  if (!isObj(metaRaw)) badDescriptor("missing schemaMetadata");
  const schemaMetadata: Record<string, string> = {};
  for (const [k, v] of Object.entries(metaRaw)) {
    if (!isStr(v)) badDescriptor(`invalid schemaMetadata.${k}`);
    schemaMetadata[k] = v;
  }
  if (schemaMetadata["engram.contract"] !== "engram_corpus_arrow_v1" || schemaMetadata["engram.schema_major"] !== "1" || schemaMetadata["engram.ipc"] !== "file-v5-le-uncompressed") {
    badDescriptor("invalid required schemaMetadata values");
  }
  const feats = doc["requiredFeatures"];
  if (!Array.isArray(feats) || feats.length === 0 || !feats.every(isStr) || new Set(feats).size !== feats.length) badDescriptor("invalid requiredFeatures");
  const tablesRaw = doc["tables"];
  if (!Array.isArray(tablesRaw) || tablesRaw.length === 0) badDescriptor("missing tables");
  const tables = tablesRaw.map(parseTable);
  if (new Set(tables.map((t) => t.name)).size !== tables.length) badDescriptor("duplicate table name");
  return {
    schema: doc["schema"], schemaMajor: doc["schemaMajor"],
    format: { container: fmt["container"], metadataVersion: fmt["metadataVersion"], endianness: fmt["endianness"], compression: fmt["compression"], maxBatchRows: fmt["maxBatchRows"], shardCount: fmt["shardCount"] },
    schemaMetadata, requiredFeatures: [...feats], tables,
  };
}
export function loadArrowDescriptor(kitRoot?: string): LoadedArrowDescriptor {
  const rawBytes = kitRoot === undefined ? readKitAssetFromEnv(ARROW_DESCRIPTOR_ASSET) : readKitAsset(kitRoot, ARROW_DESCRIPTOR_ASSET);
  const rawSha256 = createHash("sha256").update(rawBytes).digest("hex");
  return { rawBytes, rawSha256, profileDigest: `sha256:${rawSha256}`, descriptor: parseArrowDescriptor(rawBytes) };
}
export async function loadArrowHost(): Promise<ArrowHost> {
  try { return await import("apache-arrow"); }
  catch (cause) { throw new CorpusArrowError("corpus-arrow-host-missing", 'Arrow host "apache-arrow" could not be resolved; install apache-arrow@21.2.0', cause); }
}
export function physicalDataType(arrow: ArrowHost, typeName: string): ApacheArrow.DataType {
  switch (typeName) {
    case "Utf8": return new arrow.Utf8();
    case "FixedSizeBinary[32]": return new arrow.FixedSizeBinary(32);
    case "Binary": return new arrow.Binary();
    case "UInt64": return new arrow.Uint64();
    case "Int64": return new arrow.Int64();
    case "UInt32": return new arrow.Uint32();
    case "Float64": return new arrow.Float64();
    default: throw new CorpusArrowError("corpus-arrow-type-unsupported", `unsupported Arrow physical type: ${typeName}`);
  }
}
export function bindTableSchema(arrow: ArrowHost, descriptor: ArrowProfileDescriptor, table: ArrowTableDescriptor): BoundArrowTable {
  const fields = table.fields.map((f) => {
    const meta = new Map<string, string>();
    if (f.unit !== null) meta.set("engram.unit", f.unit);
    if (f.logicalType !== null) meta.set("engram.logical_type", f.logicalType);
    return new arrow.Field(f.name, physicalDataType(arrow, f.type), f.nullable, meta.size > 0 ? meta : null);
  });
  const schemaMeta = new Map<string, string>(Object.entries(descriptor.schemaMetadata));
  schemaMeta.set("engram.table", table.name);
  schemaMeta.set("engram.required_features", JSON.stringify(descriptor.requiredFeatures));
  const schema = new arrow.Schema(fields, schemaMeta, null, arrow.MetadataVersion.V5);
  return { group: table.group, name: table.name, primaryKey: [...table.primaryKey], fields: table.fields.map((f) => ({ ...f })), schema };
}
export async function bindArrowProfile(kitRoot?: string): Promise<BoundArrowProfile> {
  const loaded = loadArrowDescriptor(kitRoot);
  const arrow = await loadArrowHost();
  const tables = loaded.descriptor.tables.map((t) => bindTableSchema(arrow, loaded.descriptor, t));
  return { ...loaded, arrow, tables, byName: new Map(tables.map((t) => [t.name, t])) };
}
