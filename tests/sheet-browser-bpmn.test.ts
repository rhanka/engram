import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { assert, expect, it } from "vitest";
import { checkBpmnBrowser, toIife } from "../scripts/check-bpmn-browser.mjs";
import { exportSemanticSheet, importSemanticSheet, SemanticSheetRefusal } from "../src/bpmn-profile/semantic-sheet.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../src/sheet-ontology/node-crypto.js";
import { createSheetOntologyBrowser } from "../src/sheet-ontology-browser.js";
import { DI_PROCESS_XML } from "./bpmn/di-xml-fixture.js";
import { bytes, XML } from "./bpmn/xml-fixture.js";
import { packedBrowser } from "./helpers/packed-browser.js";
// H4 for the BPMN semantic-sheet surface of `./sheet-ontology/browser` (synthetic fixture only).
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const MODEL_DIGEST = "c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547";
const CANONICAL_SHA = "2cfd2dfbfe24d2cb3b67d2461377cc1c593e1ad0bad90dd1cc1e6fcdf1e4d414";
const MARKER = `format: engram.sheet-diagram/0.2.0\ndocumentId: document:Definitions_1\nschemaVersion:\n  major: 1\n  minor: 1\nrevision: 0\nmetamodel: bpmn\nref: 2.0.0\ncontentDigest: ${MODEL_DIGEST}\nprofileRefs: [bpmn@2]`;
const DOCTYPE = '<!DOCTYPE definitions [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>';
/** An XML comment inside the document: the minified bundle must still tokenize it (H3 delimiters built by a call). */
const COMMENTED = XML.replace("<bpmn:process ", "<!-- a comment -->\n<bpmn:process ");
const api = createSheetOntologyBrowser(crypto), broken = { crypto: { sha256Hex: () => "" } } as never;
function refused(result: unknown, reason: SemanticSheetRefusal["reason"]) {
  expect(result).toBeInstanceOf(SemanticSheetRefusal);
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}
/** The canonical XML text of the fixture, pinned by an independent digest before any browser run. */
function canonical(): string {
  const read = importSemanticSheet(bytes(XML), { crypto }); assert(read.ok);
  const out = exportSemanticSheet(read.bundle.document, { crypto }); assert(out.ok);
  expect(sha(out.xml)).toBe(CANONICAL_SHA);
  return out.xml;
}

it("binds both operations to the validated port, which a caller-supplied crypto cannot replace", () => {
  const read = api.importSemanticSheet(bytes(XML), broken); assert(read.ok);
  expect(read.rows[0]).toEqual(["type", "key", "value"]);
  expect(read.rows[1]).toEqual(["meta", "engram.diagram", MARKER]);
  expect(read.bundle.meta).toEqual({ format: "0.2.0", spelling: "engram.sheet-diagram/0.2.0", documentId: "document:Definitions_1" });
  const out = api.exportSemanticSheet(read.bundle.document, broken); assert(out.ok);
  expect(sha(out.xml)).toBe(CANONICAL_SHA);
});

it("forwards the caller's other options, such as the row budget", () => {
  refused(api.importSemanticSheet(bytes(XML), { maxRows: 9 }), "sheet-cell-limit-exceeded");
  expect(api.importSemanticSheet(bytes(XML), { maxRows: 10 }).ok).toBe(true);
  const read = api.importSemanticSheet(bytes(XML)); assert(read.ok);
  refused(api.exportSemanticSheet(read.bundle.document, { maxRows: 9 }), "sheet-cell-limit-exceeded");
  expect(api.exportSemanticSheet(read.bundle.document, { maxRows: 10 }).ok).toBe(true);
});

it.each([
  ["null", null, "malformed-xml"], ["a string", XML, "malformed-xml"], ["a number array", Array.from(bytes(XML)), "malformed-xml"],
  ["malformed XML", bytes("<"), "malformed-xml"], ["a DOCTYPE with an ENTITY declaration", bytes(XML.replace("\n", `\n${DOCTYPE}`)), "external-entity"],
  ["a custom entity reference", bytes(XML.replace("x &gt; 1", "&xxe;")), "external-entity"], ["an oversize cell", bytes(XML.replace("x &gt; 1", "x".repeat(31000))), "sheet-cell-limit-exceeded"],
])("refuses %s with a typed SemanticSheetRefusal", (_, input, reason) => {
  refused(api.importSemanticSheet(input as never), reason as SemanticSheetRefusal["reason"]);
});

