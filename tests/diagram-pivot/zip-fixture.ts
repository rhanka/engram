// Hand-built ZIP archives: builders, ports and byte helpers shared by the zip tests.
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { InflateRaw } from "../../src/diagram-pivot/zip-read.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { concat, testCrc32 } from "./zip-fixture-binary.js";
import { buildCentralRecord, buildEocd, buildLocator, buildZip64Eocd } from "./zip-fixture-directory.js";
import { buildDescriptor, buildLocal } from "./zip-fixture-local.js";
import type { RawFixtureEntry, RawZipOptions } from "./zip-fixture-types.js";

export type { RawFixtureEntry, RawZipOptions } from "./zip-fixture-types.js";
export { buildLocator, buildZip64Eocd } from "./zip-fixture-directory.js";
export { concat, testCrc32, writeU16, writeU32, writeU64 } from "./zip-fixture-binary.js";

export const nodeInflateRaw: InflateRaw = (bytes, maxOutputBytes): Uint8Array | Refused => {
  try {
    const out = inflateRawSync(bytes, { maxOutputLength: Math.max(1, maxOutputBytes) });
    if (out.byteLength > maxOutputBytes) {
      return {
        status: "refused",
        diagnostics: [{ kind: "refused", code: "codec-read-too-large", message: "output exceeds maxOutputBytes", path: "archive.inflatedPerEntryBytes" }],
      };
    }
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch (err) {
    const code = (err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "codec-read-too-large" : "codec-read-malformed";
    return {
      status: "refused",
      diagnostics: [{ kind: "refused", code, message: "deflate inflate failed", path: "archive.inflate" }],
    };
  }
};

export function deflateEntry(name: string, plain: Uint8Array, extra?: Partial<RawFixtureEntry>): RawFixtureEntry {
  const compressed = new Uint8Array(deflateRawSync(plain));
  return {
    nameBytes: new TextEncoder().encode(name),
    compressed,
    uncompressedSize: plain.byteLength,
    crc32: testCrc32(plain),
    method: 8,
    ...extra,
  };
}

export function storedEntry(name: string, plain: Uint8Array, extra?: Partial<RawFixtureEntry>): RawFixtureEntry {
  return {
    nameBytes: new TextEncoder().encode(name),
    compressed: plain,
    uncompressedSize: plain.byteLength,
    crc32: testCrc32(plain),
    method: 0,
    ...extra,
  };
}

/** Builds one archive: local records, central directory, ZIP64 records, EOCD. */
export function buildRawZip(entries: readonly RawFixtureEntry[], opts: RawZipOptions = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  if (opts.prefixJunk) {
    chunks.push(opts.prefixJunk);
    offset += opts.prefixJunk.byteLength;
  }
  const localOffsets: number[] = [];
  for (const e of entries) {
    const record = buildLocal(e, offset);
    const descriptor = buildDescriptor(e);
    localOffsets.push(e.overrideLocalOffset ?? offset);
    chunks.push(record, e.compressed);
    offset += record.byteLength + e.compressed.byteLength;
    if (descriptor) {
      chunks.push(descriptor);
      offset += descriptor.byteLength;
    }
  }

  const cdOffset = offset;
  entries.forEach((e, idx) => {
    const record = buildCentralRecord(e, localOffsets[idx]!);
    chunks.push(record);
    offset += record.byteLength;
  });
  const cdSize = offset - cdOffset;

  if (opts.zip64Archive === true) {
    const z64 = buildZip64Eocd(entries.length, cdSize, cdOffset, opts);
    chunks.push(z64, ...(opts.omitLocator === true ? [] : [buildLocator(offset, opts)]));
    offset += z64.byteLength + (opts.omitLocator === true ? 0 : 20);
  }

  chunks.push(buildEocd(entries.length, cdSize, cdOffset, opts));
  return concat(chunks);
}
