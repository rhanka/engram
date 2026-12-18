import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createFileImporter, exportFiles, importFile, type ImportResult } from "../../src/diagram-pivot/codecs.js";
import * as json from "./diff-fixtures.js";
import { repack } from "./pptx-gate-edits.js";
import { archiveOf, baselines, diagrams, exportDeck, plan } from "./pptx-gate-fixtures.js";
import { style } from "./pptx-node-fixture.js";
import { buildRawZip, deflateEntry, nodeInflateRaw } from "./zip-fixture.js";

const { files, state } = exportDeck(plan, diagrams, style, false);
const bytes = files[0]!.bytes;
const codec = "pptx";
const clean = {
  status: "clean", diagnostics: [],
  changeList: { format: "engram.diagram-change-list/0.2.0", codec, baselines, changes: [] },
};
function failure(result: ImportResult, code: string, path: string, status = "refused") {
  expect(result).toStrictEqual({
    status, changeList: null, diagnostics: [{ kind: status, code, path, message: expect.any(String) }],
  });
}

it("imports stored decks with or without state and checks the actual prior", () => {
  expect(importFile({ codec, bytes })).toStrictEqual(clean);
  expect(importFile({ codec, bytes, state })).toStrictEqual(clean);
  const other = exportDeck(plan.slice(0, 1), new Map([["B", diagrams.get("B")!]]), style, false);
  failure(importFile({ codec, bytes, state: other.state }), "codec-carrier-mismatch", "state.payload.baselines", "unverified");
  failure(importFile({ codec, bytes, state: { ...state, digest: "0".repeat(64) } }), "codec-state-invalid", "state.digest");
  failure(importFile({ codec, bytes: repack(bytes, () => {}, "carrier-stripped") }), "codec-carrier-missing", "customXml", "unverified");
});

it("reads all host fields once inside the guard, including state", () => {
  const reads = [0, 0, 0];
  const input = {
    get codec() { reads[0]!++; return codec; },
    get bytes() { reads[1]!++; return bytes; },
    get state() { reads[2]!++; return state; },
  };
  expect(importFile(input)).toStrictEqual(clean);
  expect(reads).toEqual([1, 1, 1]);
  for (const field of ["codec", "bytes", "state"]) {
    const hostile = Object.defineProperty({ codec, bytes }, field, { get() { throw Error("unreadable"); } });
    failure(importFile(hostile), "codec-read-malformed", "file");
  }
});

it("refuses unknown IDs, malformed ZIPs and disguised byte inputs", () => {
  failure(importFile({ codec: "PPTX", bytes }), "codec-unknown", "codec");
  failure(importFile({ codec, bytes: Uint8Array.of(80, 75) }), "codec-read-malformed", "archive.eocd");
  const fake = new Uint16Array(bytes);
  Object.defineProperty(fake, Symbol.toStringTag, { value: "Uint8Array" });
  for (const wrong of [fake, [...bytes], new Proxy(bytes, {}), null]) {
    failure(importFile({ codec, bytes: wrong as never }), "codec-read-malformed", "file");
  }
});

it("bounds real byte length before copying", () => {
  const huge = new Uint8Array(128 * 1024 * 1024 + 1);
  Object.defineProperty(huge, "byteLength", { value: 1 });
  let copies = 0;
  vi.stubGlobal("Uint8Array", new Proxy(Uint8Array, {
    construct() { copies++; throw Error("copy attempted before size check"); },
  }));
  try {
    failure(importFile({ codec, bytes: huge }), "codec-read-too-large", "file.bytes");
    expect(copies).toBe(0);
  } finally { vi.unstubAllGlobals(); }
});

it("binds the inflater once, detaches only the byte window and forwards every declared cap", () => {
  const parts = [...archiveOf(bytes).parts.values()];
  const zip = buildRawZip(parts.map(p => deflateEntry(p.name, p.bytes)));
  const padded = Buffer.alloc(zip.length + 10, 255);
  padded.set(zip, 5);
  const input = { codec, bytes: padded.subarray(5, -5), state, inflateRaw: nodeInflateRaw };
  failure(importFile(input), "codec-read-malformed", "archive.inflate");
  const caps: number[] = [];
  const inflateRaw = vi.fn((part: Uint8Array, cap: number) => {
    padded.fill(0);
    caps.push(cap);
    return nodeInflateRaw(part, cap);
  });
  const options = { inflateRaw };
  const read = createFileImporter(options);
  options.inflateRaw = vi.fn(() => { throw Error("late read"); });
  expect(read(input)).toStrictEqual(clean);
  expect(caps).toEqual(parts.map(p => p.bytes.length));
  failure(importFile({ codec, bytes: zip }), "codec-read-malformed", "archive.inflate");
  failure(read({ codec, bytes: zip, state: { ...state, digest: "0".repeat(64) } }), "codec-state-invalid", "state.digest");
});

it("stops DEFLATE during inflation when actual output exceeds the declaration", () => {
  const read = createFileImporter({ inflateRaw: nodeInflateRaw });
  const zip = buildRawZip([deflateEntry("x.xml", new TextEncoder().encode("<root/>"), { uncompressedSize: 6 })]);
  failure(read({ codec, bytes: zip }), "codec-read-too-large", "archive.inflate");
});

it("preserves the carrier-json file and state bytes and reads its original baseline", () => {
  const envelope = {
    semanticSubgraph: json.semanticSubgraph(), viewDocument: json.viewDocument(),
    documentDigest: "1".repeat(64), projectionDigest: "2".repeat(64),
    tuples: json.tuples(), ledger: json.ledger(), placements: json.placements(),
    objects: [json.alpha(), json.beta(), json.link({ text: "links" })],
  };
  const result = exportFiles({ codec: "carrier-json", diagrams: { [json.SECTION]: { envelope, ranks: [], frame: json.FRAME } } });
  if (result.status !== "ok") throw Error(JSON.stringify(result));
  expect(result.files).toStrictEqual([{ name: "section-1.json", mediaType: "application/json", bytes: expect.any(Uint8Array) }]);
  const bytes = result.files[0]!.bytes;
  expect(createHash("sha256").update(bytes).digest("hex")).toBe("19e8b240c71c83c94f8766338ac03cd6800f603b67b5d87972aab931c1ed9281");
  expect(result.state.digest).toBe("e13ded4dd4d1858798fd6e594b0f3247e225bd6e155d623bab5b47de5faa6267");
  expect(importFile({ codec: "carrier-json", bytes, state: result.state })).toMatchObject({
    status: "clean", diagnostics: [], changeList: { codec: "carrier-json", changes: [],
      baselines: [{ sectionId: "section-1", viewId: "view-neutral", documentDigest: "1".repeat(64) }] },
  });
  failure(importFile({ codec: "carrier-json", bytes, state }), "codec-state-invalid", "state.codec");
  const stripped = new TextEncoder().encode('{"format":"engram.carrier-json/0.1.0","sectionId":"x"}');
  failure(importFile({ codec: "carrier-json", bytes: stripped }), "codec-carrier-missing", "carrier", "unverified");
});