it("bundles the BPMN graph into the checked browser build with no Node built-in, Node hash or XSD module", () => {
  const inputs = Object.keys(JSON.parse(readFileSync(".metafiles/sheet-browser.json", "utf8")).inputs);
  for (const file of ["src/bpmn-profile/semantic-sheet.ts", "src/bpmn-profile/xml-read.ts", "src/bpmn-profile/di-xml-read.ts", "src/bpmn-profile/di-sheet-rows.ts", "src/bpmn-profile/lower.ts", "src/sheet-ontology/node-crypto-absent.ts"]) expect(inputs).toContain(file);
  expect(inputs.filter(file => !file.includes("/") || file.startsWith("node:") || /node-crypto\.ts$|xsd\.ts$|bpmn-profile\/(descriptor|bundle)\.ts$/.test(file))).toEqual([]);
});

it("returns internal-error instead of throwing when reading the options throws", () => {
  const read = api.importSemanticSheet(bytes(XML)); assert(read.ok);
  const getter = { get maxRows() { throw new Error("boom"); } } as never, keys = new Proxy({}, { ownKeys() { throw new Error("boom"); } }) as never;
  for (const options of [getter, keys]) {
    refused(api.importSemanticSheet(bytes(XML), options), "internal-error");
    refused(api.exportSemanticSheet(read.bundle.document, options), "internal-error");
  }
});

it("reads an XML comment inside the document as the same rows, and writes the canonical text without it", () => {
  const plain = api.importSemanticSheet(bytes(XML)), read = api.importSemanticSheet(bytes(COMMENTED)); assert(plain.ok && read.ok);
  expect(read.rows).toEqual(plain.rows);
  const out = api.exportSemanticSheet(read.bundle.document); assert(out.ok);
  expect(out.xml).toBe(canonical());
});

it("passes reader diagnostics through, and gives the options guard a fixed message with no caller text", () => {
  const xml = XML.replace("<bpmn:process", "<bpmn:documentation>x</bpmn:documentation><bpmn:process"), doc = api.importSemanticSheet(bytes(xml));
  refused(doc, "unsupported-element"); expect(doc).toMatchObject({ path: "$.documentation", message: "Documentation has no slot in Definitions" });
  expect(Object.hasOwn(doc, "rule")).toBe(false);
  const omitted = api.importSemanticSheet(bytes(XML.replace('isForCompensation="false" ', "")));
  refused(omitted, "invalid-tree"); expect(omitted).toMatchObject({ rule: "N-1", path: "$.rootElements[0].flowElements[0].isForCompensation", message: "default not explicit on Activity.isForCompensation" });
  expect(api.importSemanticSheet(bytes(XML.replace('isForCompensation="false" ', "")), { completeDefaults: true }).ok).toBe(true);
  const guard = api.importSemanticSheet(bytes(XML), { get maxRows() { throw new Error("secret"); } } as never);
  refused(guard, "internal-error"); expect(guard).toMatchObject({ message: "unexpected failure while reading the BPMN semantic sheet options" });
  expect(Object.hasOwn(guard, "path")).toBe(false);
});

it("refuses a non-document on export", () => refused(api.exportSemanticSheet(null as never), "invalid-document"));

it("rewrites the single export clause into an IIFE and refuses every other module shape", () => {
  expect(toIife("let a=1;export{a as b,c}")).toBe('(function(){"use strict";let a=1;return{"b":a,"c":c}})()');
  for (const source of ["let a=1", "export{a};export{b}", 'export*from"x"', 'export{a}from"x"', "export*as n from'x'", "export const a=1;export{a}", "export default 1;export{a}", "export function f(){}export{a}"]) expect(toIife(source)).toBeNull();
});

const stub = (member: string, tail = "export{c as createSheetOntologyBrowser}") =>
  Buffer.from(`function c(){return{buildNativeMetamodelRows:()=>({rows:[]}),createMetamodelResolver:()=>({resolver:{resolve:()=>({pin:0})}}),${member}}}${tail}`);
