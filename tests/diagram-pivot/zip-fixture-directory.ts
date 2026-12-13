// Central directory record, ZIP64 end records and the end-of-central-directory record.
import { writeU16, writeU32, writeU64 } from "./zip-fixture-binary.js";
import { entryFlags } from "./zip-fixture-local.js";
import type { RawFixtureEntry, RawZipOptions } from "./zip-fixture-types.js";

export const SIG_CD = 0x02014b50;
export const SIG_EOCD = 0x06054b50;
export const SIG_ZIP64_EOCD = 0x06064b50;
export const SIG_ZIP64_LOCATOR = 0x07064b50;

function zip64CentralExtra(e: RawFixtureEntry, localOffset: number): Uint8Array {
  const withSizes = e.zip64Entry === true;
  const withDisk = (e.diskStart ?? 0) >= 0xffff;
  const size = (withSizes ? 16 : 0) + (withSizes || e.zip64OffsetOnly === true ? 8 : 0) + (withDisk ? 4 : 0);
  const extra = new Uint8Array(4 + size);
  writeU16(extra, 0, 0x0001);
  writeU16(extra, 2, size);
  let at = 4;
  if (withSizes) {
    writeU64(extra, at, e.uncompressedSize);
    writeU64(extra, at + 8, e.compressed.byteLength);
    at += 16;
  }
  if (withSizes || e.zip64OffsetOnly === true) {
    writeU64(extra, at, localOffset);
    at += 8;
  }
  if (withDisk) writeU32(extra, at, e.diskStart!);
  return extra;
}

export function buildCentralRecord(e: RawFixtureEntry, localOffset: number): Uint8Array {
  const generated = e.zip64Entry === true || e.zip64OffsetOnly === true ? zip64CentralExtra(e, localOffset) : new Uint8Array(0);
  const base = e.cdExtra ?? generated;
  const appended = e.appendCdExtra ?? new Uint8Array(0);
  const extra = new Uint8Array(base.byteLength + appended.byteLength);
  extra.set(base, 0);
  extra.set(appended, base.byteLength);
  const withSizes = e.zip64Entry === true;
  const withOffset = withSizes || e.zip64OffsetOnly === true;
  const cd = new Uint8Array(46 + e.nameBytes.byteLength + extra.byteLength);
  writeU32(cd, 0, SIG_CD);
  writeU16(cd, 4, withSizes || withOffset ? 45 : 20);
  writeU16(cd, 6, withSizes || withOffset ? 45 : 20);
  writeU16(cd, 8, entryFlags(e));
  writeU16(cd, 10, e.method);
  writeU16(cd, 12, 0);
  writeU16(cd, 14, 0x0021);
  writeU32(cd, 16, e.crc32);
  writeU32(cd, 20, withSizes ? 0xffffffff : e.compressed.byteLength);
  writeU32(cd, 24, withSizes ? 0xffffffff : e.uncompressedSize);
  writeU16(cd, 28, e.nameBytes.byteLength);
  writeU16(cd, 30, extra.byteLength);
  writeU16(cd, 32, 0);
  const diskStart = e.diskStart ?? 0;
  writeU16(cd, 34, diskStart >= 0xffff ? 0xffff : diskStart);
  writeU16(cd, 36, 0);
  writeU32(cd, 38, 0);
  writeU32(cd, 42, withOffset ? 0xffffffff : localOffset);
  cd.set(e.nameBytes, 46);
  cd.set(extra, 46 + e.nameBytes.byteLength);
  return cd;
}

export function buildZip64Eocd(count: number, cdSize: number, cdOffset: number, opts: RawZipOptions): Uint8Array {
  const z64 = new Uint8Array(56);
  writeU32(z64, 0, SIG_ZIP64_EOCD);
  writeU64(z64, 4, opts.zip64EocdRecSize ?? 44);
  writeU16(z64, 12, 45);
  writeU16(z64, 14, 45);
  writeU32(z64, 16, opts.zip64EocdDisk ?? 0);
  writeU32(z64, 20, opts.zip64EocdCdDisk ?? 0);
  writeU64(z64, 24, opts.zip64EocdDiskEntries ?? count);
  writeU64(z64, 32, opts.zip64EocdTotalEntries ?? count);
  writeU64(z64, 40, opts.zip64EocdCdSize ?? cdSize);
  writeU64(z64, 48, opts.zip64EocdCdOffset ?? cdOffset);
  return z64;
}

export function buildLocator(z64Offset: number, opts: RawZipOptions): Uint8Array {
  const loc = new Uint8Array(20);
  writeU32(loc, 0, SIG_ZIP64_LOCATOR);
  writeU32(loc, 4, opts.zip64LocatorDisk ?? 0);
  writeU64(loc, 8, z64Offset);
  writeU32(loc, 16, opts.zip64LocatorTotalDisks ?? 1);
  return loc;
}

export function buildEocd(count: number, cdSize: number, cdOffset: number, opts: RawZipOptions): Uint8Array {
  const zip64 = opts.zip64Archive === true;
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, SIG_EOCD);
  writeU16(eocd, 4, opts.eocdDisk ?? 0);
  writeU16(eocd, 6, opts.eocdCdDisk ?? 0);
  writeU16(eocd, 8, opts.eocdDiskEntries ?? (zip64 ? 0xffff : count));
  writeU16(eocd, 10, opts.eocdTotalEntries ?? (zip64 ? 0xffff : count));
  writeU32(eocd, 12, opts.eocdCdSize ?? (zip64 ? 0xffffffff : cdSize));
  writeU32(eocd, 16, opts.eocdCdOffset ?? (zip64 ? 0xffffffff : cdOffset));
  writeU16(eocd, 20, 0);
  return eocd;
}
