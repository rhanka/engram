import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { InflateRaw } from "../../src/diagram-pivot/zip-read.js";
import type { Refused } from "../../src/diagram-pivot/port.js";

export interface RawFixtureEntry {
  readonly nameBytes: Uint8Array;
  readonly compressed: Uint8Array;
  readonly uncompressedSize: number;
  readonly crc32: number;
  readonly method: number;
  readonly cdFlags?: number;
  readonly lfhFlags?: number;
  readonly lfhMethod?: number;
  readonly lfhCrc?: number;
  readonly lfhCompSize?: number;
  readonly lfhUncompSize?: number;
  readonly lfhNameBytes?: Uint8Array;
  readonly diskStart?: number;
  readonly zip64Entry?: boolean;
  readonly dataDescriptor?: "signed" | "unsigned" | "zip64-signed" | "zip64-unsigned" | "corrupt";
  readonly overrideLocalOffset?: number;
}

export interface RawZipOptions {
  readonly prefixJunk?: Uint8Array;
  readonly eocdDisk?: number;
  readonly eocdCdDisk?: number;
  readonly eocdDiskEntries?: number;
  readonly eocdTotalEntries?: number;
  readonly zip64Archive?: boolean;
  readonly zip64LocatorDisk?: number;
  readonly zip64LocatorTotalDisks?: number;
  readonly zip64EocdDisk?: number;
  readonly zip64EocdCdDisk?: number;
  readonly zip64EocdDiskEntries?: number;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let b = 0; b < 8; b += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function testCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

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

function writeU16(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
}

function writeU32(buf: Uint8Array, off: number, val: number): void {
  const v = val >>> 0;
  buf[off] = v & 0xff;
  buf[off + 1] = (v >>> 8) & 0xff;
  buf[off + 2] = (v >>> 16) & 0xff;
  buf[off + 3] = (v >>> 24) & 0xff;
}

function writeU64(buf: Uint8Array, off: number, val: number): void {
  new DataView(buf.buffer, buf.byteOffset, buf.byteLength).setBigUint64(off, BigInt(val), true);
}

export function buildRawZip(entries: readonly RawFixtureEntry[], opts: RawZipOptions = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  if (opts.prefixJunk) {
    chunks.push(opts.prefixJunk);
    offset += opts.prefixJunk.byteLength;
  }
  const localOffsets: number[] = [];
  for (const e of entries) {
    const lfhName = e.lfhNameBytes ?? e.nameBytes;
    const lfh = new Uint8Array(30 + lfhName.byteLength);
    writeU32(lfh, 0, 0x04034b50);
    writeU16(lfh, 4, e.zip64Entry ? 45 : 20);
    writeU16(lfh, 6, e.lfhFlags ?? e.cdFlags ?? 0x0800);
    writeU16(lfh, 8, e.lfhMethod ?? e.method);
    writeU16(lfh, 10, 0);
    writeU16(lfh, 12, 0x0021);
    const hasDd = e.dataDescriptor !== undefined;
    writeU32(lfh, 14, e.lfhCrc ?? (hasDd ? 0 : e.crc32));
    writeU32(lfh, 18, e.lfhCompSize ?? (hasDd ? 0 : (e.zip64Entry ? 0xffffffff : e.compressed.byteLength)));
    writeU32(lfh, 22, e.lfhUncompSize ?? (hasDd ? 0 : (e.zip64Entry ? 0xffffffff : e.uncompressedSize)));
    writeU16(lfh, 26, lfhName.byteLength);
    writeU16(lfh, 28, 0);
    lfh.set(lfhName, 30);

    localOffsets.push(e.overrideLocalOffset ?? offset);
    chunks.push(lfh, e.compressed);
    offset += lfh.byteLength + e.compressed.byteLength;

    if (e.dataDescriptor) {
      let dd: Uint8Array;
      if (e.dataDescriptor === "signed" || e.dataDescriptor === "corrupt") {
        dd = new Uint8Array(16);
        writeU32(dd, 0, 0x08074b50);
        writeU32(dd, 4, e.dataDescriptor === "corrupt" ? (e.crc32 ^ 1) >>> 0 : e.crc32);
        writeU32(dd, 8, e.compressed.byteLength);
        writeU32(dd, 12, e.uncompressedSize);
      } else if (e.dataDescriptor === "unsigned") {
        dd = new Uint8Array(12);
        writeU32(dd, 0, e.crc32);
        writeU32(dd, 4, e.compressed.byteLength);
        writeU32(dd, 8, e.uncompressedSize);
      } else if (e.dataDescriptor === "zip64-signed") {
        dd = new Uint8Array(24);
        writeU32(dd, 0, 0x08074b50);
        writeU32(dd, 4, e.crc32);
        writeU64(dd, 8, e.compressed.byteLength);
        writeU64(dd, 16, e.uncompressedSize);
      } else {
        dd = new Uint8Array(20);
        writeU32(dd, 0, e.crc32);
        writeU64(dd, 4, e.compressed.byteLength);
        writeU64(dd, 12, e.uncompressedSize);
      }
      chunks.push(dd);
      offset += dd.byteLength;
    }
  }

  const cdOffset = offset;
  let cdSize = 0;
  entries.forEach((e, idx) => {
    const localOff = localOffsets[idx]!;
    let extra = new Uint8Array(0);
    if (e.zip64Entry) {
      const hasDisk = (e.diskStart ?? 0) >= 0xffff;
      extra = new Uint8Array(4 + 24 + (hasDisk ? 4 : 0));
      writeU16(extra, 0, 0x0001);
      writeU16(extra, 2, 24 + (hasDisk ? 4 : 0));
      writeU64(extra, 4, e.uncompressedSize);
      writeU64(extra, 12, e.compressed.byteLength);
      writeU64(extra, 20, localOff);
      if (hasDisk) writeU32(extra, 28, e.diskStart!);
    }
    const cd = new Uint8Array(46 + e.nameBytes.byteLength + extra.byteLength);
    writeU32(cd, 0, 0x02014b50);
    writeU16(cd, 4, e.zip64Entry ? 45 : 20);
    writeU16(cd, 6, e.zip64Entry ? 45 : 20);
    writeU16(cd, 8, e.cdFlags ?? (e.dataDescriptor ? 0x0808 : 0x0800));
    writeU16(cd, 10, e.method);
    writeU16(cd, 12, 0);
    writeU16(cd, 14, 0x0021);
    writeU32(cd, 16, e.crc32);
    writeU32(cd, 20, e.zip64Entry ? 0xffffffff : e.compressed.byteLength);
    writeU32(cd, 24, e.zip64Entry ? 0xffffffff : e.uncompressedSize);
    writeU16(cd, 28, e.nameBytes.byteLength);
    writeU16(cd, 30, extra.byteLength);
    writeU16(cd, 32, 0);
    writeU16(cd, 34, e.diskStart !== undefined && e.diskStart >= 0xffff ? 0xffff : (e.diskStart ?? 0));
    writeU16(cd, 36, 0);
    writeU32(cd, 38, 0);
    writeU32(cd, 42, e.zip64Entry ? 0xffffffff : localOff);
    cd.set(e.nameBytes, 46);
    cd.set(extra, 46 + e.nameBytes.byteLength);
    chunks.push(cd);
    cdSize += cd.byteLength;
    offset += cd.byteLength;
  });

  if (opts.zip64Archive) {
    const z64Offset = offset;
    const z64 = new Uint8Array(56);
    writeU32(z64, 0, 0x06064b50);
    writeU64(z64, 4, 44);
    writeU16(z64, 12, 45);
    writeU16(z64, 14, 45);
    writeU32(z64, 16, opts.zip64EocdDisk ?? 0);
    writeU32(z64, 20, opts.zip64EocdCdDisk ?? 0);
    writeU64(z64, 24, opts.zip64EocdDiskEntries ?? entries.length);
    writeU64(z64, 32, entries.length);
    writeU64(z64, 40, cdSize);
    writeU64(z64, 48, cdOffset);
    chunks.push(z64);
    offset += z64.byteLength;

    const loc = new Uint8Array(20);
    writeU32(loc, 0, 0x07064b50);
    writeU32(loc, 4, opts.zip64LocatorDisk ?? 0);
    writeU64(loc, 8, z64Offset);
    writeU32(loc, 16, opts.zip64LocatorTotalDisks ?? 1);
    chunks.push(loc);
    offset += loc.byteLength;
  }

  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 4, opts.eocdDisk ?? 0);
  writeU16(eocd, 6, opts.eocdCdDisk ?? 0);
  writeU16(eocd, 8, opts.eocdDiskEntries ?? (opts.zip64Archive ? 0xffff : entries.length));
  writeU16(eocd, 10, opts.eocdTotalEntries ?? (opts.zip64Archive ? 0xffff : entries.length));
  writeU32(eocd, 12, opts.zip64Archive ? 0xffffffff : cdSize);
  writeU32(eocd, 16, opts.zip64Archive ? 0xffffffff : cdOffset);
  writeU16(eocd, 20, 0);
  chunks.push(eocd);

  const out = new Uint8Array(offset + 22);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}
