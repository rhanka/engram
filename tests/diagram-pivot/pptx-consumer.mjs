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
assert.deepEqual(port.PPTX_THEME_PINS, [
  {"contentDigest":"d9ea34379b732e17a41158399e70c7e9ed4f6b6d267af372bb52a9461253952a","id":"entropic.dark","version":"1.0.1"},
  {"contentDigest":"b359c48d6dab9154eaacd4e46082971cc8f74383b4d1022ad60abedacf7d21c1","id":"entropic.light","version":"1.0.1"},
  {"contentDigest":"1d88cbbcad347e0773f5616b511aa489baa990874995f518f0c52ebdc784feb4","id":"forge.dark","version":"1.0.1"},
  {"contentDigest":"070963602d63cc6d93d05ab3cbf340277b0d4acc1939524898eddda54992a2b1","id":"forge.light","version":"1.0.1"},
  {"contentDigest":"e5864ef0cd73273f851e2ab757ab942a12e25eaf0338a84f1e5f3018d8db676e","id":"sent-tech.dark","version":"1.0.1"},
  {"contentDigest":"3313df86a0f55fd814b5727114c6054d7dc4c2c1354f8974361a0168754062e0","id":"sent-tech.light","version":"1.0.1"},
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
  assert.deepEqual(Object.keys(request.diagrams), input.single ? ["A"] : ["B", "A"]);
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
