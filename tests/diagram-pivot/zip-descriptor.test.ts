import { describe, expect, it } from "vitest";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import { readZipDirectory } from "../../src/diagram-pivot/zip-directory.js";
import { matchDataDescriptor } from "../../src/diagram-pivot/zip-local.js";
import { buildRawZip, deflateEntry, nodeInflateRaw, storedEntry, writeU32 } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const SIG_DATA_DESC = 0x08074b50;

function spanEntry(crc32: number, compressedSize: number, uncompressedSize: number) {
  return { localHeaderOffset: 0, flags: 0x0008, crc32, compressedSize, uncompressedSize, zip64Sizes: false };
}

describe("zip-local: data-descriptor width comes from zip64 SIZE usage", () => {
  it("accepts a 4-byte descriptor on a zip64-offset-only entry", () => {
    const plain = enc("offset-only zip64 ".repeat(4));
    for (const dataDescriptor of ["unsigned", "signed"] as const) {
      const zip = buildRawZip([deflateEntry("off.xml", plain, { zip64OffsetOnly: true, dataDescriptor })]);
      expect(readZip(zip, { inflateRaw: nodeInflateRaw }).status).toBe("ok");
    }
  });

  it("reads 8-byte descriptors when the sizes are the zip64 sentinels", () => {
    const plain = enc("zip64 sizes ".repeat(4));
    for (const dataDescriptor of ["zip64-unsigned", "zip64-signed"] as const) {
      const zip = buildRawZip([deflateEntry("size.xml", plain, { zip64Entry: true, dataDescriptor })]);
      expect(readZip(zip, { inflateRaw: nodeInflateRaw }).status).toBe("ok");
    }
  });

  it("matches an unsigned descriptor whose CRC equals the signature constant", () => {
    const plain = enc("crc equals the descriptor signature");
    const zip = buildRawZip([storedEntry("sig.xml", plain, { crc32: SIG_DATA_DESC, dataDescriptor: "unsigned" })]);
    expect(readZipDirectory(zip).status).toBe("ok");
  });

  it("refuses a descriptor both parses match", () => {
    const buf = new Uint8Array(32);
    for (let i = 0; i < 4; i += 1) writeU32(buf, i * 4, SIG_DATA_DESC);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    expect(matchDataDescriptor(view, 0, 32, spanEntry(SIG_DATA_DESC, SIG_DATA_DESC, SIG_DATA_DESC)))
      .toEqual({ kind: "ambiguous" });
  });

  it("resolves the one parse that matches and refuses the read when neither fits", () => {
    const buf = new Uint8Array(16);
    writeU32(buf, 0, SIG_DATA_DESC);
    writeU32(buf, 4, 5);
    writeU32(buf, 8, 6);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const entry = spanEntry(SIG_DATA_DESC, 5, 6);
    expect(matchDataDescriptor(view, 0, 16, entry)).toEqual({ kind: "matched", length: 12 });
    expect(matchDataDescriptor(view, 0, 8, entry)).toEqual({ kind: "none" });
  });
});
