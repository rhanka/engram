import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { readZipDirectory } from "../../src/diagram-pivot/zip-directory.js";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { buildRawZip, nodeInflateRaw, storedEntry, testCrc32 } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function expectBoundRefused(res: unknown, code: string, path: string): void {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  expect(ref.diagnostics[0]!.path).toBe(path);
}

describe("codec-bounds on hand-built ZIP archives", () => {
  it("archive.entries passes at 4096 and refuses at 4097", () => {
    const empty = new Uint8Array(0);
    const atLimit = Array.from({ length: READ_BOUNDS.archive.entries }, (_, i) => storedEntry(`e${i}`, empty));
    expect(readZip(buildRawZip(atLimit)).status).toBe("ok");

    const oneOver = [...atLimit, storedEntry("extra", empty)];
    expectBoundRefused(readZip(buildRawZip(oneOver)), "codec-read-too-many", "archive.entries");
  });

  it("archive.nameBytes passes at 255 and refuses at 256", () => {
    const okName = "a".repeat(READ_BOUNDS.archive.nameBytes);
    const overName = "a".repeat(READ_BOUNDS.archive.nameBytes + 1);
    expect(readZip(buildRawZip([storedEntry(okName, enc("ok"))])).status).toBe("ok");
    expectBoundRefused(
      readZip(buildRawZip([storedEntry(overName, enc("over"))])),
      "codec-read-too-large",
      "archive.nameBytes",
    );
  });

  it("archive.ratio passes at 200 and refuses one over", () => {
    // deflateRawSync(4200 zero bytes) is 21 bytes (ratio = 200); 4201 zero bytes is 21 bytes (ratio > 200)
    const atLimit = new Uint8Array(4200);
    const overLimit = new Uint8Array(4201);
    const compAt = new Uint8Array(deflateRawSync(atLimit));
    const compOver = new Uint8Array(deflateRawSync(overLimit));
    expect(compAt.byteLength).toBe(21);
    expect(compOver.byteLength).toBe(21);

    const zipAt = buildRawZip([{ nameBytes: enc("r200"), compressed: compAt, uncompressedSize: 4200, crc32: testCrc32(atLimit), method: 8 }]);
    const zipOver = buildRawZip([{ nameBytes: enc("r201"), compressed: compOver, uncompressedSize: 4201, crc32: testCrc32(overLimit), method: 8 }]);
    expect(readZip(zipAt, { inflateRaw: nodeInflateRaw }).status).toBe("ok");
    expectBoundRefused(readZip(zipOver, { inflateRaw: nodeInflateRaw }), "codec-read-ratio", "archive.ratio");
  });

  it("archive.inflatedPerEntryBytes passes at 64 MiB and refuses one over", () => {
    const limit = READ_BOUNDS.archive.inflatedPerEntryBytes;
    const atPlain = new Uint8Array(limit);
    const atZip = buildRawZip([storedEntry("big.bin", atPlain)]);
    expect(readZip(atZip).status).toBe("ok");

    const overBuf = new Uint8Array(limit + 1);
    let seed = 0x12345678;
    for (let i = 0; i < 400 * 1024; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      overBuf[i] = (seed >>> 24) & 0xff;
    }
    const overZip = buildRawZip([{
      nameBytes: enc("big.bin"),
      compressed: new Uint8Array(deflateRawSync(overBuf)),
      uncompressedSize: limit + 1,
      crc32: testCrc32(overBuf),
      method: 8,
    }]);
    expectBoundRefused(readZip(overZip, { inflateRaw: nodeInflateRaw }), "codec-read-too-large", "archive.inflatedPerEntryBytes");
  });

  it("archive.inflatedTotalBytes passes at 512 MiB and refuses one over", () => {
    const perEntry = READ_BOUNDS.archive.inflatedPerEntryBytes; // 64 MiB; 8 * 64 MiB = 512 MiB
    // Build a 64 MiB buffer with 400 KiB high-byte LCG prefix so deflate ratio stays <= 200
    const buf = new Uint8Array(perEntry);
    let seed = 0x12345678;
    for (let i = 0; i < 400 * 1024; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      buf[i] = (seed >>> 24) & 0xff;
    }
    const comp = new Uint8Array(deflateRawSync(buf));
    expect(comp.byteLength * READ_BOUNDS.archive.ratio).toBeGreaterThanOrEqual(perEntry);
    const crc = testCrc32(buf);
    const eight = Array.from({ length: 8 }, (_, i) => ({
      nameBytes: enc(`p${i}.bin`),
      compressed: comp,
      uncompressedSize: perEntry,
      crc32: crc,
      method: 8,
    }));
    expect(readZipDirectory(buildRawZip(eight)).status).toBe("ok");

    const nine = [...eight, storedEntry("plus1.bin", new Uint8Array([1]))];
    expectBoundRefused(readZipDirectory(buildRawZip(nine)), "codec-read-too-large", "archive.inflatedTotalBytes");
  });

  it("file.bytes passes at 128 MiB and refuses one over", () => {
    const limit = READ_BOUNDS.file.bytes; // 128 MiB
    const part = READ_BOUNDS.archive.inflatedPerEntryBytes; // 64 MiB
    // Construct a valid 2-entry STORED ZIP whose exact total byte length equals 128 MiB
    const name1 = enc("a");
    const name2 = enc("b");
    const overhead = (30 + 1) * 2 + (46 + 1) * 2 + 22; // 178 bytes
    const secondLen = limit - part - overhead;
    const atZip = buildRawZip([
      storedEntry("a", new Uint8Array(part)),
      storedEntry("b", new Uint8Array(secondLen)),
    ]);
    expect(atZip.byteLength).toBe(limit);
    expect(readZipDirectory(atZip).status).toBe("ok");

    const overZip = new Uint8Array(limit + 1);
    expectBoundRefused(readZip(overZip), "codec-read-too-large", "file.bytes");
  });
});
