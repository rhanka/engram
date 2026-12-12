// Corpus physical verification: IPC buffer layout per physical field type (P15).
// A batch whose buffer vector does not match the fields of the bound profile, or
// whose buffers do not hold their declared values, is refused before any open.
import type { ArrowFieldDescriptor, ArrowPhysicalTypeName } from "./arrow.js";
import type { FbTable } from "./verify-flatbuffer.js";
import { fail } from "./verify-error.js";

const NODE = 16;
const BUFFER = 16;
const NODES = 1;
const BUFFERS = 2;
const VARIABLE = new Set<ArrowPhysicalTypeName>(["Utf8", "Binary"]);
/** Physical width in bytes; zero marks a variable-width layout with an offsets vector. */
const WIDTH: Readonly<Record<ArrowPhysicalTypeName, number>> = {
  Utf8: 0, Binary: 0, "FixedSizeBinary[32]": 32, UInt32: 4, Int64: 8, UInt64: 8, Float64: 8,
};

interface Region { readonly start: number; readonly length: number; }

function region(bytes: Buffer, at: number, bodyStart: number, bodyLength: bigint, path: string, what: string): Region {
  const offset = bytes.readBigInt64LE(at);
  const length = bytes.readBigInt64LE(at + 8);
  if (offset < 0n || length < 0n || offset + length > bodyLength) {
    fail("corpus-verify-bounds", path, `${what} escapes the body: ${offset} + ${length} of ${bodyLength}`);
  }
  return { start: bodyStart + Number(offset), length: Number(length) };
}

function checkOffsets(path: string, bytes: Buffer, offsets: Region, values: Region, field: ArrowFieldDescriptor, rows: bigint, nulls: bigint): void {
  if (offsets.length === 0) {
    if (nulls !== rows) { fail("corpus-verify-buffers", path, `field ${field.name} has no offsets for ${rows} values`); }
    return;
  }
  if (offsets.length < (Number(rows) + 1) * 4) { fail("corpus-verify-buffers", path, `field ${field.name} offsets are ${offsets.length} bytes for ${rows} values`); }
  let previous = 0;
  for (let index = 0; index <= Number(rows); index++) {
    const value = bytes.readInt32LE(offsets.start + index * 4);
    if (value < previous) { fail("corpus-verify-offsets", path, `field ${field.name} offset ${index} is ${value}, below ${previous}`); }
    previous = value;
  }
  if (previous > values.length) { fail("corpus-verify-offsets", path, `field ${field.name} offsets reach ${previous}, beyond ${values.length} bytes`); }
}

function checkField(path: string, bytes: Buffer, at: number, field: ArrowFieldDescriptor, rows: bigint, nulls: bigint, bodyStart: number, bodyLength: bigint): void {
  const validity = region(bytes, at, bodyStart, bodyLength, path, `field ${field.name} validity`);
  if (nulls === 0n && validity.length !== 0) { fail("corpus-verify-buffers", path, `field ${field.name} carries a validity bitmap without nulls`); }
  if (nulls > 0n && validity.length < Number((rows + 7n) / 8n)) { fail("corpus-verify-buffers", path, `field ${field.name} validity is ${validity.length} bytes for ${rows} values`); }
  const first = region(bytes, at + BUFFER, bodyStart, bodyLength, path, `field ${field.name} values`);
  if (VARIABLE.has(field.type)) {
    checkOffsets(path, bytes, first, region(bytes, at + 2 * BUFFER, bodyStart, bodyLength, path, `field ${field.name} data`), field, rows, nulls);
    return;
  }
  if (BigInt(first.length) < rows * BigInt(WIDTH[field.type])) {
    fail("corpus-verify-buffers", path, `field ${field.name} holds ${first.length} bytes for ${rows} values of ${field.type}`);
  }
}

function count(field: ArrowFieldDescriptor): number {
  return VARIABLE.has(field.type) ? 3 : 2;
}

export function checkBuffers(
  path: string,
  bytes: Buffer,
  batch: FbTable,
  fields: readonly ArrowFieldDescriptor[],
  rows: bigint,
  bodyStart: number,
  bodyLength: bigint,
): void {
  const nodes = batch.vector(NODES, NODE, "batch field nodes");
  if (nodes.length !== fields.length) { fail("corpus-verify-nodes", path, `batch carries ${nodes.length} field nodes, wanted ${fields.length}`); }
  const buffers = batch.vector(BUFFERS, BUFFER, "batch buffers");
  const wanted = fields.reduce((total, field) => total + count(field), 0);
  if (buffers.length !== wanted) { fail("corpus-verify-buffers", path, `batch carries ${buffers.length} buffers, wanted ${wanted}`); }
  let base = 0;
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index]!;
    const node = nodes.at + index * NODE;
    const length = bytes.readBigInt64LE(node);
    const nulls = bytes.readBigInt64LE(node + 8);
    if (length !== rows) { fail("corpus-verify-message", path, `field ${field.name} node length ${length}, wanted ${rows}`); }
    if (nulls < 0n || nulls > length) { fail("corpus-verify-message", path, `field ${field.name} null count ${nulls} is out of range`); }
    checkField(path, bytes, buffers.at + base * BUFFER, field, length, nulls, bodyStart, bodyLength);
    base += count(field);
  }
}