function failed(result: ReturnType<typeof checkBpmnBrowser>, code: LinkedRefusal["code"], reason: string) {
  assert(!result.ok);
  expect(result.error).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, error: { code }, reason });
}
it("keeps the sheet H4 refusals, then refuses a missing export clause, an async operation and a runtime failure", () => {
  failed(checkBpmnBrowser(Buffer.from('const u="//"'), XML), "invalid_input", "marker");
  failed(checkBpmnBrowser(stub("importSemanticSheet:()=>({ok:false})", "export function createSheetOntologyBrowser(){return c()}"), XML), "invalid_input", "export-clause");
  failed(checkBpmnBrowser(stub("importSemanticSheet:()=>({then(){}})"), XML), "invalid_input", "async");
  failed(checkBpmnBrowser(stub("importSemanticSheet:()=>{throw 1}"), XML), "unavailable_data", "runtime");
});

it("round-trips canonical BPMN XML byte-identically through the packed bundle run as an IIFE in a bare VM realm", () => {
  const xml = canonical(), node = importSemanticSheet(bytes(xml), { crypto }); assert(node.ok);
  const result = checkBpmnBrowser(packedBrowser(), xml, COMMENTED);
  assert(result.ok, JSON.stringify(result).slice(0, 300));
  expect(result.env).toEqual(["undefined", "undefined", "undefined"]);
  expect(result.xml).toBe(xml);
  expect(sha(result.xml)).toBe(CANONICAL_SHA);
  expect(result.read.rows[1]).toEqual(["meta", "engram.diagram", MARKER]);
  expect(result.read.rows).toEqual(node.rows);
  const typed = (reason: string) => ({ ok: false, linked: true, semantic: true, code: "invalid_input", reason });
  expect(result.hostile).toEqual([
    typed("malformed-xml"), typed("malformed-xml"), typed("malformed-xml"), typed("malformed-xml"), typed("malformed-xml"),
    typed("sheet-cell-limit-exceeded"), typed("sheet-cell-limit-exceeded"), typed("invalid-document"),
    typed("external-entity"), typed("external-entity"), typed("internal-error"), typed("internal-error"), typed("internal-error"), typed("internal-error"),
  ]);
  expect(result.commented).toEqual({ rows: node.rows, xml });
  expect(result.diagnosed).toEqual({ ...typed("unsupported-element"), path: "$.documentation", message: "Documentation has no slot in Definitions", rule: false });
}, 120_000);

it("imports BPMN DI XML into 0.2.0 view rows on the browser facade and packed VM realm", () => {
  const di = api.importSemanticSheet(bytes(DI_PROCESS_XML)); assert(di.ok);
  expect(di.rows.filter(r => r[0] === "view").map(r => r[1])).toContain("view:Diag_1");
  const lifted = api.importSheetTabsV2([{ name: "BPMN", rows: di.rows }]); assert(lifted.ok);
  expect(lifted.bundles[0]!.views.Diag_1!.layout.entities.S_Gw).toStrictEqual({ box: { x: 310, y: 53, width: 50, height: 50 }, bpmnDi: { id: "S_Gw", isMarkerVisible: true } });
  const validated = api.validateSheetTabsV2([{ name: "BPMN", rows: di.rows }]); assert(validated.ok);
  expect(validated.slots.map(s => [s.documentId, s.viewId])).toStrictEqual([["document:Defs_E5a", "Diag_1"]]);
  const commentedDi = DI_PROCESS_XML.replace("<bpmndi:BPMNDiagram ", "<!-- di comment -->\n<bpmndi:BPMNDiagram ");
  const realm = checkBpmnBrowser(packedBrowser(), DI_PROCESS_XML, commentedDi);
  assert(realm.ok, JSON.stringify(realm).slice(0, 300));
  expect(realm.read.rows.filter((r: string[]) => r[0] === "view").map((r: string[]) => r[1])).toContain("view:Diag_1");
  expect(realm.read.rows).toStrictEqual(di.rows);
  expect(realm.commented.rows).toStrictEqual(di.rows);
}, 120_000);
