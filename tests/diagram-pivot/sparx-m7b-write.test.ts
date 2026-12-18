import { sealDocumentExtensions } from "../../src/diagram-pivot/sparx-ext.js";
import { writeXmlEdits } from "../../src/diagram-pivot/xml-write.js";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sealSparxState } from "../../src/diagram-pivot/sparx-state.js";
import { admitXmi } from "../../src/diagram-pivot/xmi/xmi-admit.js";
import { projectXmiArchi } from "../../src/diagram-pivot/xmi/xmi-map-archi.js";
import { xmiWriteInputOf } from "../../src/diagram-pivot/xmi/xmi-gate-snapshots.js";
import { writeXmi } from "../../src/diagram-pivot/xmi/xmi-write.js";

const bytes = readFileSync(new URL("./fixtures/xmi/sparx-m7b-archimate.xmi", import.meta.url));
function load() {
  const empty = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [] });
  if (empty.status !== "ok") throw Error("state");
  const read = admitXmi(bytes, { state: empty.state });
  if (read.status !== "ok") throw Error("admission");
  const p = projectXmiArchi(read);
  if (p.status !== "ok") throw Error("projection");
  return { input: xmiWriteInputOf(p), opts: { holder: read.holder, tool: read.target.tool, bindings: read.bindings! } };
}
const failure = (code: string, kind = "refused") => ({
  status: "refused", diagnostics: [expect.objectContaining({ code, kind })],
});
it("sparx-m7b-writes a moved box, label and bend from pivot values", () => {
  const { input, opts } = load();
  const placements = structuredClone(input.placements!);
  Object.assign(placements[0]!.placements, {
    "occ/view/0/0": { box: [13, 20, 100, 60] },
    "occ/view/0/0/label/0": { box: [15, 22, 60, 12] },
    "occ/view/0/2": { waypoints: [[112, 50], [178, 50], [177, 120], [240, 120]] },
  });
  const result = writeXmi({ ...input, placements, routing: { "occ/view/0/2": input.routing!["occ/view/0/2"]!.replace("177:50", "178:50") } }, opts);
  if (result.status !== "ok") throw Error(JSON.stringify(result.diagnostics));
  const xml = new TextDecoder().decode(result.bytes);
  expect(xml).toContain('xmi:type="dc:bounds" x="13" y="20" width="100" height="60"');
  expect(xml).toContain('xmi:type="dc:bounds" x="15" y="22" width="60" height="12"');
  expect(xml).toContain('xmi:type="dc:waypoint" x="178" y="50"');
  expect(xml).toContain('geometry="Left=13;Top=20;Right=113;Bottom=80;"');
  expect(xml).toContain('Path="178:50$177:120"');
});
it("sparx-m7b-rejects a tampered holder", () => {
  const { input, opts } = load();
  const holder = { ...opts.holder, digest: "0".repeat(64) };
  expect(writeXmi(input, { ...opts, holder })).toMatchObject(failure("codec-extension-tamper"));
});
it("sparx-m7b-requires foreign bindings", () => {
  const { input, opts } = load();
  expect(writeXmi(input, { ...opts, bindings: [] })).toMatchObject(failure("codec-binding-missing", "unverified"));
});
it("sparx-m7b-refuses an unrepresentable edit without dropping it", () => {
  const { input, opts } = load();
  expect(writeXmi({ ...input, relations: input.relations.slice(1) }, opts)).toMatchObject(failure("codec-projection-incomplete"));
});
it("sparx-m7b-rejects a missing diagram binding", () => {
  const { input, opts } = load();
  expect(writeXmi(input, { ...opts, bindings: opts.bindings.filter(b => !b.pivotKey.startsWith("model/Diagram/")) }))
    .toMatchObject(failure("codec-binding-missing", "unverified"));
});
it("sparx-m7b-rejects a changed GUID binding", () => {
  const { input, opts } = load();
  expect(writeXmi(input, { ...opts, bindings: opts.bindings.map(b => b.pivotKey === "model/packagedElement/1" ? { ...b, sourceId: "BETA" } : b) }))
    .toMatchObject(failure("codec-binding-conflict", "unverified"));
});
it.each([false, true])("sparx-m7b-template checks additional payload %s", extra => {
  const { input, opts } = load();
  const {id, namespace} = opts.holder.extensions[0]!;
  const sealed = sealDocumentExtensions([{ id, namespace, bytes: extra ? bytes : new TextEncoder().encode("<") },
    ...(extra ? [{ id: "BETA", namespace, bytes }] : [])]);
  if (sealed.status !== "ok") throw Error("seal");
  expect(writeXmi(input, { ...opts, holder: sealed.holder })).toMatchObject(failure(extra ? "codec-projection-incomplete" : "codec-read-malformed"));
});
it("sparx-m7b-revalidates emitted EA tags in strict mode", () => {
  const { input, opts } = load();
  expect(writeXmi(input, { ...opts, strict: true })).toMatchObject({ status: "refused",
    diagnostics: Array(2).fill(expect.objectContaining({ kind: "refused", code: "codec-metadata-tagged-unmapped" })) });
});
it("sparx-m7b-rejects illegal characters before emitting edits", () => {
  const { input, opts } = load();
  const elements = input.elements.map((e, i) => i ? e : { ...e, name: "\u0000" });
  expect(writeXmi({ ...input, elements }, opts)).toMatchObject(failure("codec-read-malformed"));
});
it("sparx-m7b-XML spans preserve BOM, comments, whitespace and escaped text", () => {
  const xml = "\ufeff<r a='É'><!--ALPHA--><n b= 'GAMMA' c='&#65;'/></r>";
  const result = writeXmlEdits(new TextEncoder().encode(xml), [new Map([["a", "BÉTA"]]), new Map([["b", "A&'"], ["c", "A"]])]);
  if (result.status !== "ok") throw Error("write");
  expect(Buffer.from(result.bytes).toString()).toBe("\ufeff<r a='BÉTA'><!--ALPHA--><n b= 'A&amp;&apos;' c='&#65;'/></r>");
});
it("sparx-m7b-XML spans preserve windows-1252 bytes", () => {
  const decl = '<?xml version="1.0" encoding="windows-1252"?>';
  const result = writeXmlEdits(Buffer.from(decl + '<r a="É" b="ALPHA"/>', "latin1"), [new Map([["b", "BÉTA"]])]);
  if (result.status !== "ok") throw Error("write");
  expect(Buffer.from(result.bytes).toString("latin1")).toBe(decl + '<r a="É" b="B&#201;TA"/>');
});
it("sparx-m7b-propagates oversized replacements through the writer", () => {
  const { input, opts } = load();
  const elements = input.elements.map((e, i) => i ? e : { ...e, name: "A".repeat(1048577) });
  expect(writeXmi({ ...input, elements }, opts)).toMatchObject(failure("codec-read-too-large"));
});
it("sparx-m7b-refuses invalid XML edit bytes at the tokenizer", () => {
  expect(writeXmlEdits(new TextEncoder().encode('<r a="ALPHA"/>'), [new Map([["a", "\u0000"]])]))
    .toMatchObject(failure("codec-read-malformed"));
});
it("sparx-m7b checks edit size before validating characters", () => {
  expect(writeXmlEdits(new TextEncoder().encode('<r a="A"/>'), [new Map([["a", "A".repeat(1048576) + "\u0000"]])]))
    .toMatchObject({ status: "refused", diagnostics: [{ kind: "refused", code: "codec-read-too-large", path: "xml.attributeBytes" }] });
});
it.each([
  ["invalid UTF-8", Uint8Array.of(0xff)],
  ["invalid XML 1.0 declaration", new TextEncoder().encode('<?xml version="1.1"?><r/>')],
  ["unexpected XML writer failure", Object.assign(new TextEncoder().encode("<r/>"), {
    subarray() { throw new Error("cannot copy output"); },
  })],
] as const)("sparx-m7b XML edits return a refusal for %s", (message, input) => {
  expect(writeXmlEdits(input, [])).toEqual({
    status: "refused", diagnostics: [{ kind: "refused", code: "codec-read-malformed", path: "xml", message }],
  });
});
it("sparx-m7b-keeps independent sheet names and numeric spellings on unchanged placements", () => {
  const { opts } = load();
  const original = bytes.toString()
    .replace('x="12" y="20"', 'x="12.00" y="20.000"')
    .replace('x="177" y="50"', 'x="177.0" y="50.0"')
    .replace("Left=12;", "Left=012;").replace(' Left="12"', ' Left="012"')
    .replace(/(<element xmi:idref="[^"]+000001" name=")ALPHA"/, '$1BETA"');
  const admitted = admitXmi(new TextEncoder().encode(original));
  if (admitted.status !== "ok") throw Error("admission");
  const p = projectXmiArchi(admitted);
  if (p.status !== "ok") throw Error("projection");
  const result = writeXmi(xmiWriteInputOf(p), { ...opts, holder: admitted.holder });
  if (result.status !== "ok") throw Error("write");
  const xml = new TextDecoder().decode(result.bytes);
  expect(xml).toContain('x="12.00" y="20.000"');
  expect(xml).toContain('000001" name="BETA"');
  expect(xml).toBe(original);
});

it("sparx-m7b keeps same-namespace profile definitions out of binding and rename edits", () => {
  const xml = bytes.toString().replace(' xmlns:xmi="http://schema.omg.org/spec/XMI/2.1"', "");
  const { opts } = load();
  const admitted = admitXmi(new TextEncoder().encode(xml));
  if (admitted.status !== "ok") throw Error(JSON.stringify(admitted.diagnostics));
  const p = projectXmiArchi(admitted);
  if (p.status !== "ok") throw Error("projection");
  const input = xmiWriteInputOf(p);
  const elements = input.elements.map((e, i) => i ? e : { ...e, name: "BETA" });
  const result = writeXmi({ ...input, elements }, { ...opts, holder: admitted.holder });
  if (result.status !== "ok") throw Error(JSON.stringify(result.diagnostics));
  const output = new TextDecoder().decode(result.bytes);
  expect(output).toContain('xmi:type="uml:Component" name="BETA"');
  expect(output).toContain('name="ALPHA" xmi:id="EAID_11111111_2222_4333_8444_000000000001" xmi:type="uml:Stereotype"');
  expect(output.match(/<profiles>.*<\/profiles>/)![0]).toBe(xml.match(/<profiles>.*<\/profiles>/)![0]);
});
