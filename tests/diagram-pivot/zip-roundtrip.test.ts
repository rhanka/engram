import { describe, expect, it } from "vitest";
import { crc32 } from "../../src/diagram-pivot/crc32.js";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import { writeZip } from "../../src/diagram-pivot/zip-write.js";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import type { Refused } from "../../src/diagram-pivot/port.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function expectRefused(res: unknown, code: string, text?: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  if (text) expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

describe("crc32", () => {
  it("computes standard PKZIP IEEE CRC-32 vectors", () => {
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(enc("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array([0, 1, 2, 255]))).toBe(0x3fb23824);
  });
});

describe("zip-write and zip-read round-trip", () => {
  it("round-trips an empty archive", () => {
    const written = writeZip([]);
    expect(written.status).toBe("ok");
    if (written.status !== "ok") return;
    const read = readZip(written.bytes);
    expect(read).toEqual({ status: "ok", entries: [] });
  });

  it("round-trips entries in caller order with byte-equal contents", () => {
    const entries = [
      { name: "z-last.txt", bytes: enc("first in caller order") },
      { name: "diagram/vue-é.xml", bytes: enc("<diagram/>") },
      { name: "empty.bin", bytes: new Uint8Array(0) },
      { name: "bin.dat", bytes: new Uint8Array([0, 1, 127, 128, 255]) },
    ];
    const written1 = writeZip(entries);
    const written2 = writeZip(entries);
    expect(written1.status).toBe("ok");
    expect(written2.status).toBe("ok");
    if (written1.status !== "ok" || written2.status !== "ok") return;
    expect(written1.bytes).toEqual(written2.bytes);

    const read = readZip(written1.bytes);
    expect(read.status).toBe("ok");
    if (read.status !== "ok") return;
    expect(read.entries).toHaveLength(entries.length);
    entries.forEach((entry, i) => {
      expect(read.entries[i]!.name).toBe(entry.name);
      expect(read.entries[i]!.bytes).toEqual(entry.bytes);
    });
  });

  it("writes STORED entries with DOS epoch 1980-01-01 00:00 and no ZIP64", () => {
    const payload = enc("hello");
    const written = writeZip([{ name: "a.txt", bytes: payload }]);
    expect(written.status).toBe("ok");
    if (written.status !== "ok") return;
    const view = new DataView(written.bytes.buffer, written.bytes.byteOffset, written.bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    expect(view.getUint16(10, true)).toBe(0x0000);
    expect(view.getUint16(12, true)).toBe(0x0021);
    expect(view.getUint32(14, true)).toBe(crc32(payload));
    // Central directory starts right after LFH (30 + 5) + payload (5) = 40
    expect(view.getUint32(40, true)).toBe(0x02014b50);
    expect(view.getUint16(40 + 10, true)).toBe(0);
    expect(view.getUint16(40 + 12, true)).toBe(0x0000);
    expect(view.getUint16(40 + 14, true)).toBe(0x0021);
    expect(view.getUint32(40 + 16, true)).toBe(crc32(payload));
    // EOCD starts at 40 + 46 + 5 = 91
    expect(view.getUint32(91, true)).toBe(0x06054b50);
  });

  it("refuses duplicate, unsafe, over-long names and oversized writes", () => {
    expectRefused(
      writeZip([{ name: "a.txt", bytes: enc("1") }, { name: "a.txt", bytes: enc("2") }]),
      "codec-read-forbidden",
      "duplicate-entry",
    );
    expectRefused(writeZip([{ name: "../escape.txt", bytes: enc("x") }]), "codec-read-forbidden", "unsafe-name");
    expectRefused(writeZip([{ name: "a".repeat(READ_BOUNDS.archive.nameBytes + 1), bytes: enc("x") }]), "codec-read-too-large");
    const tooMany = Array.from({ length: READ_BOUNDS.archive.entries + 1 }, (_, i) => ({ name: `f${i}`, bytes: new Uint8Array(0) }));
    expectRefused(writeZip(tooMany), "codec-read-too-many");
    expectRefused(
      writeZip([{ name: "big", bytes: new Uint8Array(READ_BOUNDS.archive.inflatedPerEntryBytes + 1) }]),
      "codec-read-too-large",
    );
  });
});
