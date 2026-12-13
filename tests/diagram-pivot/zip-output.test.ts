import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { readZip } from "../../src/diagram-pivot/zip-read.js";
import type { InflateRaw } from "../../src/diagram-pivot/zip-read.js";
import { readZipDirectory } from "../../src/diagram-pivot/zip-directory.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { buildRawZip, deflateEntry, storedEntry, testCrc32 } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function expectRefused(res: unknown, code: string, text?: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  if (text) expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

describe("zip-read: actual output is bounded before the declared size is compared", () => {
  it("refuses an actual ratio one over before reporting a size mismatch", () => {
    const plain = new Uint8Array(4200);
    const compressed = new Uint8Array(deflateRawSync(plain));
    expect(compressed.byteLength).toBe(21);
    const zip = buildRawZip([{ nameBytes: enc("r.bin"), compressed, uncompressedSize: 4200, crc32: testCrc32(plain), method: 8 }]);
    expectRefused(readZip(zip, { inflateRaw: () => new Uint8Array(4201) }), "codec-read-ratio", "archive.ratio");
  });

  it("refuses an actual total one over before reporting a size mismatch", () => {
    const per = READ_BOUNDS.archive.inflatedPerEntryBytes;
    const big = new Uint8Array(per);
    const crc = testCrc32(big);
    const filler = new Uint8Array(Math.ceil(per / READ_BOUNDS.archive.ratio) + 8);
    const solid = Array.from({ length: 8 }, (_, i) => ({
      nameBytes: enc(`p${i}.bin`),
      compressed: filler,
      uncompressedSize: per,
      crc32: crc,
      method: 8,
    }));
    const divergent = {
      nameBytes: enc("last.bin"),
      compressed: new Uint8Array([0]),
      uncompressedSize: 0,
      crc32: testCrc32(new Uint8Array([0x2a])),
      method: 8,
    };
    const port: InflateRaw = (bytes) => (bytes.byteLength === 1 ? new Uint8Array([0x2a]) : big);
    expectRefused(
      readZip(buildRawZip([...solid, divergent]), { inflateRaw: port }),
      "codec-read-too-large",
      "archive.inflatedTotalBytes",
    );
  });

  it("hands the port the stored payload and the declared size as its ceiling", () => {
    const plain = enc("budget ".repeat(8));
    const compressed = new Uint8Array(deflateRawSync(plain));
    const zip = buildRawZip([{ nameBytes: enc("b.xml"), compressed, uncompressedSize: plain.byteLength, crc32: testCrc32(plain), method: 8 }]);
    const seen: { readonly bytes: number; readonly max: number }[] = [];
    const port: InflateRaw = (bytes, maxOutputBytes) => {
      seen.push({ bytes: bytes.byteLength, max: maxOutputBytes });
      return plain;
    };
    expect(readZip(zip, { inflateRaw: port }).status).toBe("ok");
    expect(seen).toEqual([{ bytes: compressed.byteLength, max: plain.byteLength }]);
  });
});

describe("zip-read: every public entry returns a closed result", () => {
  it("refuses invalid inflate-port results instead of forwarding them", () => {
    const plain = enc("port result");
    const zip = buildRawZip([deflateEntry("c.xml", plain)]);
    const portRefused = {
      status: "refused",
      diagnostics: [{ kind: "refused", code: "codec-read-too-large", message: "port ceiling", path: "archive.inflate" }],
    } as const;
    const invalid: unknown[] = [
      null,
      undefined,
      "text",
      7,
      {},
      [],
      { status: "refused" },
      { status: "refused", diagnostics: [] },
      { status: "refused", diagnostics: [{ kind: "blocked", code: "codec-read-malformed", message: "kind and code disagree" }] },
      { status: "refused", diagnostics: new Array(1) },
      { status: "refused", diagnostics: Object.assign(new Array(2), { 0: portRefused.diagnostics[0] }) },
      { status: "refused", diagnostics: [portRefused.diagnostics[0], { kind: "refused", message: "no code" }] },
      { status: "ok" },
    ];
    for (const value of invalid) {
      expectRefused(readZip(zip, { inflateRaw: () => value as never }), "codec-read-malformed", "port");
    }
    expectRefused(readZip(zip, { inflateRaw: () => portRefused }), "codec-read-too-large", "port ceiling");
  });

  it("refuses a detached buffer without throwing", () => {
    const bytes = buildRawZip([storedEntry("d", enc("detach"))]);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const buffer = copy.buffer as ArrayBuffer;
    structuredClone(buffer, { transfer: [buffer] });
    expect(copy.byteLength).toBe(0);
    expectRefused(readZip(copy), "codec-read-malformed");
    expectRefused(readZipDirectory(copy), "codec-read-malformed");
  });
});
