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
  /** The sizes came from the ZIP64 extra field, so the descriptor holds 64-bit sizes. */
  readonly zip64Sizes: boolean;
}

export interface LocalSpan {
  readonly dataOffset: number;
  readonly dataEnd: number;
  readonly spanEnd: number;
}

export type DescriptorMatch =
  | { readonly kind: "matched"; readonly length: number }
  | { readonly kind: "ambiguous" }
  | { readonly kind: "none" };

const NO_MATCH: DescriptorMatch = { kind: "none" };

function sizesMatch(view: DataView, base: number, entry: LocalSpanInput, sizeBytes: number): boolean {
  const crc = u32(view, base);
  const comp = sizeBytes === 8 ? u64(view, base + 4) : u32(view, base + 4);
  const uncomp = sizeBytes === 8 ? u64(view, base + 12) : u32(view, base + 8);
  return crc === entry.crc32 && comp === entry.compressedSize && uncomp === entry.uncompressedSize;
}

/** Resolves the descriptor: its width follows ZIP64 size usage, and a signature that both
 * parses accept is refused rather than guessed. */
export function matchDataDescriptor(
  view: DataView,
  pos: number,
  cdOffset: number,
  entry: LocalSpanInput,
): DescriptorMatch {
  const sizeBytes = entry.zip64Sizes ? 8 : 4;
  const unsignedLength = 4 + 2 * sizeBytes;
  const signedLength = unsignedLength + 4;
  const matches: number[] = [];
  if (pos + unsignedLength <= cdOffset && sizesMatch(view, pos, entry, sizeBytes)) {
    matches.push(unsignedLength);
  }
  const signed = pos + 4 <= cdOffset
    && u32(view, pos) === SIG_DATA_DESC
    && pos + signedLength <= cdOffset
    && sizesMatch(view, pos + 4, entry, sizeBytes);
  if (signed) matches.push(signedLength);
  if (matches.length === 0) return NO_MATCH;
  if (matches.length > 1) return { kind: "ambiguous" };
  return { kind: "matched", length: matches[0]! };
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
    const match = matchDataDescriptor(view, dataEnd, cdOffset, entry);
    if (match.kind === "ambiguous") return malformed("ambiguous data descriptor", "archive.dataDescriptor");
    if (match.kind === "none") return malformed("invalid or missing data descriptor", "archive.dataDescriptor");
    spanEnd = dataEnd + match.length;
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
