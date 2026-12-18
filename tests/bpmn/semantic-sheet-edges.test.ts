import { afterEach, expect, it, vi } from "vitest";
import * as lower from "../../src/bpmn-profile/lower.js";
import { exportSemanticSheet, importSemanticSheet, SemanticSheetRefusal } from "../../src/bpmn-profile/semantic-sheet.js";
import { readBpmnXml } from "../../src/bpmn-profile/xml-read.js";
import * as comparison from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { boundedDocumentIdOf } from "../../src/sheet-ontology/bpmn-comparison/record-keys.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { bytes, XML } from "./xml-fixture.js";

afterEach(() => { vi.restoreAllMocks(); });

function documentOf(id = "Definitions_1") {
  const parsed = readBpmnXml(bytes(XML.replace("Definitions_1", id)));
  if (!parsed.ok) throw parsed;
  return comparison.deriveComparisonDocument(comparison.indexSemanticTree(parsed.tree), "document:" + id);
}

function refused(result: unknown, reason: SemanticSheetRefusal["reason"]) {
  expect(result).toBeInstanceOf(SemanticSheetRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}

it("keeps malformed documents and invalid trees distinct from host failures on export", () => {
  refused(exportSemanticSheet({} as never, { crypto }), "invalid-document");
  const document = documentOf(), root = document.entities["entity:Definitions_1"]!;
  const renamed = { ...document.entities, [root.id]: { ...root, id: "entity:Other" } };
  refused(exportSemanticSheet({ ...document, entities: renamed }, { crypto }), "invalid-document");
  const entities = { ...document.entities, [root.id]: { ...root, type: "bpmn:Unknown" } };
  refused(exportSemanticSheet({ ...document, entities }, { crypto }), "invalid-document");
});

it("reports a throwing hash port as internal-error on export and import", () => {
  const options = { crypto: { sha256Hex(): string { throw new Error("hash unavailable"); } } };
  refused(exportSemanticSheet(documentOf(), options), "internal-error");
  refused(importSemanticSheet(bytes(XML), options), "internal-error");
  refused(exportSemanticSheet(documentOf(), { crypto: { sha256Hex: () => "" } }), "digest-mismatch");
});

it("closes a throwing host option as internal-error", () => {
  const options = { get crypto(): typeof crypto { throw null; } };
  refused(exportSemanticSheet(documentOf(), options), "internal-error");
});

it("closes unexpected inverse failures as internal-error", () => {
  vi.spyOn(comparison, "reconstructSemanticTree").mockImplementationOnce(() => { throw new Error("unexpected"); });
  refused(exportSemanticSheet(documentOf(), { crypto }), "internal-error");
});

it("closes unexpected lowerer failures as internal-error", () => {
  const spy = vi.spyOn(lower, "lowerToSemanticXml").mockImplementationOnce(() => { throw new Error("unexpected"); });
  refused(exportSemanticSheet(documentOf(), { crypto }), "internal-error");
  spy.mockImplementationOnce(() => { throw new Proxy({}, { getPrototypeOf() { throw null; } }); });
  refused(exportSemanticSheet(documentOf(), { crypto }), "internal-error");
});

it("counts the prefix and surrogate pairs at the UTF-16 length gate independently of S-5", () => {
  const id = "D" + "𐐀".repeat(95), key = "document:" + id;
  expect([key.length, (key + "x").length, Array.from(key + "x").length]).toEqual([200, 201, 106]);
  expect(boundedDocumentIdOf(id)).toBe(key);
  expect(boundedDocumentIdOf(id + "x")).toBeUndefined();
  // S-5 still requires ASCII identifiers in actual XML.
  refused(importSemanticSheet(bytes(XML.replace("Definitions_1", id)), { crypto }), "invalid-tree");
});

it.each([XML, null])("refuses non-byte input as malformed XML (case %#)", input => {
  refused(importSemanticSheet(input as never, { crypto }), "malformed-xml");
});

it("propagates D1 invalid-tree for a dangling source", () => {
  const xml = XML.replace('sourceRef="Task_1"', 'sourceRef="Task_9"');
  refused(importSemanticSheet(bytes(xml), { crypto }), "invalid-tree");
});

it("refuses a 201-unit document ID on export from a valid D1 tree", () => {
  const document = documentOf("D".repeat(192));
  expect(document.documentId).toHaveLength(201);
  refused(exportSemanticSheet(document, { crypto }), "sheet-meta-field-invalid");
});
