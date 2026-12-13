import { describe, expect, it } from "vitest";
import { readZipDirectory } from "../../src/diagram-pivot/zip-directory.js";
import type { Refused } from "../../src/diagram-pivot/port.js";
import {
  buildLocator,
  buildRawZip,
  buildZip64Eocd,
  concat,
  storedEntry,
  writeU16,
  writeU32,
} from "./zip-fixture.js";

function expectRefused(res: unknown, code: string, text: string): Refused {
  expect(res).toMatchObject({ status: "refused" });
  const ref = res as Refused;
  expect(ref.diagnostics[0]!.code).toBe(code);
  expect(ref.diagnostics[0]!.message).toContain(text);
  return ref;
}

const SIG_EOCD = 0x06054b50;
const SENTINEL16 = 0xffff;
const SENTINEL32 = 0xffffffff;
const payload = new Uint8Array(64);
const cdOffset = 30 + 1 + payload.byteLength;
const cdSize = 46 + 1;
const ROOM = 200;
const DECOY_OFFSET = 140;

/** A room behind the real EOCD, and the offset where a decoy EOCD can stand. */
function withRoom(zip: Uint8Array): { readonly bytes: Uint8Array; readonly at: number } {
  const base = zip.byteLength - 22;
  return { bytes: concat([zip.subarray(0, base), new Uint8Array(ROOM), zip.subarray(base)]), at: base + DECOY_OFFSET };
}

/** An EOCD-shaped decoy at `at`, its comment length running to the end of the archive. */
function decoyEocd(zip: Uint8Array, at: number, total: number, size: number, offset: number): Uint8Array {
  const out = zip.slice();
  writeU32(out, at, SIG_EOCD);
  writeU16(out, at + 4, 0);
  writeU16(out, at + 6, 0);
  writeU16(out, at + 8, total);
  writeU16(out, at + 10, total);
  writeU32(out, at + 12, size);
  writeU32(out, at + 16, offset);
  writeU16(out, at + 20, out.byteLength - at - 22);
  return out;
}

/** A decoy EOCD with a ZIP64 record 76 bytes behind it and the locator linking both. */
function withZip64Pair(bytes: Uint8Array, at: number, entries: number, size: number, offset: number): Uint8Array {
  const out = decoyEocd(bytes, at, SENTINEL16, SENTINEL32, SENTINEL32);
  out.set(buildZip64Eocd(entries, size, offset, {}), at - 76);
  out.set(buildLocator(at - 76, {}), at - 20);
  return out;
}

const real = (): Uint8Array => buildRawZip([storedEntry("a", payload)]);

describe("zip-eocd: a signature is not a candidate", () => {
  it("ignores a legacy decoy whose claim does not land on a directory header", () => {
    const room = withRoom(real());
    expect(readZipDirectory(room.bytes).status).toBe("ok");
    expect(readZipDirectory(decoyEocd(room.bytes, room.at, 1, 4, 0)).status).toBe("ok");
  });

  it("ignores a decoy whose zip64 locator points at no record", () => {
    const room = withRoom(real());
    const decoy = decoyEocd(room.bytes, room.at, SENTINEL16, SENTINEL32, SENTINEL32);
    decoy.set(buildLocator(room.at + 40, {}), room.at - 20);
    expect(readZipDirectory(decoy).status).toBe("ok");
  });

  it("ignores a decoy whose zip64 record claims a directory that is not there", () => {
    const room = withRoom(real());
    expect(readZipDirectory(withZip64Pair(room.bytes, room.at, 1, 4, 0)).status).toBe("ok");
  });

  it("ignores a decoy whose claim cannot hold one directory header", () => {
    const room = withRoom(real());
    expect(readZipDirectory(decoyEocd(room.bytes, room.at, 1, 3, cdOffset)).status).toBe("ok");
  });

  it("still refuses two structurally valid candidates", () => {
    const room = withRoom(real());
    const decoy = withZip64Pair(room.bytes, room.at, 1, cdSize, cdOffset);
    expectRefused(readZipDirectory(decoy), "codec-read-malformed", "ambiguous");
  });
});
