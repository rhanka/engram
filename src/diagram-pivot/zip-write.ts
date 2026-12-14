// Deterministic STORED ZIP writer at DOS epoch 1980-01-01 00:00 (pure, browser-safe).
import { checkLimit, createBoundCounter, forbiddenRefusal } from "./bounds.js";
import { crc32 } from "./crc32.js";
import type { Refused } from "./port.js";
import {
  DOS_EPOCH_DATE,
  DOS_EPOCH_TIME,
  FLAG_UTF8,
  METHOD_STORED,
  SIG_CD,
  SIG_EOCD,
  SIG_LFH,
  malformed,
  validateZipEntryName,
  viewOf,
  w16,
  w32,
} from "./zip-binary.js";

export interface ZipWriteEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export type ZipWriteResult = { readonly status: "ok"; readonly bytes: Uint8Array } | Refused;

interface PreparedEntry {
  readonly nameBytes: Uint8Array;
  readonly bytes: Uint8Array;
  readonly crc: number;
  readonly localOffset: number;
}

const UTF8_ENCODER = new TextEncoder();

/** Writes `entries` in caller order using STORED (method 0) and fixed DOS epoch timestamps. */
export function writeZip(entries: readonly ZipWriteEntry[]): ZipWriteResult {
  try {
    return writeArchive(entries);
  } catch {
    return malformed("archive entries are not writable", "archive.entries");
  }
}

function writeArchive(entries: readonly ZipWriteEntry[]): ZipWriteResult {
  if (!Array.isArray(entries)) return malformed("entries must be an array", "archive.entries");
  const countCheck = checkLimit("archive.entries", entries.length);
  if (countCheck.status !== "ok") return countCheck;

  const seen = new Set<string>();
  const totalCounter = createBoundCounter("archive.inflatedTotalBytes");
  const prepared: PreparedEntry[] = [];
  let dataOffset = 0;
  let cdSize = 0;

  for (const entry of entries) {
    if (!entry || typeof entry.name !== "string" || !(entry.bytes instanceof Uint8Array)) {
      return malformed("invalid archive entry input", "archive.entry");
    }
    const nameBytes = UTF8_ENCODER.encode(entry.name);
    const nameCheck = validateZipEntryName(nameBytes);
    if (nameCheck.status !== "ok") return nameCheck;
    if (seen.has(nameCheck.identity)) return forbiddenRefusal("duplicate-entry");
    seen.add(nameCheck.identity);

    const sizeCheck = checkLimit("archive.inflatedPerEntryBytes", entry.bytes.byteLength);
    if (sizeCheck.status !== "ok") return sizeCheck;
    const totalCheck = totalCounter.charge(entry.bytes.byteLength);
    if (totalCheck.status !== "ok") return totalCheck;

    prepared.push({ nameBytes, bytes: entry.bytes, crc: crc32(entry.bytes), localOffset: dataOffset });
    dataOffset += 30 + nameBytes.byteLength + entry.bytes.byteLength;
    cdSize += 46 + nameBytes.byteLength;
  }

  const totalBytes = dataOffset + cdSize + 22;
  const fileCheck = checkLimit("file.bytes", totalBytes);
  if (fileCheck.status !== "ok") return fileCheck;

  const out = new Uint8Array(totalBytes);
  const view = viewOf(out);
  let pos = 0;

  for (const item of prepared) {
    const size = item.bytes.byteLength;
    w32(view, pos, SIG_LFH);
    w16(view, pos + 4, 20);
    w16(view, pos + 6, FLAG_UTF8);
    w16(view, pos + 8, METHOD_STORED);
    w16(view, pos + 10, DOS_EPOCH_TIME);
    w16(view, pos + 12, DOS_EPOCH_DATE);
    w32(view, pos + 14, item.crc);
    w32(view, pos + 18, size);
    w32(view, pos + 22, size);
    w16(view, pos + 26, item.nameBytes.byteLength);
    w16(view, pos + 28, 0);
    out.set(item.nameBytes, pos + 30);
    out.set(item.bytes, pos + 30 + item.nameBytes.byteLength);
    pos += 30 + item.nameBytes.byteLength + size;
  }

  for (const item of prepared) {
    const size = item.bytes.byteLength;
    w32(view, pos, SIG_CD);
    w16(view, pos + 4, 20);
    w16(view, pos + 6, 20);
    w16(view, pos + 8, FLAG_UTF8);
    w16(view, pos + 10, METHOD_STORED);
    w16(view, pos + 12, DOS_EPOCH_TIME);
    w16(view, pos + 14, DOS_EPOCH_DATE);
    w32(view, pos + 16, item.crc);
    w32(view, pos + 20, size);
    w32(view, pos + 24, size);
    w16(view, pos + 28, item.nameBytes.byteLength);
    w16(view, pos + 30, 0);
    w16(view, pos + 32, 0);
    w16(view, pos + 34, 0);
    w16(view, pos + 36, 0);
    w32(view, pos + 38, 0);
    w32(view, pos + 42, item.localOffset);
    out.set(item.nameBytes, pos + 46);
    pos += 46 + item.nameBytes.byteLength;
  }

  w32(view, pos, SIG_EOCD);
  w16(view, pos + 4, 0);
  w16(view, pos + 6, 0);
  w16(view, pos + 8, prepared.length);
  w16(view, pos + 10, prepared.length);
  w32(view, pos + 12, cdSize);
  w32(view, pos + 16, dataOffset);
  w16(view, pos + 20, 0);

  return { status: "ok", bytes: out };
}
