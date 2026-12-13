// EOCD, ZIP64 locator and ZIP64 extra-field parsing (pure, browser-safe).
import { forbiddenRefusal } from "./bounds.js";
import type { Refused } from "./port.js";
import {
  SIG_EOCD,
  SIG_ZIP64_EOCD,
  SIG_ZIP64_LOCATOR,
  malformed,
  u16,
  u32,
  u64,
} from "./zip-binary.js";

export interface LocatorInfo {
  readonly totalEntries: number;
  readonly cdSize: number;
  readonly cdOffset: number;
  readonly cdLimit: number;
}

export interface Zip64Sizes {
  readonly uncomp: number;
  readonly comp: number;
  readonly lhOff: number;
  readonly diskStart: number;
  readonly usedZip64: boolean;
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.byteLength - 22 - 0xffff);
  for (let off = bytes.byteLength - 22; off >= minOffset; off -= 1) {
    if (u32(view, off) === SIG_EOCD && off + 22 + u16(view, off + 20) === bytes.byteLength) return off;
  }
  return -1;
}

/** Reads EOCD and optional ZIP64 EOCD/locator, refusing multi-disk archives. */
export function readLocator(bytes: Uint8Array, view: DataView): LocatorInfo | Refused {
  const eocdOff = findEocd(bytes, view);
  if (eocdOff < 0) return malformed("missing end of central directory", "archive.eocd");
  const disk = u16(view, eocdOff + 4);
  const cdDisk = u16(view, eocdOff + 6);
  const diskEntries = u16(view, eocdOff + 8);
  const total16 = u16(view, eocdOff + 10);
  const cdSize32 = u32(view, eocdOff + 12);
  const cdOff32 = u32(view, eocdOff + 16);
  const hasSentinel = disk === 0xffff || cdDisk === 0xffff || diskEntries === 0xffff
    || total16 === 0xffff || cdSize32 === 0xffffffff || cdOff32 === 0xffffffff;
  if (!hasSentinel && (disk !== 0 || cdDisk !== 0 || diskEntries !== total16)) {
    return forbiddenRefusal("multi-disk");
  }
  const hasLoc = eocdOff >= 20 && u32(view, eocdOff - 20) === SIG_ZIP64_LOCATOR;
  if (hasSentinel && !hasLoc) return malformed("zip64 locator missing", "archive.zip64");
  if (!hasLoc) return { totalEntries: total16, cdSize: cdSize32, cdOffset: cdOff32, cdLimit: eocdOff };

  const locOff = eocdOff - 20;
  const totalDisks = u32(view, locOff + 16);
  if (u32(view, locOff + 4) !== 0 || totalDisks > 1) return forbiddenRefusal("multi-disk");
  if (totalDisks === 0) return malformed("invalid zip64 disk count", "archive.zip64");
  const z64Off = u64(view, locOff + 8);
  if (z64Off === null || z64Off + 56 > locOff || u32(view, z64Off) !== SIG_ZIP64_EOCD) {
    return malformed("invalid zip64 end of central directory", "archive.zip64");
  }
  const recSize = u64(view, z64Off + 4);
  if (recSize === null || recSize < 44 || z64Off + 12 + recSize > locOff) {
    return malformed("truncated zip64 end of central directory", "archive.zip64");
  }
  const zDiskEntries = u64(view, z64Off + 24);
  const totalEntries = u64(view, z64Off + 32);
  const cdSize = u64(view, z64Off + 40);
  const cdOffset = u64(view, z64Off + 48);
  if (u32(view, z64Off + 16) !== 0 || u32(view, z64Off + 20) !== 0 || zDiskEntries !== totalEntries) {
    return forbiddenRefusal("multi-disk");
  }
  if (totalEntries === null || cdSize === null || cdOffset === null) {
    return malformed("zip64 archive size exceeds safe integer range", "archive.zip64");
  }
  return { totalEntries, cdSize, cdOffset, cdLimit: z64Off };
}

/** Resolves 64-bit central directory fields from the `0x0001` extra field. */
export function resolveZip64Extra(
  view: DataView,
  extraStart: number,
  extraLen: number,
  uncomp32: number,
  comp32: number,
  lhOff32: number,
  diskStart16: number,
): Zip64Sizes | Refused {
  const needU = uncomp32 === 0xffffffff;
  const needC = comp32 === 0xffffffff;
  const needO = lhOff32 === 0xffffffff;
  const needD = diskStart16 === 0xffff;
  if (!needU && !needC && !needO && !needD) {
    return { uncomp: uncomp32, comp: comp32, lhOff: lhOff32, diskStart: diskStart16, usedZip64: false };
  }
  const extraEnd = extraStart + extraLen;
  let pos = extraStart;
  while (pos + 4 <= extraEnd) {
    const tag = u16(view, pos);
    const size = u16(view, pos + 2);
    if (pos + 4 + size > extraEnd) return malformed("truncated extra field", "archive.extra");
    if (tag === 0x0001) {
      let cur = pos + 4;
      const end = cur + size;
      const uncomp = needU ? (cur + 8 <= end ? u64(view, cur) : null) : uncomp32;
      if (needU) cur += 8;
      const comp = needC ? (cur + 8 <= end ? u64(view, cur) : null) : comp32;
      if (needC) cur += 8;
      const lhOff = needO ? (cur + 8 <= end ? u64(view, cur) : null) : lhOff32;
      if (needO) cur += 8;
      const diskStart = needD ? (cur + 4 <= end ? u32(view, cur) : -1) : diskStart16;
      if (uncomp === null || comp === null || lhOff === null || diskStart < 0) {
        return malformed("invalid zip64 extra field", "archive.zip64");
      }
      return { uncomp, comp, lhOff, diskStart, usedZip64: true };
    }
    pos += 4 + size;
  }
  return malformed("missing zip64 extra field", "archive.zip64");
}
