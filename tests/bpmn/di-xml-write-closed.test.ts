// E4 fix r1: writeBpmnDiSheet is closed (no throw, no foreign reason, no silent Node-port fallback), views {} keeps
// the exact-inverse contract, a self-closing definitions root takes diagrams, and plane order interleaves kinds.
import { assert, expect, it, vi } from "vitest";
import { DiWriteRefusal, writeBpmnDiSheet, writeBpmnDiXml } from "../../src/bpmn-profile/di-xml-write.js";
import { readBpmnDiXml } from "../../src/bpmn-profile/di-xml-read.js";
import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { DI_MINIMAL_XML, DI_PROCESS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

const sheet = (xml: string) => { const r = importSemanticSheet(bytes(xml), { crypto }); assert(r.ok); return r; };
const clone = <T>(v: T): any => JSON.parse(JSON.stringify(v));
function refused(result: unknown, reason: DiWriteRefusal["reason"]) {
  expect(result).toBeInstanceOf(DiWriteRefusal); expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}
const tab = () => ({ name: "BPMN", rows: sheet(DI_MINIMAL_XML).rows });
const throwing = (thrown: () => unknown) => ({ name: "BPMN", get rows(): string[][] { throw thrown(); } });

it("refuses a missing or portless crypto option without falling back to the Node port", () => {
  const t = tab(), spy = vi.spyOn(crypto, "sha256Hex");
  refused(writeBpmnDiSheet(t, undefined as never), "invalid-sheet-import-v2");
  refused(writeBpmnDiSheet(t, { crypto: undefined as never }), "invalid-sheet-import-v2");
  refused(writeBpmnDiSheet(t, { crypto: {} as never }), "invalid-sheet-import-v2");
  expect(spy).not.toHaveBeenCalled(); spy.mockRestore();
});

it("closes host throws: a throwing option getter or a hostile proxy thrown from the rows is internal-error", () => {
  refused(writeBpmnDiSheet(tab(), { get crypto(): never { throw new Error("boom"); } }), "internal-error");
  refused(writeBpmnDiSheet(throwing(() => new Proxy({}, { getPrototypeOf() { throw new Error("trap"); } })), { crypto }), "internal-error");
});

it("never lends the reason of a foreign LinkedRefusal: throwing or unknown reasons map to invalid-sheet-import-v2", () => {
  const unknown = Object.assign(new LinkedRefusal("invalid_input"), { reason: "arbitrary-escape" });
  const getter = Object.defineProperty(new LinkedRefusal("invalid_input"), "reason", { get() { throw new Error("reason"); } });
  refused(writeBpmnDiSheet(throwing(() => unknown), { crypto }), "invalid-sheet-import-v2");
  refused(writeBpmnDiSheet(throwing(() => getter), { crypto }), "invalid-sheet-import-v2");
  refused(writeBpmnDiSheet({ name: "BPMN", rows: tab().rows.slice(0, 1) }, { crypto }), "sheet-marker-missing");
});

it("refuses views {} carrying layoutHints, folds or any field outside document and views; meta is ignored", () => {
  const plain = sheet(XML).bundle;
  for (const extra of [{ layoutHints: { a: 1 } }, { folds: { a: 1 } }, { other: 1 }]) {
    refused(writeBpmnDiXml({ ...plain, ...extra } as never, { crypto }), "missing-inverse");
  }
  const meta = writeBpmnDiXml({ ...plain, meta: { ...plain.meta, note: "x" } } as never, { crypto }); assert(meta.ok);
});

it("appends diagrams to a self-closing definitions root instead of slicing its opening tag", () => {
  const defs = '<bpmn:definitions id="Defs_Empty" targetNamespace="urn:engram:test" expressionLanguage="http://www.w3.org/1999/XPath" typeLanguage="http://www.w3.org/2001/XMLSchema" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"/>';
  const b = clone(sheet(`<?xml version="1.0" encoding="UTF-8"?>\n${defs}`).bundle), v = clone(sheet(DI_MINIMAL_XML).bundle.views.Diag_M);
  Object.assign(v.view, { semanticDocumentId: "document:Defs_Empty", entityOccurrences: {}, relationOccurrences: {} });
  Object.assign(v.layout, { entities: {}, relations: {} });
  Object.assign(v.layout.presentation.bpmnDi, { planeElement: "entity:Defs_Empty", elementOrder: [] });
  b.views = { Diag_E: v }; refused(writeBpmnDiXml(b, { crypto }), "invalid-plane");
});

it("preserves an interleaved plane order: an edge emitted before a shape stays before it", () => {
  const edge = DI_PROCESS_XML.match(/\s*<bpmndi:BPMNEdge id="E_F1"[\s\S]*?<\/bpmndi:BPMNEdge>/)![0];
  const xml = DI_PROCESS_XML.replace(edge, "").replace(/(\s*<bpmndi:BPMNShape id="S_End")/, `${edge}$1`);
  const first = sheet(xml), out = writeBpmnDiSheet({ name: "BPMN", rows: first.rows }, { crypto }); assert(out.ok);
  expect(out.xml.indexOf('id="E_F1"')).toBeLessThan(out.xml.indexOf('id="S_End"'));
  const read = readBpmnDiXml(bytes(out.xml)), source = readBpmnDiXml(bytes(xml)); assert(read.ok && source.ok);
  expect(read.views).toStrictEqual(source.views); expect(sheet(out.xml).rows).toStrictEqual(first.rows);
});
