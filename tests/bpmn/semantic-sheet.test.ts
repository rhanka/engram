import { afterEach, expect, it, vi } from "vitest";
import { exportSemanticSheet, importSemanticSheet, SemanticSheetRefusal } from "../../src/bpmn-profile/semantic-sheet.js";
import { readBpmnXml } from "../../src/bpmn-profile/xml-read.js";
import * as writer from "../../src/sheet-ontology/diagram-export.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { bytes, XML } from "./xml-fixture.js";
const read = (xml = XML, maxRows?: number) => importSemanticSheet(bytes(xml), { crypto, maxRows });
function accepted(xml = XML) { const r = read(xml); if (!r.ok) throw r; return r; }
function refused(result: unknown, reason: string) { expect(result).toBeInstanceOf(SemanticSheetRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason }); }
it("lifts the pinned M-A rows through private C3 with no DI", () => {
  const { rows, bundle: { meta, document: d, views } } = accepted();
  expect([meta, views, d.profileRefs, d.revision, d.schemaVersion]).toEqual([{ format: "0.2.0", spelling: "engram.sheet-diagram/0.2.0", documentId: "document:Definitions_1" }, {}, ["bpmn@2"], 0, { major: 1, minor: 1 }]);
  expect(rows[1]![2]).toContain("format: engram.sheet-diagram/0.2.0"); expect(rows[1]![2]).toContain("c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547");
  expect(d.relations["relation:0.Flow_1"]).toMatchObject({ endpoints: [{ role: "parent", target: "entity:Process_1" }, { role: "child", target: "relation:Flow_1" }], attributes: { index: { kind: "quantity", value: 1, unit: "unit" } } });
  expect(d.entities["entity:Condition_1"]!.attributes.body).toEqual({ kind: "text", value: "x > 1" });
});
it("restores flow order and derived incoming/outgoing, then reaches a byte fixed point", () => {
  const { document } = accepted().bundle, out = exportSemanticSheet(document, { crypto }); if (!out.ok) throw out;
  expect(crypto.sha256Hex(out.xml)).toBe("2cfd2dfbfe24d2cb3b67d2461377cc1c593e1ad0bad90dd1cc1e6fcdf1e4d414"); expect(out.xml).toContain("      <bpmn:incoming>Flow_1</bpmn:incoming>\n      <bpmn:outgoing>Flow_1</bpmn:outgoing>");
  expect(readBpmnXml(bytes(out.xml))).toEqual(readBpmnXml(bytes(XML))); const next = accepted(out.xml).bundle; expect(next.document).toEqual(document);
  expect(exportSemanticSheet(next.document, { crypto })).toEqual(out); });
it("counts both document and synthetic containment prefixes up to 200 UTF-16 units", () => {
  const xml = XML.replace("Definitions_1", "D".repeat(191)).replaceAll("Task_1", "T".repeat(189));
  expect(accepted(xml).rows.map(r => r[1])).toContain("relation:0." + "T".repeat(189));
  refused(read(xml.replace("DD", "DDD")), "sheet-meta-field-invalid"); refused(read(xml.replaceAll("T".repeat(189), "T".repeat(190))), "sheet-invalid-key");
});
it("closes XML, tab capacity, cell and host failures", () => {
  refused(read("<"), "malformed-xml"); refused(read(XML, 9), "sheet-cell-limit-exceeded"); refused(read(XML.replace("x &gt; 1", "x".repeat(31000))), "sheet-cell-limit-exceeded");
  refused(importSemanticSheet(bytes(XML), {} as never), "invalid-sheet-import-v2"); refused(importSemanticSheet(bytes(XML), { crypto: { sha256Hex: () => "" } }), "digest-mismatch");
  refused(importSemanticSheet(bytes(XML), { crypto, get maxRows(): number { throw null; } }), "internal-error");
});
it("rejects a missing root, noncanonical order and a wrong-typed endpoint on inverse", () => {
  const d = accepted().bundle.document, flow = d.relations["relation:Flow_1"]!, [source, target] = flow.endpoints;
  const change = (endpoints: typeof flow.endpoints) => exportSemanticSheet({ ...d, relations: { ...d.relations, [flow.id]: { ...flow, endpoints } } }, { crypto });
  refused(exportSemanticSheet({ ...d, entities: {} }, { crypto }), "invalid-document"); refused(change([target!, source!]), "noncanonical-document");
  refused(change([{ role: "source", target: "entity:Process_1" }, target!]), "reference-type-mismatch");
});
afterEach(() => { vi.restoreAllMocks(); });
it.each([["engram.diagram", "format: invalid", "sheet-meta-field-invalid"], ["entity:Task_1", "[", "sheet-yaml-syntax"],
  ["entity:Task_1", "type: bpmn:Task\nattributes: []", "sheet-attribute-codec-error"], ["entity:Task_1", "type: bpmn:Task", "noncanonical-tree"],
  ["relation:0.Flow_1", "type: bpmn:FlowElementsContainer.flowElements\nparent: entity:Process_1\nchild: relation:Flow_1\nattributes: {index: {value: 3, unit: unit}}", "noncanonical-document"]
])("rejects damaged intermediate rows (%s, %s)", (key, cell, reason) => {
  const spy = vi.spyOn(writer, "exportDiagramToSheetRows"), { rows } = accepted(); rows.find(r => r[1] === key)![2] = cell;
  spy.mockReturnValueOnce(spy.mock.results[0]!.value); refused(read(), reason); });
it("never resolves a foreign profile through the draft pin", () => {
  const write = writer.exportDiagramToSheetRows; vi.spyOn(writer, "exportDiagramToSheetRows").mockImplementationOnce(({ document }, r) => write({ document: { ...document, profileRefs: ["bpmn@1"] } }, r));
  refused(read(), "sheet-metamodel-unresolved"); });
