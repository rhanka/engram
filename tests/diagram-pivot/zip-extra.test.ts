import { describe, expect, it } from "vitest";
import { readZipDirectory } from "../../src/diagram-pivot/zip-directory.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import { buildRawZip, storedEntry, writeU16 } from "./zip-fixture.js";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const plain = enc("extra");

function expectRefused(res: unknown, code: string, text?: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  if (text) expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

function zip64Field(tag: number, size: number, payloadBytes = size): Uint8Array {
  const field = new Uint8Array(4 + payloadBytes);
  writeU16(field, 0, tag);
  writeU16(field, 2, size);
  return field;
}

describe("zip-extra: complete extra-field framing", () => {
  it("refuses trailing bytes that no field header covers, even without sentinels", () => {
    const zip = buildRawZip([storedEntry("a", plain, { appendCdExtra: new Uint8Array([0x01, 0x00, 0x02]) })]);
    expectRefused(readZipDirectory(zip), "codec-read-malformed", "truncated extra field");
  });

  it("refuses a duplicate zip64 field", () => {
    const zip = buildRawZip([storedEntry("z", plain, { zip64Entry: true, appendCdExtra: zip64Field(0x0001, 8) })]);
    expectRefused(readZipDirectory(zip), "codec-read-malformed", "duplicate");
  });

  it("refuses a zip64 field shorter than its sentinels, and refuses it when absent", () => {
    const short = buildRawZip([storedEntry("z", plain, { zip64Entry: true, cdExtra: zip64Field(0x0001, 8) })]);
    expectRefused(readZipDirectory(short), "codec-read-malformed", "zip64");
    const absent = buildRawZip([storedEntry("z", plain, { zip64Entry: true, cdExtra: zip64Field(0x0002, 8) })]);
    expectRefused(readZipDirectory(absent), "codec-read-malformed", "zip64");
  });

  it("walks past unknown fields that frame correctly", () => {
    const zip = buildRawZip([storedEntry("a", plain, { appendCdExtra: zip64Field(0x5455, 5) })]);
    expect(readZipDirectory(zip).status).toBe("ok");
  });
});

describe("zip-extra: zip64 integers stay inside the safe range", () => {
  it("refuses a value past 2^53 - 1 as a closed malformed refusal", () => {
    const over = buildRawZip([storedEntry("a", plain)], { zip64Archive: true, zip64EocdCdOffset: 2 ** 53 });
    expectRefused(readZipDirectory(over), "codec-read-malformed", "safe integer");
    const hugeSize = buildRawZip([storedEntry("a", plain)], { zip64Archive: true, zip64EocdCdSize: 2 ** 60 });
    expectRefused(readZipDirectory(hugeSize), "codec-read-malformed", "safe integer");
  });

  it("refuses a safe but out-of-bounds value instead of truncating it to 32 bits", () => {
    const wide = buildRawZip([storedEntry("a", plain)], { zip64Archive: true, zip64EocdCdSize: 2 ** 32 + 1 });
    expectRefused(readZipDirectory(wide), "codec-read-malformed", "central directory");
    const atLimit = buildRawZip([storedEntry("a", plain)], { zip64Archive: true, zip64EocdCdSize: Number.MAX_SAFE_INTEGER });
    expectRefused(readZipDirectory(atLimit), "codec-read-malformed", "central directory");
  });
});
