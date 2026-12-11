import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { endianness } from "node:os";
import { join } from "node:path";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { ArrowFieldDescriptor, ArrowHost, BoundArrowProfile, BoundArrowTable } from "./arrow.js";
import type { Row } from "./membership-rows.js";

export type CorpusTables = Readonly<Record<string, readonly Row[]>>;
export interface CorpusShard {
  role: string;
  shard: number;
  schema_version: number;
  path: string;
  sha256: string;
  bytes: string;
  rows: string;
}

function physicalValue(field: ArrowFieldDescriptor, value: unknown): unknown {
  if (value === null && field.nullable) {
    return null;
  }
  if (value == null) {
    throw new Error(`Missing value for ${field.name}`);
  }
  switch (field.type) {
    case "FixedSizeBinary[32]":
      if (typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value)) {
        return Buffer.from(value.slice(7), "hex");
      }
      break;
    case "Binary":
      if (typeof value === "string" && Buffer.from(value, "base64url").toString("base64url") === value) {
        return Buffer.from(value, "base64url");
      }
      break;
    case "Int64":
    case "UInt64":
      if (typeof value === "string" && /^(?:0|-?[1-9][0-9]*)$/.test(value)) {
        const number = BigInt(value);
        const bounded = field.type === "Int64" ? BigInt.asIntN(64, number) : BigInt.asUintN(64, number);
        if (number === bounded) {
          return number;
        }
      }
      break;
    case "Utf8":
      if (field.logicalType === "rfc8785") {
        // Row projectors carry canonical JSON text. Replay rows carry parsed arrays and objects.
        return canonicalBytes(typeof value === "string" ? JSON.parse(value) : value);
      }
      if (typeof value === "string") {
        return value;
      }
      break;
    case "UInt32":
      if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffffff) {
        return value;
      }
      break;
    case "Float64":
      if (typeof value === "number" && Number.isFinite(value)) {
        return value;
      }
      break;
  }
  throw new Error(`Invalid ${field.type} value for ${field.name}`);
}

function recordBatch(arrow: ArrowHost, table: BoundArrowTable, rows: Row[]) {
  const children = table.fields.map((field, index) => arrow.vectorFromArray(
    rows.map((row) => physicalValue(field, row[field.name])),
    table.schema.fields[index]!.type,
  ).data[0]!);
  const data = arrow.makeData({ type: new arrow.Struct(table.schema.fields), children, length: rows.length });
  return new arrow.RecordBatch(table.schema, data);
}

function writeShardBytes(path: string, bytes: Uint8Array): void {
  const fd = openSync(path, "w");
  try {
    for (let offset = 0; offset < bytes.length;) {
      const count = writeSync(fd, bytes, offset, bytes.length - offset);
      if (count === 0) {
        throw new Error(`Short write for ${path}`);
      }
      offset += count;
    }
  } finally {
    closeSync(fd);
  }
}

export function writeCorpusShards(profile: BoundArrowProfile, directory: string, tables: CorpusTables): CorpusShard[] {
  if (endianness() !== "LE") {
    throw new Error("Corpus Arrow IPC requires a little-endian host");
  }
  const { arrow, descriptor } = profile;
  const { shardCount, maxBatchRows } = descriptor.format;
  const files: CorpusShard[] = [];
  for (const table of profile.tables) {
    const sorted = (tables[table.name] ?? []).map((row) => ({
      row, key: Buffer.from(canonicalBytes(table.primaryKey.map((field) => row[field])), "utf8"),
    })).sort((a, b) => Buffer.compare(a.key, b.key));
    for (let index = 1; index < sorted.length; index++) {
      if (sorted[index]!.key.equals(sorted[index - 1]!.key)) {
        throw new Error(`Duplicate primary key in ${table.name}`);
      }
    }
    mkdirSync(join(directory, table.name), { recursive: true });
    for (let shard = 0; shard < shardCount; shard++) {
      const writer = new arrow.RecordBatchFileWriter({ compressionType: null });
      writer.reset(undefined, table.schema);
      for (let offset = shard; offset < sorted.length; offset += shardCount * maxBatchRows) {
        const batch: Row[] = [];
        const end = Math.min(sorted.length, offset + shardCount * maxBatchRows);
        for (let index = offset; index < end; index += shardCount) {
          batch.push(sorted[index]!.row);
        }
        writer.write(recordBatch(arrow, table, batch));
      }
      const bytes = writer.finish().toUint8Array(true);
      const path = `${table.name}/shard-${shard}.arrow`;
      writeShardBytes(join(directory, path), bytes);
      files.push({
        role: table.name, shard, path, schema_version: descriptor.schemaMajor, bytes: String(bytes.length),
        rows: String(Math.floor((sorted.length + shardCount - shard - 1) / shardCount)),
        sha256: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
      });
    }
  }
  return files;
}
