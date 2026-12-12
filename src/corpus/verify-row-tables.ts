import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Binary, Data, Utf8 } from "apache-arrow";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import type { ArrowFieldDescriptor, BoundArrowProfile, BoundArrowTable } from "./arrow.js";
import type { Row } from "./membership-rows.js";
import type { CorpusShard } from "./shards.js";

export function requireRow(condition: unknown, detail: string): asserts condition {
  if (!condition) {
    throw new Error(`${detail} [corpus-verify-logical]`);
  }
}

export const rawSha256 = (bytes: Uint8Array): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

export function joinedRow(rows: ReadonlyMap<unknown, Row>, key: unknown, field: string): Row {
  const row = rows.get(key);
  requireRow(row !== undefined, `${field}: missing ${String(key)}`);
  return row;
}

function logicalValue(field: ArrowFieldDescriptor, value: unknown): unknown {
  if (value === null) {
    requireRow(field.nullable, `${field.name} is null`);
    return null;
  }
  switch (field.type) {
    case "FixedSizeBinary[32]":
      return `sha256:${Buffer.from(value as Uint8Array).toString("hex")}`;
    case "Binary":
      return Buffer.from(value as Uint8Array).toString("base64url");
    case "Int64":
    case "UInt64":
      return String(value);
    case "Utf8":
      if (field.logicalType === "rfc8785") {
        const parsed: unknown = JSON.parse(value as string);
        requireRow(canonicalBytes(parsed) === value, `${field.name} is not canonical JSON`);
        return parsed;
      }
      return value;
    case "Float64":
      requireRow(Number.isFinite(value), `${field.name} is not finite`);
      return value;
    default:
      return value;
  }
}

function variableValue(data: Data<Utf8 | Binary>, field: ArrowFieldDescriptor, index: number, utf8: TextDecoder): unknown {
  if (!data.getValid(index)) {
    return null;
  }
  const start = data.valueOffsets[index];
  const end = data.valueOffsets[index + 1];
  requireRow(start !== undefined && end !== undefined && start >= 0 && start <= end && end <= data.values.length,
    `invalid offsets for ${field.name}`);
  const bytes = data.values.subarray(start, end);
  if (field.type === "Utf8") {
    try {
      return utf8.decode(bytes);
    } catch (cause) {
      throw new Error(`invalid UTF-8 for ${field.name}`, { cause });
    }
  }
  return bytes;
}

function decodeShard(profile: BoundArrowProfile, table: BoundArrowTable, directory: string, entry: CorpusShard): Row[] {
  try {
    const bytes = readFileSync(join(directory, entry.path));
    // Decode only the bytes authenticated by the preceding physical checks.
    requireRow(rawSha256(bytes) === entry.sha256, "shard changed after physical verification");
    const rows: Row[] = [];
    const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    for (const batch of profile.arrow.RecordBatchReader.from(bytes)) {
      const columns = table.fields.map((_, index) => batch.getChildAt(index)!);
      for (let index = 0; index < batch.numRows; index++) {
        const row: Row = {};
        for (const [column, field] of table.fields.entries()) {
          const vector = columns[column]!;
          if (field.type === "Utf8" || field.type === "Binary") {
            const data = vector.data[0] as Data<Utf8 | Binary>;
            row[field.name] = logicalValue(field, variableValue(data, field, index, utf8));
          } else {
            row[field.name] = logicalValue(field, vector.get(index));
          }
        }
        rows.push(row);
      }
    }
    return rows;
  } catch (cause) {
    throw new Error(`${entry.path}: ${String(cause)}`, { cause });
  }
}

export function decodeCorpusTables(profile: BoundArrowProfile, directory: string, files: readonly CorpusShard[]): Record<string, Row[]> {
  const tables: Record<string, Row[]> = {};
  for (const table of profile.tables) {
    const shards = files.filter((file) => file.role === table.name).map((file) => decodeShard(profile, table, directory, file));
    const rows: Row[] = [];
    let previous: Buffer | undefined;
    for (let index = 0, total = shards.reduce((count, shard) => count + shard.length, 0); index < total; index++) {
      const row = shards[index % shards.length]![Math.floor(index / shards.length)];
      requireRow(row !== undefined, `${table.name} shard distribution`);
      const key = Buffer.from(canonicalBytes(table.primaryKey.map((field) => row[field])));
      const order = previous === undefined ? -1 : Buffer.compare(previous, key);
      requireRow(order !== 0, `${table.name} duplicate primary key ${key}`);
      requireRow(order < 0, `${table.name} sort order at ${key}`);
      rows.push(row);
      previous = key;
    }
    tables[table.name] = rows;
  }
  return tables;
}
