// ZIP64 central-directory extra field, its framing validated end to end (pure, browser-safe).
import type { Refused } from "./port.js";
import { malformed, u16, u32, u64 } from "./zip-binary.js";

export interface Zip64Sizes {
  readonly uncomp: number;
  readonly comp: number;
  readonly lhOff: number;
  readonly diskStart: number;
  /** The sizes came from the field: a data descriptor carries 64-bit sizes. */
  readonly zip64Sizes: boolean;
  /** The offset or the disk came from the field. */
  readonly zip64Offset: boolean;
}

interface ExtraField {
  readonly start: number;
  readonly size: number;
}

type Scan = { readonly status: "ok"; readonly zip64: ExtraField | null } | Refused;

/** Walks the whole extra region: a field that does not close refuses, and tag 0x0001 is unique. */
function scanExtra(view: DataView, extraStart: number, extraLen: number): Scan {
  const end = extraStart + extraLen;
  let zip64: ExtraField | null = null;
  let pos = extraStart;
  while (pos < end) {
    if (pos + 4 > end) return malformed("truncated extra field", "archive.extra");
    const tag = u16(view, pos);
    const size = u16(view, pos + 2);
    if (pos + 4 + size > end) return malformed("truncated extra field", "archive.extra");
    if (tag === 0x0001) {
      if (zip64 !== null) return malformed("duplicate zip64 extra field", "archive.extra");
      zip64 = { start: pos + 4, size };
    }
    pos += 4 + size;
  }
  return { status: "ok", zip64 };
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
  const scan = scanExtra(view, extraStart, extraLen);
  if (scan.status !== "ok") return scan;
  if (!needU && !needC && !needO && !needD) {
    return {
      uncomp: uncomp32,
      comp: comp32,
      lhOff: lhOff32,
      diskStart: diskStart16,
      zip64Sizes: false,
      zip64Offset: false,
    };
  }
  const field = scan.zip64;
  if (field === null) return malformed("missing zip64 extra field", "archive.zip64");
  const end = field.start + field.size;
  let cursor = field.start;
  const take = (width: number): number | null => {
    if (cursor + width > end) return null;
    const value = width === 8 ? u64(view, cursor) : u32(view, cursor);
    cursor += width;
    return value;
  };
  const uncomp = needU ? take(8) : uncomp32;
  const comp = needC ? take(8) : comp32;
  const lhOff = needO ? take(8) : lhOff32;
  const diskStart = needD ? take(4) : diskStart16;
  if (uncomp === null || comp === null || lhOff === null || diskStart === null) {
    return malformed("invalid zip64 extra field", "archive.zip64");
  }
  if (cursor !== end) return malformed("zip64 extra field length does not match its sentinels", "archive.zip64");
  return { uncomp, comp, lhOff, diskStart, zip64Sizes: needU || needC, zip64Offset: needO || needD };
}
