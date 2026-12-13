import { describe, expect, it } from "vitest";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { buildRawZip, deflateEntry, nodeInflateRaw, storedEntry, testCrc32 } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function expectRefused(res: unknown, code: string, text?: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  if (text) expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

describe("zip-read: deflate, ZIP64, data descriptors and CD authority", () => {
  it("reads a hand-built deflate entry", () => {
    const plain = enc("diagram payload ".repeat(20));
    const zip = buildRawZip([deflateEntry("part.xml", plain)]);
    const res = readZip(zip, { inflateRaw: nodeInflateRaw });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.entries).toEqual([{ name: "part.xml", bytes: plain }]);
  });

  it("reads a hand-built ZIP64 entry and archive", () => {
    const plain = enc("zip64 content");
    const zip = buildRawZip([storedEntry("z64.xml", plain, { zip64Entry: true })], { zip64Archive: true });
    const res = readZip(zip, { inflateRaw: nodeInflateRaw });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.entries).toEqual([{ name: "z64.xml", bytes: plain }]);
  });

  it("reads signed, unsigned and ZIP64 data-descriptor entries", () => {
    const a = enc("signed descriptor ".repeat(5));
    const b = enc("unsigned descriptor ".repeat(5));
    const c = enc("zip64 descriptor ".repeat(5));
    const d = enc("zip64 unsigned ".repeat(5));
    const zip = buildRawZip([
      deflateEntry("a.xml", a, { dataDescriptor: "signed" }),
      deflateEntry("b.xml", b, { dataDescriptor: "unsigned" }),
      deflateEntry("c.xml", c, { dataDescriptor: "zip64-signed", zip64Entry: true }),
      deflateEntry("d.xml", d, { dataDescriptor: "zip64-unsigned", zip64Entry: true }),
    ]);
    const res = readZip(zip, { inflateRaw: nodeInflateRaw });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.entries.map((e) => e.name)).toEqual(["a.xml", "b.xml", "c.xml", "d.xml"]);
    expect(res.entries[0]!.bytes).toEqual(a);
    expect(res.entries[1]!.bytes).toEqual(b);
    expect(res.entries[2]!.bytes).toEqual(c);
    expect(res.entries[3]!.bytes).toEqual(d);
  });

  it("treats the central directory as authoritative over local header decoys", () => {
    const plain = enc("authoritative");
    const zip = buildRawZip(
      [
        storedEntry("real.xml", plain, {
          lfhNameBytes: enc("decoy.xml"),
          lfhCrc: 0xdeadbeef,
          lfhCompSize: 999,
          lfhUncompSize: 999,
        }),
      ],
      { prefixJunk: enc("unreferenced prefix bytes") },
    );
    const res = readZip(zip);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.entries).toEqual([{ name: "real.xml", bytes: plain }]);
  });
});

describe("zip-read: integrity, port output and forbidden construct refusals", () => {
  it("refuses CRC-32 mismatch and inflated size mismatch", () => {
    const plain = enc("check integrity");
    const badCrc = buildRawZip([storedEntry("a.txt", plain, { crc32: (testCrc32(plain) ^ 1) >>> 0 })]);
    expectRefused(readZip(badCrc), "codec-read-malformed");

    const shorter = buildRawZip([deflateEntry("b.txt", plain, { uncompressedSize: plain.byteLength + 1 })]);
    expectRefused(readZip(shorter, { inflateRaw: nodeInflateRaw }), "codec-read-malformed");

    const longer = buildRawZip([deflateEntry("c.txt", plain, { uncompressedSize: plain.byteLength - 1 })]);
    expectRefused(readZip(longer, { inflateRaw: nodeInflateRaw }), "codec-read-too-large");

    const valid = buildRawZip([deflateEntry("d.txt", plain)]);
    expectRefused(
      readZip(valid, { inflateRaw: () => new Uint8Array(plain.byteLength + 1) }),
      "codec-read-malformed",
    );
    expectRefused(
      readZip(valid, { inflateRaw: () => new Uint8Array(READ_BOUNDS.archive.inflatedPerEntryBytes + 1) }),
      "codec-read-too-large",
    );
    expectRefused(readZip(valid), "codec-read-malformed");
  });

  it("refuses encryption flags and AES method 99", () => {
    const plain = enc("secret");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain, { cdFlags: 0x0801 })])), "codec-read-forbidden", "encryption");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain, { cdFlags: 0x0840 })])), "codec-read-forbidden", "encryption");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain, { method: 99 })])), "codec-read-forbidden", "encryption");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain, { lfhFlags: 0x0001 })])), "codec-read-forbidden", "encryption");
  });

  it("refuses multi-disk archives", () => {
    const plain = enc("disk");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain)], { eocdDisk: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain)], { eocdCdDisk: 1 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain)], { eocdDiskEntries: 0 })), "codec-read-forbidden", "multi-disk");
    expectRefused(readZip(buildRawZip([storedEntry("a", plain, { diskStart: 1 })])), "codec-read-forbidden", "multi-disk");
    expectRefused(
      readZip(buildRawZip([storedEntry("a", plain)], { zip64Archive: true, zip64LocatorTotalDisks: 2 })),
      "codec-read-forbidden",
      "multi-disk",
    );
  });

  it("refuses duplicate and overlapping entries", () => {
    const plain = enc("dup");
    expectRefused(
      readZip(buildRawZip([storedEntry("same.xml", plain), storedEntry("same.xml", plain)])),
      "codec-read-forbidden",
      "duplicate-entry",
    );
    expectRefused(
      readZip(buildRawZip([storedEntry("a.xml", plain), storedEntry("b.xml", plain, { overrideLocalOffset: 0 })])),
      "codec-read-forbidden",
      "overlapping-entry",
    );
    const innerZip = buildRawZip([storedEntry("b.xml", plain)]);
    const nestedOffset = 30 + enc("a.xml").byteLength; // start of a.xml payload = start of b.xml LFH
    expectRefused(
      readZip(buildRawZip([storedEntry("a.xml", innerZip), storedEntry("b.xml", plain, { overrideLocalOffset: nestedOffset })])),
      "codec-read-forbidden",
      "overlapping-entry",
    );
  });

  it("refuses all unsafe entry name forms", () => {
    const plain = enc("unsafe");
    for (const bad of ["/abs.xml", "../up.xml", "a/../b.xml", "a\\b.xml", "nul\0name.xml", "C:drive.xml", "D:/drive.xml", ""]) {
      expectRefused(readZip(buildRawZip([storedEntry(bad, plain)])), "codec-read-forbidden", "unsafe-name");
    }
  });

  it("returns closed Refused on corrupt inputs without throwing", () => {
    for (const bad of [new Uint8Array(0), enc("not a zip"), new Uint8Array(100)]) {
      expectRefused(readZip(bad), "codec-read-malformed");
    }
    const badDd = buildRawZip([deflateEntry("dd.xml", enc("data"), { dataDescriptor: "corrupt" })]);
    expectRefused(readZip(badDd, { inflateRaw: nodeInflateRaw }), "codec-read-malformed");
  });
});
