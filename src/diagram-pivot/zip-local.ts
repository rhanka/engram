// Local file header, data descriptor and span-overlap checks (pure, browser-safe).
import { forbiddenRefusal } from "./bounds.js";
import type { Refused } from "./port.js";
import {
  FLAG_DATA_DESC,
  SIG_DATA_DESC,
  SIG_LFH,
  isEncrypted,
  malformed,
  u16,
  u32,
  u64,
} from "./zip-binary.js";

export interface LocalSpanInput {
  readonly localHeaderOffset: number;
  readonly flags: number;
  readonly crc32: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly usedZip64: boolean;
}

export interface LocalSpan {
  readonly dataOffset: number;
  readonly dataEnd: number;
  readonly spanEnd: number;
}

function matchDescriptor(
  view: DataView,
  pos: number,
  cdOffset: number,
  entry: LocalSpanInput,
): number | null {
  const hasSig = pos + 4 <= cdOffset && u32(view, pos) === SIG_DATA_DESC;
  const base = hasSig ? pos + 4 : pos;
  const sizeBytes = entry.usedZip64 ? 16 : 8;
  const totalLen = (hasSig ? 4 : 0) + 4 + sizeBytes;
  if (pos + totalLen > cdOffset) return null;
  const crc = u32(view, base);
  const comp = entry.usedZip64 ? u64(view, base + 4) : u32(view, base + 4);
  const uncomp = entry.usedZip64 ? u64(view, base + 12) : u32(view, base + 8);
  if (crc !== entry.crc32 || comp !== entry.compressedSize || uncomp !== entry.uncompressedSize) {
    return null;
  }
  return totalLen;
}

/** Validates one entry's local file header and optional data descriptor. */
export function readLocalSpan(
  bytes: Uint8Array,
  view: DataView,
  entry: LocalSpanInput,
  cdOffset: number,
): { readonly status: "ok"; readonly span: LocalSpan } | Refused {
  const off = entry.localHeaderOffset;
  if (off < 0 || off + 30 > bytes.byteLength) {
    return malformed("local file header out of bounds", "archive.localHeader");
  }
  if (off >= cdOffset) return forbiddenRefusal("overlapping-entry");
  if (u32(view, off) !== SIG_LFH) {
    return malformed("missing local file header signature", "archive.localHeader");
  }
  const lfhFlags = u16(view, off + 6);
  const lfhMethod = u16(view, off + 8);
  if (isEncrypted(lfhFlags, lfhMethod)) return forbiddenRefusal("encryption");
  const nameLen = u16(view, off + 26);
  const extraLen = u16(view, off + 28);
  const dataOffset = off + 30 + nameLen + extraLen;
  const dataEnd = dataOffset + entry.compressedSize;
  if (dataEnd > bytes.byteLength) return malformed("entry payload out of bounds", "archive.payload");
  if (dataEnd > cdOffset) return forbiddenRefusal("overlapping-entry");

  let spanEnd = dataEnd;
  if (((entry.flags | lfhFlags) & FLAG_DATA_DESC) !== 0) {
    const descLen = matchDescriptor(view, dataEnd, cdOffset, entry);
    if (descLen === null) return malformed("invalid or missing data descriptor", "archive.dataDescriptor");
    spanEnd = dataEnd + descLen;
  }
  return { status: "ok", span: { dataOffset, dataEnd, spanEnd } };
}

/** Refuses any pair of entries whose byte ranges overlap in the archive. */
export function checkOverlappingSpans(
  spans: readonly { readonly start: number; readonly end: number }[],
): { readonly status: "ok" } | Refused {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i]!.start < sorted[i - 1]!.end) return forbiddenRefusal("overlapping-entry");
  }
  return { status: "ok" };
}
