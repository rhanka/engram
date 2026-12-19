// X2 — BPMN exchange interop on a bpmn.io-shaped synthetic file: completeDefaults reaches the projection, refusals keep
// path/message/rule (DI ones name their element), id-less documentation, di:Diagram attributes, CallActivity isExpanded.
import { afterEach, expect, it, vi } from "vitest";
import * as lower from "../../src/bpmn-profile/lower.js";
import { BpmnExchangeRefusal, exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet, projectBpmnXml } from "../../src/bpmn-profile/sheet-exchange.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { DEFINITIONS_DOC } from "./x1-fixture.js";
import { BPMN_IO } from "./x2-fixture.js";
import { bytes } from "./xml-fixture.js";
afterEach(() => { vi.restoreAllMocks(); });
const complete = { crypto, completeDefaults: true } as const, swap = (from: string, to: string) => bytes(BPMN_IO.replace(from, to));
function refused(result: unknown, reason: BpmnExchangeRefusal["reason"], detail: Record<string, string>) {
  expect(result).toBeInstanceOf(BpmnExchangeRefusal); expect(result).toMatchObject({ ok: false, code: "invalid_input", reason, ...detail });
}
/** import → export → import is exact: the exported XML re-exchanges to itself with the same rows. */
function exact(input: Uint8Array) {
  const first = exchangeBpmnSheet(input, complete); if (!first.ok) throw first;
  const again = exchangeBpmnSheet(bytes(first.xml), { crypto }); if (!again.ok) throw again;
  expect([again.xml, again.rows]).toEqual([first.xml, first.rows]); return first;
}
const N1 = { rule: "N-1", path: "$.expressionLanguage", message: "default not explicit on Definitions.expressionLanguage" };
it("1: exchange accepts with completeDefaults the file import accepts with it", () => {
  const imported = importBpmnSheet(bytes(BPMN_IO), complete), exchanged = exchangeBpmnSheet(bytes(BPMN_IO), complete);
  if (!imported.ok) throw imported; if (!exchanged.ok) throw exchanged;
  expect(exchanged.rows).toEqual(imported.rows); expect(projectBpmnXml(bytes(BPMN_IO), complete).ok).toBe(true);
});
it("2: import, exchange and projection keep the reader path, message and rule", () => {
  for (const r of [importBpmnSheet(bytes(BPMN_IO), { crypto }), exchangeBpmnSheet(bytes(BPMN_IO), { crypto }), projectBpmnXml(bytes(BPMN_IO))]) refused(r, "invalid-tree", N1);
});
it("2: export keeps the detail of its re-import refusal", () => {
  const read = importBpmnSheet(bytes(BPMN_IO), complete); if (!read.ok) throw read;
  vi.spyOn(lower, "lowerToSemanticXml").mockReturnValueOnce({ xml: DEFINITIONS_DOC } as never);
  refused(exportBpmnSheet(read.bundle, { crypto }), "unsupported-element", { path: "$.documentation", message: "Documentation has no slot in Definitions" });
});
const EDGE = "$.diagrams[0].plane.planeElement[2]";
it.each([
  ["invalid-view", 'name="Main"', 'name="Main" zoom="2"', "$.diagrams[0]", "BPMNDiagram does not admit attribute zoom"],
  ["invalid-view", 'name="Main"', 'resolution="high"', "$.diagrams[0]", "BPMNDiagram resolution is not a real number"],
  ["invalid-flag", 'bpmnElement="Task_1"', 'bpmnElement="Task_1" isExpanded="true"', "$.diagrams[0].plane.planeElement[0]", "isExpanded does not apply to Task"],
  ["invalid-route", '<di:waypoint x="260" y="120" />', '<di:waypoint x="260" y="120"><x /></di:waypoint>', `${EDGE}.waypoint[0]`, "waypoint holds a child element"],
  ["invalid-route", 'x="320" y="120" />', 'x="320" y="z" />', `${EDGE}.waypoint[1]`, "a route has two or more distinct consecutive finite waypoints"],
  ["invalid-route", 'x="320" y="120" />', 'x="500" y="120" />', EDGE, "the first and last waypoints lie within the source and target bounds"],
] as const)("2: a DI %s refusal names its element (%s -> %s)", (reason, from, to, path, message) => {
  for (const r of [importBpmnSheet(swap(from, to), complete), exchangeBpmnSheet(swap(from, to), complete)]) refused(r, reason, { path, message });
});
it("3: an id-less documentation is keyed by parent and position and exports without id; an authored id survives", () => {
  const plain = exact(bytes(BPMN_IO));
  expect(plain.rows.map(r => r[1])).toEqual(expect.arrayContaining(["entity:0.Task_1.documentation.0", "entity:0.Task_1.documentation.1"]));
  expect(plain.xml).toContain('<bpmn:documentation textFormat="text/plain">second</bpmn:documentation>');
  const named = exact(swap("<bpmn:documentation>first", '<bpmn:documentation id="Doc_1">first'));
  expect(named.rows.map(r => r[1])).toContain("entity:Doc_1");
  expect(named.xml).toContain('<bpmn:documentation id="Doc_1" textFormat="text/plain">first</bpmn:documentation>');
  refused(importBpmnSheet(swap("</bpmn:process>", "<bpmn:textAnnotation><bpmn:text>x</bpmn:text></bpmn:textAnnotation></bpmn:process>"), complete), "invalid-tree", { rule: "N-2" });
});
it("4: the di:Diagram name, documentation and resolution round-trip", () => {
  const r = exact(swap('name="Main"', 'name="Main" documentation="Overview" resolution="96.5"'));
  expect(r.projection.views[0]!.bpmnDi).toMatchObject({ name: "Main", documentation: "Overview", resolution: 96.5 });
  expect(r.xml).toContain('<bpmndi:BPMNDiagram id="BPMNDiagram_1" name="Main" documentation="Overview" resolution="96.5">');
});
it("5: isExpanded on a CallActivity shape round-trips (BPMN 2.0.2 §12.2.3.3)", () => {
  for (const v of ["false", "true"]) expect(exact(swap('isExpanded="false"', `isExpanded="${v}"`)).xml).toContain(`<bpmndi:BPMNShape id="Call_1_di" bpmnElement="Call_1" isExpanded="${v}">`);
});
