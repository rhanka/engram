// X1 — refusal diagnostics: `path`, `message` and `rule` beside the closed `reason`, synthetic fixtures only.
import { afterEach, expect, it, vi } from "vitest";
import * as lower from "../../src/bpmn-profile/lower.js";
import { exportSemanticSheet, importSemanticSheet, SemanticSheetRefusal } from "../../src/bpmn-profile/semantic-sheet.js";
import { readBpmnXml } from "../../src/bpmn-profile/xml-read.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import * as writer from "../../src/sheet-ontology/diagram-export.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { DEFINITIONS_DOC } from "./x1-fixture.js";
import { bytes, XML } from "./xml-fixture.js";
afterEach(() => { vi.restoreAllMocks(); });
function refused(result: unknown, reason: SemanticSheetRefusal["reason"], detail: Record<string, string>, absent: readonly string[]) {
  expect(result).toBeInstanceOf(SemanticSheetRefusal); expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason, ...detail });
  for (const key of absent) expect(Object.hasOwn(result as object, key)).toBe(false);
}
const NO_SLOT = { path: "$.documentation", message: "Documentation has no slot in Definitions" };
it("names a documentation directly under definitions, which tDefinitions has no slot for", () => {
  expect(readBpmnXml(bytes(DEFINITIONS_DOC))).toEqual({ ok: false, code: "unsupported-element", ...NO_SLOT });
  refused(importSemanticSheet(bytes(DEFINITIONS_DOC), { crypto }), "unsupported-element", NO_SLOT, ["rule"]);
});
it("carries the reader rule of an invalid tree and the malformed-XML location", () => {
  refused(importSemanticSheet(bytes(XML.replace('isForCompensation="false" ', "")), { crypto }), "invalid-tree",
    { rule: "N-1", path: "$.rootElements[0].flowElements[0].isForCompensation", message: "default not explicit on Activity.isForCompensation" }, []);
  const truncated = importSemanticSheet(bytes("<"), { crypto }) as SemanticSheetRefusal;
  refused(truncated, "malformed-xml", {}, ["rule"]); expect(truncated.path).toMatch(/./); expect(truncated.message).not.toBe("invalid_input");
});
it("carries the first sheet diagnostic", () => {
  refused(importSemanticSheet(bytes(XML), { crypto, maxRows: 9 }), "sheet-cell-limit-exceeded", { path: "", message: "tab holds 10 rows, max 9" }, ["rule"]);
  refused(importSemanticSheet(bytes(XML), { crypto, maxRows: -1 }), "sheet-cell-limit-exceeded", { message: "maxRows must be a non-negative integer" }, ["rule"]);
});
it("keeps the bare code where no finding exists", () => {
  refused(importSemanticSheet(bytes(XML.replace("Definitions_1", "D".repeat(192))), { crypto }), "sheet-meta-field-invalid", { message: "invalid_input" }, ["path", "rule"]);
  refused(exportSemanticSheet({} as never, { crypto }), "invalid-document", { message: "invalid_input" }, ["path", "rule"]);
});
it("passes the reader detail through export and gives the internal-error guards a fixed message", () => {
  const read = importSemanticSheet(bytes(XML), { crypto }); if (!read.ok) throw read;
  const options = { crypto, get maxRows(): number { throw new Error("secret"); } };
  refused(importSemanticSheet(bytes(XML), options), "internal-error", { message: "unexpected BPMN semantic sheet import failure" }, ["path", "rule"]);
  vi.spyOn(lower, "lowerToSemanticXml").mockReturnValueOnce({ xml: DEFINITIONS_DOC } as never);
  refused(exportSemanticSheet(read.bundle.document, { crypto }), "unsupported-element", NO_SLOT, ["rule"]);
  vi.spyOn(lower, "lowerToSemanticXml").mockImplementationOnce(() => { throw new Error("secret"); });
  refused(exportSemanticSheet(read.bundle.document, { crypto }), "internal-error", { message: "unexpected BPMN semantic sheet export failure" }, ["path", "rule"]);
});
it.each([["entity:Task_1", "[", "sheet-yaml-syntax"], ["entity:Task_1", "type: bpmn:Task\nattributes: []", "sheet-attribute-codec-error"]])(
  "carries the row diagnostic of a damaged intermediate row (%s, %s)", (key, cell, reason) => {
    const spy = vi.spyOn(writer, "exportDiagramToSheetRows"), first = importSemanticSheet(bytes(XML), { crypto }); if (!first.ok) throw first;
    first.rows.find(r => r[1] === key)![2] = cell; spy.mockReturnValueOnce(spy.mock.results[0]!.value);
    const r = importSemanticSheet(bytes(XML), { crypto }) as SemanticSheetRefusal; refused(r, reason as never, {}, ["rule"]);
    expect([typeof r.path, r.message.length > 0, r.message === "invalid_input"]).toEqual(["string", true, false]);
  });
it("carries the writer diagnostic when the derived document names a foreign profile", () => {
  const write = writer.exportDiagramToSheetRows;
  vi.spyOn(writer, "exportDiagramToSheetRows").mockImplementationOnce(({ document }, r) => write({ document: { ...document, profileRefs: ["bpmn@1"] } }, r));
  const r = importSemanticSheet(bytes(XML), { crypto }) as SemanticSheetRefusal; refused(r, "sheet-metamodel-unresolved", {}, ["rule"]);
  expect([typeof r.path, r.message === "invalid_input", r.message.length > 0]).toEqual(["string", false, true]);
});
it("carries the assembly diagnostic of an attribute the semantic document cannot decode", () => {
  const spy = vi.spyOn(writer, "exportDiagramToSheetRows"), first = importSemanticSheet(bytes(XML), { crypto }); if (!first.ok) throw first;
  first.rows.find(r => r[1] === "entity:Task_1")![2] = "type: bpmn:Task\nattributes:\n  nope: 1"; spy.mockReturnValueOnce(spy.mock.results[0]!.value);
  refused(importSemanticSheet(bytes(XML), { crypto }), "sheet-attribute-codec-error", { path: "/entities/entity:Task_1/attributes/nope", message: "no kind at /nope" }, ["rule"]);
});
