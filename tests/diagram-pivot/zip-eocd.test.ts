import { describe, expect, it } from "vitest";
import { readZipDirectory } from "../../src/diagram-pivot/zip-directory.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { buildRawZip, concat, storedEntry, writeU16, writeU32 } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function expectRefused(res: unknown, code: string, text?: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  if (text) expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

const payload = enc("disk");
const nameLen = 1;
const cdOffset = 30 + nameLen + payload.byteLength;
const cdSize = 46 + nameLen;

function single(opts: Parameters<typeof buildRawZip>[1]): Uint8Array {
  return buildRawZip([storedEntry("a", payload)], opts);
}

/** Writes an EOCD record at `at`, its comment length running to the end of `zip`. */
function patchEocd(zip: Uint8Array, at: number, total: number, size: number, offset: number): Uint8Array {
  const out = zip.slice();
  writeU32(out, at, 0x06054b50);
  writeU16(out, at + 4, 0);
  writeU16(out, at + 6, 0);
  writeU16(out, at + 8, total);
  writeU16(out, at + 10, total);
  writeU32(out, at + 12, size);
  writeU32(out, at + 16, offset);
  writeU16(out, at + 20, out.byteLength - at - 22);
  return out;
}

/** A second signature-shaped candidate stands between the directory and the EOCD. */
function withFakeEocdRoom(zip: Uint8Array): { readonly bytes: Uint8Array; readonly at: number } {
  const at = zip.byteLength - 22;
  return { bytes: concat([zip.subarray(0, at), new Uint8Array(64), zip.subarray(at)]), at };
}

describe("zip-eocd: every legacy field is validated on its own", () => {
  it("refuses a non-zero disk, a disk mismatch and disagreeing entry counts", () => {
    expectRefused(readZipDirectory(single({ eocdDisk: 3 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ eocdCdDisk: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ eocdDiskEntries: 0 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ eocdDiskEntries: 3, eocdTotalEntries: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ eocdTotalEntries: 7 })), "codec-read-forbidden", "multi-disk");
  });

  it("never lets a sentinel suppress the disk checks", () => {
    const allSentinels = {
      eocdDisk: 1,
      eocdCdDisk: 0xffff,
      eocdDiskEntries: 0xffff,
      eocdTotalEntries: 0xffff,
      eocdCdSize: 0xffffffff,
      eocdCdOffset: 0xffffffff,
      omitLocator: true,
    };
    expectRefused(readZipDirectory(single(allSentinels)), "codec-read-forbidden", "multi-disk");
  });

  it("refuses legacy fields that contradict the zip64 metadata", () => {
    const agreeing = { zip64Archive: true, eocdCdSize: cdSize, eocdCdOffset: cdOffset };
    expect(readZipDirectory(single(agreeing)).status).toBe("ok");
    expectRefused(readZipDirectory(single({ ...agreeing, eocdCdSize: cdSize + 1 })), "codec-read-malformed", "contradict");
    expectRefused(readZipDirectory(single({ ...agreeing, eocdCdOffset: cdOffset + 4 })), "codec-read-malformed", "contradict");
    expectRefused(readZipDirectory(single({ zip64Archive: true, eocdTotalEntries: 2 })), "codec-read-malformed", "contradict");
    expectRefused(readZipDirectory(single({ zip64Archive: true, eocdDiskEntries: 2 })), "codec-read-malformed", "contradict");
  });

  it("refuses every multi-disk zip64 locator and end record field", () => {
    expectRefused(readZipDirectory(single({ zip64Archive: true, zip64LocatorDisk: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ zip64Archive: true, zip64LocatorTotalDisks: 2 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ zip64Archive: true, zip64EocdDisk: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ zip64Archive: true, zip64EocdCdDisk: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ zip64Archive: true, zip64EocdDiskEntries: 3 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZipDirectory(single({ zip64Archive: true, zip64LocatorTotalDisks: 0 })), "codec-read-malformed", "disk count");
  });

  it("refuses an unrepresentable zip64 count before comparing counts", () => {
    const huge = 2n ** 53n;
    const opts = { zip64Archive: true };
    expectRefused(readZipDirectory(single({ ...opts, zip64EocdDiskEntries: huge })), "codec-read-malformed", "count");
    expectRefused(
      readZipDirectory(single({ ...opts, zip64EocdDiskEntries: huge, zip64EocdTotalEntries: 1 })),
      "codec-read-malformed",
      "count",
    );
    expectRefused(readZipDirectory(single({ ...opts, zip64EocdTotalEntries: huge })), "codec-read-malformed", "count");
  });

  it("refuses a zip64 sentinel with no locator behind it", () => {
    expectRefused(readZipDirectory(single({ zip64Archive: true, omitLocator: true })), "codec-read-malformed", "locator");
    expectRefused(readZipDirectory(single({ eocdDisk: 0xffff, omitLocator: true })), "codec-read-malformed", "locator");
  });
});

describe("zip-eocd: candidate selection", () => {
  const plain = new Uint8Array(64);
  const cdOffset64 = 30 + nameLen + plain.byteLength;
  const cdSize64 = 46 + nameLen;

  it("keeps the only structurally consistent candidate", () => {
    const room = withFakeEocdRoom(buildRawZip([storedEntry("a", plain)]));
    expect(readZipDirectory(room.bytes).status).toBe("ok");
    const decoy = patchEocd(room.bytes, room.at, 1, 0xffffffff, 0xffffffff);
    expect(readZipDirectory(decoy).status).toBe("ok");
  });

  it("refuses ambiguous candidates when two are structurally consistent", () => {
    const room = withFakeEocdRoom(buildRawZip([storedEntry("a", plain)]));
    expect(room.at).toBe(cdOffset64 + cdSize64);
    const decoy = patchEocd(room.bytes, room.at, 1, cdSize64, cdOffset64);
    expectRefused(readZipDirectory(decoy), "codec-read-malformed", "ambiguous");
  });
});

describe("zip-eocd: central directory structure", () => {
  it("refuses a directory that overlaps entry data or overruns the archive", () => {
    expectRefused(readZipDirectory(single({ eocdCdOffset: cdOffset - 8 })), "codec-read-malformed", "central directory");
    expectRefused(readZipDirectory(single({ eocdCdSize: cdSize + 40 })), "codec-read-malformed", "central directory");
    expectRefused(readZipDirectory(single({ eocdTotalEntries: 0, eocdDiskEntries: 0 })), "codec-read-malformed", "central directory");
  });
});
