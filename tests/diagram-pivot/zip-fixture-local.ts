// Local file record and data descriptor of one fixture entry.
import { writeU16, writeU32, writeU64 } from "./zip-fixture-binary.js";
import type { RawFixtureEntry } from "./zip-fixture-types.js";

export const SIG_LFH = 0x04034b50;
export const SIG_DATA_DESC = 0x08074b50;
export const FLAG_UTF8 = 0x0800;
export const FLAG_DATA_DESC = 0x0008;

const hasDescriptor = (e: RawFixtureEntry): boolean => e.dataDescriptor !== undefined;
const descriptorIsZip64 = (e: RawFixtureEntry): boolean =>
  e.dataDescriptor === "zip64-signed" || e.dataDescriptor === "zip64-unsigned";

/** The local and central flags agree unless a case asks for a mismatch. */
export function entryFlags(e: RawFixtureEntry): number {
  return e.cdFlags ?? (hasDescriptor(e) ? FLAG_UTF8 | FLAG_DATA_DESC : FLAG_UTF8);
}

export function localFlags(e: RawFixtureEntry): number {
  return e.lfhFlags ?? entryFlags(e);
}

/** The ZIP64 local extra: both 64-bit sizes, present only when the header holds them. */
function zip64LocalExtra(e: RawFixtureEntry): Uint8Array {
  const extra = new Uint8Array(20);
  writeU16(extra, 0, 0x0001);
  writeU16(extra, 2, 16);
  writeU64(extra, 4, e.uncompressedSize);
  writeU64(extra, 12, e.compressed.byteLength);
  return extra;
}

export function buildLocal(e: RawFixtureEntry, offset: number): Uint8Array {
  const name = e.lfhNameBytes ?? e.nameBytes;
  const zip64Sizes = e.zip64Entry === true;
  const withDescriptor = hasDescriptor(e);
  const held = zip64Sizes && !withDescriptor;
  const extra = held ? zip64LocalExtra(e) : new Uint8Array(0);
  const appended = e.appendLocalExtra ?? new Uint8Array(0);
  const extraLen = extra.byteLength + appended.byteLength;
  const lfh = new Uint8Array(30 + name.byteLength + extraLen);
  writeU32(lfh, 0, SIG_LFH);
  writeU16(lfh, 4, zip64Sizes || e.zip64OffsetOnly === true ? 45 : 20);
  writeU16(lfh, 6, localFlags(e));
  writeU16(lfh, 8, e.lfhMethod ?? e.method);
  writeU16(lfh, 10, 0);
  writeU16(lfh, 12, 0x0021);
  const unknown = withDescriptor;
  writeU32(lfh, 14, e.lfhCrc ?? (unknown ? 0 : e.crc32));
  writeU32(lfh, 18, e.lfhCompSize ?? (unknown ? 0 : held ? 0xffffffff : e.compressed.byteLength));
  writeU32(lfh, 22, e.lfhUncompSize ?? (unknown ? 0 : held ? 0xffffffff : e.uncompressedSize));
  writeU16(lfh, 26, name.byteLength);
  writeU16(lfh, 28, extraLen);
  lfh.set(name, 30);
  lfh.set(extra, 30 + name.byteLength);
  lfh.set(appended, 30 + name.byteLength + extra.byteLength);
  return lfh;
}

/** The data descriptor, its width taken from the variant name. */
export function buildDescriptor(e: RawFixtureEntry): Uint8Array | null {
  if (e.dataDescriptor === undefined) return null;
  const sizes64 = descriptorIsZip64(e);
  const signed = e.dataDescriptor === "signed" || e.dataDescriptor === "corrupt" || e.dataDescriptor === "zip64-signed";
  const crc = e.dataDescriptor === "corrupt" ? (e.crc32 ^ 1) >>> 0 : e.crc32;
  if (sizes64) {
    const dd = new Uint8Array(signed ? 24 : 20);
    let at = 0;
    if (signed) {
      writeU32(dd, 0, SIG_DATA_DESC);
      at = 4;
    }
    writeU32(dd, at, crc);
    writeU64(dd, at + 4, e.compressed.byteLength);
    writeU64(dd, at + 12, e.uncompressedSize);
    return dd;
  }
  const dd = new Uint8Array(signed ? 16 : 12);
  let at = 0;
  if (signed) {
    writeU32(dd, 0, SIG_DATA_DESC);
    at = 4;
  }
  writeU32(dd, at, crc);
  writeU32(dd, at + 4, e.compressed.byteLength);
  writeU32(dd, at + 8, e.uncompressedSize);
  return dd;
}
