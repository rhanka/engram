// Corpus physical verification: bounds-checked FlatBuffer reads (plan/11 P15).
// The generated accessors return a plausible value for a malformed table, so
// every vtable, offset, vector and string read is checked here before it is used.
import { fail } from "./verify-error.js";

const FLATBUFFER = "corpus-verify-flatbuffer";

/** A window `[base, limit)` of a file. Reads outside it refuse; they never clamp. */
export class FlatBuffer {
  constructor(readonly bytes: Buffer, readonly path: string, readonly base: number, readonly limit: number) {}

  need(at: number, size: number, what: string): void {
    if (!Number.isSafeInteger(at) || at < this.base || size < 0 || at + size > this.limit) {
      fail(FLATBUFFER, this.path, `${what} escapes its buffer: ${at} + ${size} outside [${this.base}, ${this.limit}]`);
    }
  }

  root(what: string): FbTable {
    this.need(this.base, 4, `${what} root`);
    const at = this.base + this.bytes.readUInt32LE(this.base);
    if (at < this.base + 4) { fail(FLATBUFFER, this.path, `${what} root offset ${at - this.base} is too small`); }
    this.need(at, 4, `${what} root`);
    return new FbTable(this, at);
  }
}

/** A table read through its vtable, every slot checked against its own object and the window. */
export class FbTable {
  constructor(readonly fb: FlatBuffer, readonly pos: number) {}

  vtable(what: string): { at: number; size: number; object: number } {
    this.fb.need(this.pos, 4, `${what} vtable offset`);
    const back = this.fb.bytes.readInt32LE(this.pos);
    if (back === 0) { fail(FLATBUFFER, this.fb.path, `${what} vtable offset is zero`); }
    const at = this.pos - back;
    this.fb.need(at, 4, `${what} vtable`);
    const size = this.fb.bytes.readUInt16LE(at);
    const object = this.fb.bytes.readUInt16LE(at + 2);
    if (size < 4 || size % 2 !== 0) { fail(FLATBUFFER, this.fb.path, `${what} vtable length ${size} is invalid`); }
    if (object < 4) { fail(FLATBUFFER, this.fb.path, `${what} object length ${object} is invalid`); }
    this.fb.need(at, size, `${what} vtable`);
    this.fb.need(this.pos, object, `${what} object`);
    return { at, size, object };
  }

  slot(index: number, size: number, what: string): number | null {
    const table = this.vtable(what);
    if (4 + index * 2 >= table.size) { return null; }
    const delta = this.fb.bytes.readUInt16LE(table.at + 4 + index * 2);
    if (delta === 0) { return null; }
    if (delta < 4) { fail(FLATBUFFER, this.fb.path, `${what} field ${index} sits at ${delta}`); }
    if (delta + size > table.object) {
      fail(FLATBUFFER, this.fb.path, `${what} field ${index} at ${delta} escapes its ${table.object}-byte object`);
    }
    return this.pos + delta;
  }

  flag(index: number, what: string, fallback: boolean): boolean {
    const at = this.slot(index, 1, what);
    return at === null ? fallback : this.fb.bytes.readInt8(at) !== 0;
  }

  int16(index: number, what: string, fallback: number): number {
    const at = this.slot(index, 2, what);
    return at === null ? fallback : this.fb.bytes.readInt16LE(at);
  }

  int32(index: number, what: string, fallback: number): number {
    const at = this.slot(index, 4, what);
    return at === null ? fallback : this.fb.bytes.readInt32LE(at);
  }

  uint8(index: number, what: string, fallback: number): number {
    const at = this.slot(index, 1, what);
    return at === null ? fallback : this.fb.bytes.readUInt8(at);
  }

  int64(index: number, what: string, fallback: bigint): bigint {
    const at = this.slot(index, 8, what);
    return at === null ? fallback : this.fb.bytes.readBigInt64LE(at);
  }

  table(index: number, what: string): FbTable | null {
    const at = this.slot(index, 4, what);
    if (at === null) { return null; }
    const pos = at + this.fb.bytes.readUInt32LE(at);
    this.fb.need(pos, 4, what);
    return new FbTable(this.fb, pos);
  }

  text(index: number, what: string): string | null {
    const at = this.slot(index, 4, what);
    if (at === null) { return null; }
    const start = at + this.fb.bytes.readUInt32LE(at);
    this.fb.need(start, 4, `${what} length`);
    const length = this.fb.bytes.readUInt32LE(start);
    this.fb.need(start + 4, length + 1, what);
    if (this.fb.bytes.readUInt8(start + 4 + length) !== 0) { fail(FLATBUFFER, this.fb.path, `${what} is not NUL terminated`); }
    return this.fb.bytes.toString("utf8", start + 4, start + 4 + length);
  }

  vector(index: number, stride: number, what: string): { at: number; length: number } {
    const at = this.slot(index, 4, what);
    if (at === null) { return { at: 0, length: 0 }; }
    const start = at + this.fb.bytes.readUInt32LE(at);
    this.fb.need(start, 4, `${what} length`);
    const length = this.fb.bytes.readUInt32LE(start);
    this.fb.need(start + 4, length * stride, what);
    return { at: start + 4, length };
  }

  /** The table an offset vector element points at, `at` being the element position. */
  element(at: number, what: string): FbTable {
    this.fb.need(at, 4, what);
    const pos = at + this.fb.bytes.readUInt32LE(at);
    this.fb.need(pos, 4, what);
    return new FbTable(this.fb, pos);
  }
}
