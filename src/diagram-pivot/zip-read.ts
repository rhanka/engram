// Bounded ZIP reader with injected inflate port (pure, browser-safe).
import { checkArchiveRatio, checkLimit, createBoundCounter } from "./bounds.js";
import { crc32 } from "./crc32.js";
import type { Refused } from "./port.js";
import { METHOD_STORED, malformed } from "./zip-binary.js";
import { isRefused } from "./zip-closed.js";
import { readZipDirectory } from "./zip-directory.js";

export type InflateRaw = (bytes: Uint8Array, maxOutputBytes: number) => Uint8Array | Refused;

export interface ZipReadOptions {
  readonly inflateRaw?: InflateRaw;
}

export interface ZipReadEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export type ZipReadResult = { readonly status: "ok"; readonly entries: readonly ZipReadEntry[] } | Refused;

function inflatePayload(
  payload: Uint8Array,
  declaredSize: number,
  inflateRaw: InflateRaw | undefined,
): Uint8Array | Refused {
  if (!inflateRaw) return malformed("deflate entry requires an inflateRaw port", "archive.inflate");
  let out: unknown;
  try {
    out = inflateRaw(payload, declaredSize);
  } catch {
    return malformed("deflate decompression failed", "archive.inflate");
  }
  if (out instanceof Uint8Array) {
    const boundCheck = checkLimit("archive.inflatedPerEntryBytes", out.byteLength);
    return boundCheck.status !== "ok" ? boundCheck : out;
  }
  if (isRefused(out)) return out;
  return malformed("the inflateRaw port returned an invalid result", "archive.inflate");
}

/** Reads and verifies all entries from `bytes` under `READ_BOUNDS`. */
export function readZip(bytes: Uint8Array, options?: ZipReadOptions): ZipReadResult {
  try {
    return readArchive(bytes, options);
  } catch {
    return malformed("archive input is not readable", "archive");
  }
}

function readArchive(bytes: Uint8Array, options?: ZipReadOptions): ZipReadResult {
  const dirRes = readZipDirectory(bytes);
  if (dirRes.status !== "ok") return dirRes;

  const totalCounter = createBoundCounter("archive.inflatedTotalBytes");
  const entries: ZipReadEntry[] = [];

  for (const meta of dirRes.directory.entries) {
    let plain: Uint8Array;
    if (meta.method === METHOD_STORED) {
      plain = bytes.slice(meta.dataOffset, meta.dataEnd);
    } else {
      const inflated = inflatePayload(
        bytes.subarray(meta.dataOffset, meta.dataEnd),
        meta.uncompressedSize,
        options?.inflateRaw,
      );
      if (!(inflated instanceof Uint8Array)) return inflated;
      plain = inflated;
    }

    // The named bounds come first: a nonconforming output is refused by the bound it breaks,
    // never by the size it was declared with.
    const totalCheck = totalCounter.charge(plain.byteLength);
    if (totalCheck.status !== "ok") return totalCheck;
    const ratioCheck = checkArchiveRatio(meta.compressedSize, plain.byteLength);
    if (ratioCheck.status !== "ok") return ratioCheck;
    if (plain.byteLength !== meta.uncompressedSize) {
      return malformed(`inflated size mismatch for ${meta.name}`, "archive.size");
    }
    if (crc32(plain) !== meta.crc32) {
      return malformed(`crc32 mismatch for ${meta.name}`, "archive.crc32");
    }
    entries.push({ name: meta.name, bytes: plain });
  }

  return { status: "ok", entries };
}
