// RED E3 tamper (r3 guarantee 3 and the gate's G3 class): a tampered carrier
// is refused closed on import, with no partial result.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { exportFiles } from "../../src/diagram-pivot/export.js";
import { importFile } from "../../src/diagram-pivot/import.js";
import type { ImportResult } from "../../src/diagram-pivot/port-change.js";
import { decodeBody, encodeBody, request } from "./carrier-json-fixtures.js";

function writtenBytes(): Uint8Array {
  const out = exportFiles(request());
  expect(out.status, JSON.stringify(out)).toBe("ok");
  if (out.status !== "ok") throw new Error("unreachable");
  return out.files[0]!.bytes;
}

function refusedClosed(result: ImportResult): void {
  expect(result.status === "clean" || result.status === "changed").toBe(false);
  expect(result.changeList).toBeNull();
  expect(result.diagnostics.length).toBeGreaterThan(0);
}

describe("carrier-json import: tamper (E3 RED 4)", () => {
  it("refuses a one-byte tamper closed, with no partial result", () => {
    const bytes = new Uint8Array(writtenBytes());
    const text = new TextDecoder().decode(bytes);
    const at = text.indexOf("Alpha");
    expect(at).toBeGreaterThan(0);
    bytes[at] = "B".charCodeAt(0);
    refusedClosed(importFile({ codec: "carrier-json", bytes }));
  });

  it("refuses a dropped object in the carrier closed", () => {
    const body = decodeBody(writtenBytes());
    const semantic = JSON.parse(body.carrier.semantic as string) as {
      entities: { id: string }[]; relations: unknown[];
    };
    semantic.entities = semantic.entities.filter((entity) => entity.id !== "entity:beta");
    body.carrier.semantic = canonicalBytes(semantic);
    refusedClosed(importFile({ codec: "carrier-json", bytes: encodeBody(body) }));
  });

  it("refuses a stripped carrier and a removed binding closed", () => {
    const stripped = decodeBody(writtenBytes());
    delete stripped.carrier;
    refusedClosed(importFile({ codec: "carrier-json", bytes: encodeBody(stripped) }));
    const unbound = decodeBody(writtenBytes());
    delete unbound.carrier.ledger;
    refusedClosed(importFile({ codec: "carrier-json", bytes: encodeBody(unbound) }));
    const altered = decodeBody(writtenBytes());
    altered.carrier.carrierDigest = "f".repeat(64);
    refusedClosed(importFile({ codec: "carrier-json", bytes: encodeBody(altered) }));
  });

  it("refuses duplicate JSON members", () => {
    const text = new TextDecoder().decode(writtenBytes());
    const marker = '"format":"engram.carrier-json/0.1.0"';
    const dup = text.replace(marker, `${marker},${marker}`);
    expect(dup).not.toBe(text);
    refusedClosed(importFile({ codec: "carrier-json", bytes: new TextEncoder().encode(dup) }));
  });

  it("refuses non-JSON and non-object bytes closed", () => {
    refusedClosed(importFile({ codec: "carrier-json", bytes: new TextEncoder().encode("not json") }));
    refusedClosed(importFile({ codec: "carrier-json", bytes: new TextEncoder().encode("[]") }));
    refusedClosed(importFile({ codec: "carrier-json", bytes: new Uint8Array([0xff, 0xfe, 0x00]) }));
  });
});

// R27 is exact bytes. The bytes a host hands over are copied inside the guarded
// boundary and decoded with `ignoreBOM: true`, `fatal: true`: the decoder must
// neither strip a mark the file contains nor normalize what it cannot hold.
describe("carrier-json import: hostile bytes (E3 r3 family)", () => {
  it("r3_bom refuses a BOM-prefixed file closed", () => {
    const bytes = writtenBytes();
    const prefixed = new Uint8Array(bytes.length + 3);
    prefixed.set([0xef, 0xbb, 0xbf], 0);
    prefixed.set(bytes, 3);
    // The default UTF-8 decoder strips the mark, so the canonical comparison
    // passes over a file whose bytes are not the canonical bytes.
    refusedClosed(importFile({ codec: "carrier-json", bytes: prefixed }));
    expect(importFile({ codec: "carrier-json", bytes }).status).toBe("clean");
  });

  it("r3_buffer_copy refuses hostile buffers closed and never retains a shared one", () => {
    const valid = writtenBytes();
    const detached = new Uint8Array(valid);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    expect(detached.length).toBe(0);
    refusedClosed(importFile({ codec: "carrier-json", bytes: detached }));
    const shared = new Uint8Array(new SharedArrayBuffer(valid.length));
    shared.set(valid);
    const before = new Uint8Array(shared);
    expect(importFile({ codec: "carrier-json", bytes: shared }).status).toBe("clean");
    expect(shared, "the codec wrote through the host's buffer").toEqual(before);
    // A view is read as the view alone, never as the buffer behind it.
    const padded = new Uint8Array(valid.length + 8);
    padded.set(valid, 4);
    expect(importFile({ codec: "carrier-json", bytes: padded.subarray(4, 4 + valid.length) }).status).toBe("clean");
    refusedClosed(importFile({ codec: "carrier-json", bytes: { length: 3 } as unknown as Uint8Array }));
  });
});
