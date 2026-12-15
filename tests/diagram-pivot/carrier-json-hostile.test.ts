// RED E3 hostile input (r3 family): the envelope and the request are host
// input. An own field no table names can hide behind a symbol key or a
// non-enumerable descriptor; a field can be an accessor whose second read
// differs from its first; a child can be shared with the caller. The writer
// reads its input once, refuses anything that is not a plain JSON value, and
// never throws — and what it returns is a copy, never a view of the host's.
import { describe, expect, it } from "vitest";
import { encodeCarrierJson } from "../../src/diagram-pivot/carrier-json/codec.js";
import { exportFiles } from "../../src/diagram-pivot/export.js";
import type { CodecRequest } from "../../src/diagram-pivot/port.js";
import { envelope, FRAME, request, SECTION } from "./carrier-json-fixtures.js";
import { placements } from "./diff-fixtures.js";

function rawEnvelope(value: unknown): CodecRequest {
  return request({ diagrams: { [SECTION]: { envelope: value, ranks: [], frame: FRAME } } });
}

function diagram(value: unknown) {
  return { envelope: value, ranks: [], frame: FRAME };
}

/** The same envelope, plus an own field no field table names. */
function ownField(base: Record<string, unknown>, key: string | symbol, enumerable: boolean): Record<string, unknown> {
  const value = { ...base };
  Object.defineProperty(value, key, { value: "hidden", enumerable, configurable: true, writable: true });
  return value;
}

/** The same envelope, with `key` served by an accessor instead of a field. */
function accessor(base: Record<string, unknown>, key: string, read: () => unknown): Record<string, unknown> {
  const value = { ...base };
  Object.defineProperty(value, key, { get: read, enumerable: true, configurable: true });
  return value;
}

describe("carrier-json: hostile inputs (E3 r3 family)", () => {
  it("r3_hidden_field refuses a non-enumerable own field no table names", () => {
    const hidden = ownField(envelope(), "secret", false);
    expect(exportFiles(rawEnvelope(hidden)).status).toBe("refused");
  });

  it("r3_symbol_field refuses a symbol-keyed own field", () => {
    expect(exportFiles(rawEnvelope(ownField(envelope(), Symbol("secret"), true))).status).toBe("refused");
    const nested = envelope();
    const observed = nested.objects as Record<string, unknown>[];
    observed[0] = ownField(observed[0]!, Symbol("secret"), true);
    expect(exportFiles(rawEnvelope(nested)).status).toBe("refused");
  });

  it("r3_accessor_read reads an accessor envelope at most once and never throws", () => {
    let entered = 0;
    const throwing = accessor(envelope(), "viewDocument", () => {
      entered += 1;
      throw new Error("an accessor is not a JSON property");
    });
    // The encoder is a port entry point of its own: it refuses, never throws.
    const outcome = (() => {
      try { return encodeCarrierJson(SECTION, diagram(throwing)); } catch { return "threw" as const; }
    })();
    expect(outcome, "encodeCarrierJson threw on a hostile envelope").not.toBe("threw");
    expect(() => exportFiles(rawEnvelope(throwing))).not.toThrow();
    expect(exportFiles(rawEnvelope(throwing)).status).toBe("refused");
    expect(entered, "an accessor was entered").toBe(0);
    const base = envelope();
    const validTuples = base.tuples;
    let reads = 0;
    const counted = accessor(base, "tuples", () => { reads += 1; return validTuples; });
    expect(exportFiles(rawEnvelope(counted)).status).toBe("refused");
    expect(reads, "an accessor field was read more than once").toBeLessThanOrEqual(1);
  });

  it("r3_proto_key refuses an own __proto__ field instead of adopting it", () => {
    // The envelope carries no placements: an own __proto__ tries to serve the
    // field from the prototype a copy would install if it assigned the key.
    const poisoned = envelope();
    delete poisoned.placements;
    Object.defineProperty(poisoned, "__proto__", {
      value: { placements: placements() }, enumerable: true, configurable: true, writable: true,
    });
    expect(encodeCarrierJson(SECTION, diagram(poisoned)).status, "an own __proto__ field was adopted").toBe("refused");
  });

  it("r3_request_symbol refuses a request whose own field is a symbol", () => {
    const hostile = ownField(request() as unknown as Record<string, unknown>, Symbol("secret"), true);
    expect(exportFiles(hostile as unknown as CodecRequest).status).toBe("refused");
  });
});

// A codec returns state, never a view of the host's input: what export hands
// back must describe the bytes it wrote even after the caller edits its own
// envelope, so the returned objects are detached copies.
describe("carrier-json: returned state (E3 r3 family)", () => {
  it("r3_state_copies returns objects detached from the caller's envelope", () => {
    const source = request().diagrams[SECTION]!;
    const first = encodeCarrierJson(SECTION, source);
    const second = encodeCarrierJson(SECTION, source);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") throw new Error("unreachable");
    expect(first.objects[0]).not.toBe(second.objects[0]);
    expect(first.objects[0]!.placement).not.toBe(second.objects[0]!.placement);
    const caller = source.envelope as { objects: { placement?: { box: number[] } }[] };
    caller.objects[0]!.placement!.box[0] = 4321;
    expect(first.objects[0]!.placement, "the result aliases the caller's envelope").toEqual({ box: [10, 20, 100, 40] });
    const written = JSON.parse(new TextDecoder().decode(first.bytes)) as { objects: readonly unknown[] };
    expect(first.objects, "the returned objects disagree with the bytes").toEqual(written.objects);
  });
});
