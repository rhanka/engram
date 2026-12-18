import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as port from "@sentropic/engram/codecs";

const entry = new URL("./node_modules/@sentropic/engram/dist/codecs.js", import.meta.url);
assert.equal(import.meta.resolve("@sentropic/engram/codecs"), entry.href);
assert.equal(process.permission.has("fs.read", process.argv[2] + "/node_modules"), false);
assert.equal(process.permission.has("fs.read", fileURLToPath(entry)), true);
assert.deepEqual(port.listCodecs(), []);
assert.equal(port.CODEC_REQUEST_FORMAT, "engram.codec-request/0.2");
assert.equal(port.PPTX_ID, "pptx");
assert.deepEqual(port.PPTX_DESCRIPTOR, {
  id: "pptx", name: "PowerPoint", version: "0.1.0", contract: "engram.codec-port/0.1",
  directions: ["import", "export"], needsShapes: true, pivot: "full", graphical: "unverified", repeats: false,
});
const rows = ["R06", "R11", "R27"];
assert.deepEqual(port.PPTX_ONTOLOGY, rows);
const theme = { id: "sent-tech.light", version: "0.1.0" };
assert.deepEqual(port.PPTX_THEME_PINS, [
  { ...theme, contentDigest: "2763f4b3d25623cfbd4c3e7b597c5cbde9832d4f7c9b01b30340dcbfdab13f86" },
  { ...theme, contentDigest: "16d5a4d0814a34037d0f6e2c0e15b470781ed3f676194b6942ce314ee3eb5e06" },
]);
for (const value of [port.PPTX_DESCRIPTOR, port.PPTX_DESCRIPTOR.directions, port.PPTX_ONTOLOGY,
  port.FOCUS_COMPOSITION_PIN, port.PPTX_THEME_PINS, ...port.PPTX_THEME_PINS]) assert.ok(Object.isFrozen(value));
for (const name of [
  "registry", "readVariantShapes", "readProfile", "resolveTheme", "makeDeckAdapter", "makeDeckRequest",
  "checkRequest", "makePptx", "makeExportFiles", "makeImporter", "makeImportFile", "makeExtract", "makeEncode", "changes",
  "toPivot", "plan", "layout", "fit", "readArchive", "readZip", "pack", "verifyNative", "PPTX_STATE",
]) assert.equal(name in port, false, name);

const input = JSON.parse(readFileSync(0, "utf8"));
const { request } = input;
assert.deepEqual(port.FOCUS_COMPOSITION_PIN, request.compositionPin);
const read = bytes => port.importFile({ codec: "pptx", bytes: Buffer.from(bytes, "base64") });

function mixed() {
  const result = port.exportFiles(request);
  assert.equal(result.status, "ok", JSON.stringify(result.diagnostics));
  const { files, state, report } = result;
  assert.equal(files.length, 1);
  const [file] = files;
  assert.equal(file.name, "deck.pptx");
  assert.equal(file.mediaType, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.ok(file.bytes instanceof Uint8Array);
  assert.deepEqual(Object.keys(request.diagrams), ["B", "A"]);
  const reverse = obj => Object.fromEntries(Object.entries(obj).reverse());
  assert.deepEqual(port.exportFiles(request), result);
  assert.deepEqual(port.exportFiles({ ...reverse(request), diagrams: reverse(request.diagrams) }), result);
  const bytes = Buffer.from(file.bytes).toString("base64");
  return { bytes, state, report, reads: [read(bytes), port.importFile({ codec: "pptx", bytes: file.bytes, state })] };
}

function gate() {
  const { bytes, baselines, changes, edited, extra, tampered } = input;
  const copy = (written, planted) => {
    assert.equal(Buffer.from(written).toString("base64"), bytes);
    return Uint8Array.from(Buffer.from(planted, "base64"));
  };
  const qualification = port.qualifyCodec({
    descriptor: port.PPTX_DESCRIPTOR, ontology: port.PPTX_ONTOLOGY, codec: port,
  }, {
    request, rows, baselines, script: { changes, bytes: written => copy(written, edited) },
    tamper: (written, fault) => copy(written, tampered[fault]),
  });
  return {
    qualification, edited: read(edited), extra: read(extra),
    tampered: Object.fromEntries(Object.entries(tampered).map(([name, data]) => [name, read(data)])),
  };
}
console.log(JSON.stringify(input.edited ? gate() : mixed()));
