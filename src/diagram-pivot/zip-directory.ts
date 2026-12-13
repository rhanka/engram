// Central directory authoritative parser with ZIP64 & bounds checks (pure, browser-safe).
import { checkArchiveRatio, checkLimit, createBoundCounter, forbiddenRefusal } from "./bounds.js";
import type { Refused } from "./port.js";
import {
  METHOD_DEFLATE,
  METHOD_STORED,
  SIG_CD,
  isEncrypted,
  malformed,
  u16,
  u32,
  validateZipEntryName,
  viewOf,
} from "./zip-binary.js";
import { checkOverlappingSpans, readLocalSpan } from "./zip-local.js";
import { readLocator } from "./zip-eocd-scan.js";
import { resolveZip64Extra } from "./zip-extra.js";

export type ZipMethod = typeof METHOD_STORED | typeof METHOD_DEFLATE;

export interface ZipEntryMeta {
  readonly name: string;
  readonly method: ZipMethod;
  readonly flags: number;
  readonly crc32: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly localHeaderOffset: number;
  readonly dataOffset: number;
  readonly dataEnd: number;
}

export interface ZipDirectory {
  readonly entries: readonly ZipEntryMeta[];
}

export type ZipDirectoryResult = { readonly status: "ok"; readonly directory: ZipDirectory } | Refused;

/** Parses and validates the authoritative Central Directory and entry spans. */
export function readZipDirectory(bytes: Uint8Array): ZipDirectoryResult {
  try {
    return parseDirectory(bytes);
  } catch {
    return malformed("archive input is not readable");
  }
}

function parseDirectory(bytes: Uint8Array): ZipDirectoryResult {
  if (!(bytes instanceof Uint8Array)) return malformed("archive input must be Uint8Array");
  const fileCheck = checkLimit("file.bytes", bytes.byteLength);
  if (fileCheck.status !== "ok") return fileCheck;
  const view = viewOf(bytes);
  const loc = readLocator(bytes, view);
  if ("status" in loc) return loc;
  const countCheck = checkLimit("archive.entries", loc.totalEntries);
  if (countCheck.status !== "ok") return countCheck;
  if (loc.cdOffset < 0 || loc.cdSize < 0 || loc.cdOffset + loc.cdSize > loc.cdLimit) {
    return malformed("central directory out of bounds", "archive.cd");
  }

  const cdEnd = loc.cdOffset + loc.cdSize;
  const seen = new Set<string>();
  const totalCounter = createBoundCounter("archive.inflatedTotalBytes");
  const entries: ZipEntryMeta[] = [];
  const spans: { start: number; end: number }[] = [];
  let cursor = loc.cdOffset;

  for (let i = 0; i < loc.totalEntries; i += 1) {
    if (cursor + 46 > cdEnd || u32(view, cursor) !== SIG_CD) {
      return malformed("invalid central directory record", "archive.cd");
    }
    const flags = u16(view, cursor + 8);
    const method = u16(view, cursor + 10);
    if (isEncrypted(flags, method)) return forbiddenRefusal("encryption");
    if (method !== METHOD_STORED && method !== METHOD_DEFLATE) {
      return malformed(`unsupported compression method: ${method}`, "archive.method");
    }
    const nameLen = u16(view, cursor + 28);
    const extraLen = u16(view, cursor + 30);
    const commentLen = u16(view, cursor + 32);
    if (cursor + 46 + nameLen + extraLen + commentLen > cdEnd) {
      return malformed("truncated central directory entry", "archive.cd");
    }
    const nameRes = validateZipEntryName(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    if (nameRes.status !== "ok") return nameRes;
    if (seen.has(nameRes.identity)) return forbiddenRefusal("duplicate-entry");
    seen.add(nameRes.identity);

    const z64 = resolveZip64Extra(
      view,
      cursor + 46 + nameLen,
      extraLen,
      u32(view, cursor + 24),
      u32(view, cursor + 20),
      u32(view, cursor + 42),
      u16(view, cursor + 34),
    );
    if ("status" in z64) return z64;
    if (z64.diskStart !== 0) return forbiddenRefusal("multi-disk");
    if (method === METHOD_STORED && z64.comp !== z64.uncomp) {
      return malformed("stored entry compressed and uncompressed sizes differ", "archive.size");
    }

    const perEntry = checkLimit("archive.inflatedPerEntryBytes", z64.uncomp);
    if (perEntry.status !== "ok") return perEntry;
    const totalCheck = totalCounter.charge(z64.uncomp);
    if (totalCheck.status !== "ok") return totalCheck;
    const ratioCheck = checkArchiveRatio(z64.comp, z64.uncomp);
    if (ratioCheck.status !== "ok") return ratioCheck;

    const crc = u32(view, cursor + 16);
    const localRes = readLocalSpan(
      bytes,
      view,
      {
        localHeaderOffset: z64.lhOff,
        flags,
        crc32: crc,
        compressedSize: z64.comp,
        uncompressedSize: z64.uncomp,
        zip64Sizes: z64.zip64Sizes,
      },
      loc.cdOffset,
    );
    if (localRes.status !== "ok") return localRes;

    entries.push({
      name: nameRes.name,
      method,
      flags,
      crc32: crc,
      compressedSize: z64.comp,
      uncompressedSize: z64.uncomp,
      localHeaderOffset: z64.lhOff,
      dataOffset: localRes.span.dataOffset,
      dataEnd: localRes.span.dataEnd,
    });
    spans.push({ start: z64.lhOff, end: localRes.span.spanEnd });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  if (cursor !== cdEnd) return malformed("central directory length mismatch", "archive.cd");
  const overlapCheck = checkOverlappingSpans(spans);
  if (overlapCheck.status !== "ok") return overlapCheck;
  return { status: "ok", directory: { entries } };
}
