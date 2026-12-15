// RED E3 determinism (r3 guarantee 2): the same request gives byte-identical
// files, state and report, independent of input object key order.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { exportFiles } from "../../src/diagram-pivot/export.js";
import type { ExportDone } from "../../src/diagram-pivot/port-surface.js";
import { importFile } from "../../src/diagram-pivot/import.js";
import { reverseKeys } from "./to-pivot-fixtures.js";
import { request } from "./carrier-json-fixtures.js";

function written(): ExportDone {
  const out = exportFiles(request());
  expect(out.status, JSON.stringify(out)).toBe("ok");
  if (out.status !== "ok") throw new Error("unreachable");
  return out;
}

describe("codec-determinism: carrier-json (E3 RED 2)", () => {
  it("gives byte-identical output on a repeat run", () => {
    const first = written();
    const second = written();
    expect(second.files.map((file) => [file.name, file.mediaType])).toEqual(
      first.files.map((file) => [file.name, file.mediaType]));
    for (const [index, file] of first.files.entries()) {
      expect(second.files[index]!.bytes).toEqual(file.bytes);
    }
    expect(second.state).toEqual(first.state);
    expect(second.report).toEqual(first.report);
  });

  it("is independent of input key order", () => {
    const plain = written();
    const reversedRequest = reverseKeys(request()) as ReturnType<typeof request>;
    const out = exportFiles(reversedRequest);
    expect(out.status, JSON.stringify(out)).toBe("ok");
    if (out.status !== "ok") throw new Error("unreachable");
    expect(out.files[0]!.bytes).toEqual(plain.files[0]!.bytes);
    expect(out.state).toEqual(plain.state);
    expect(out.report).toEqual(plain.report);
  });

  it("leaves its input unchanged", () => {
    const input = request();
    const before = canonicalBytes(input);
    const out = exportFiles(input);
    expect(out.status, JSON.stringify(out)).toBe("ok");
    if (out.status !== "ok") throw new Error("unreachable");
    expect(canonicalBytes(input)).toBe(before);
    const bytes = out.files[0]!.bytes;
    const copy = new Uint8Array(bytes);
    expect(importFile({ codec: "carrier-json", bytes }).status).toBe("clean");
    expect(bytes).toEqual(copy);
  });

  it("gives byte-identical import results on a repeat run", () => {
    const bytes = written().files[0]!.bytes;
    const one = importFile({ codec: "carrier-json", bytes });
    const two = importFile({ codec: "carrier-json", bytes });
    expect(canonicalBytes(one)).toBe(canonicalBytes(two));
  });
});
