// E4: DI write, the inverse of E5a. Literal XML expectations, round trip XML -> rows -> XML, closed refusals.
import { assert, expect, it } from "vitest";
import { DiWriteRefusal, writeBpmnDiSheet, writeBpmnDiXml } from "../../src/bpmn-profile/di-xml-write.js";
import { readBpmnDiXml } from "../../src/bpmn-profile/di-xml-read.js";
import { exportSemanticSheet, importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import type { SheetImportV2Bundle } from "../../src/sheet-ontology/sheet-import-v2.js";
import { DI_MINIMAL_XML, DI_PROCESS_XML, DI_TWO_DIAGRAMS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const MINIMAL_OUT = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="urn:engram:test" expressionLanguage="http://www.w3.org/1999/XPath" typeLanguage="http://www.w3.org/2001/XMLSchema">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" isForCompensation="false" startQuantity="1" completionQuantity="1">
      <bpmn:incoming>Flow_1</bpmn:incoming>
      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_1">
      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" id="Condition_1">x &gt; 1</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diag_M">
    <bpmndi:BPMNPlane id="Plane_M" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Shape_T" bpmnElement="Task_1">
        <dc:Bounds x="-2.5" y="0" width="10" height="6" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Edge_F" bpmnElement="Flow_1">
        <di:waypoint x="0" y="0" />
        <di:waypoint x="2" y="-5" />
        <di:waypoint x="4" y="0" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
type Mutable = { -readonly [K in keyof SheetImportV2Bundle]: any };
const sheet = (xml: string) => { const r = importSemanticSheet(bytes(xml), { crypto }); assert(r.ok); return r; };
const clone = (b: SheetImportV2Bundle): Mutable => JSON.parse(JSON.stringify(b));
function refused(result: unknown, reason: DiWriteRefusal["reason"]) {
  expect(result).toBeInstanceOf(DiWriteRefusal); expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}

it("writes canonical BPMNDiagram XML for 0.2.0 view rows, with pinned namespaces, attributes and numbers", () => {
  const out = writeBpmnDiSheet({ name: "BPMN", rows: sheet(DI_MINIMAL_XML).rows }, { crypto }); assert(out.ok);
  expect(out.xml).toBe(MINIMAL_OUT);
});

it("round-trips XML -> rows (E5a) -> XML (E4) on lanes, gateway marker, labels, bent edges and a collapsed subprocess", () => {
  const first = sheet(DI_PROCESS_XML), out = writeBpmnDiSheet({ name: "BPMN", rows: first.rows }, { crypto }); assert(out.ok);
  const read = readBpmnDiXml(bytes(out.xml)), source = readBpmnDiXml(bytes(DI_PROCESS_XML)); assert(read.ok && source.ok);
  expect(read.views).toStrictEqual(source.views); expect(read.tree).toStrictEqual(source.tree);
  const second = sheet(out.xml); expect(second.rows).toStrictEqual(first.rows);
  for (const line of [
    '      <bpmndi:BPMNShape id="S_LaneA" bpmnElement="Lane_A" isHorizontal="true">',
    '      <bpmndi:BPMNShape id="S_LaneB" bpmnElement="Lane_B" isHorizontal="false">',
    '      <bpmndi:BPMNShape id="S_Gw" bpmnElement="Gw_1" isMarkerVisible="true">',
    '      <bpmndi:BPMNShape id="S_Sub" bpmnElement="Sub_1" isExpanded="false">',
    '        <dc:Bounds x="140.5" y="38.25" width="100.125" height="80" />',
  ]) expect(out.xml).toContain(line);
  expect(out.xml).toContain(`      <bpmndi:BPMNShape id="S_Start" bpmnElement="Start_1">
        <dc:Bounds x="40" y="60" width="36" height="36" />
        <bpmndi:BPMNLabel id="Lbl_Start">
          <dc:Bounds x="38.5" y="100.25" width="40" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>`);
  expect(out.xml).toContain(`      <bpmndi:BPMNEdge id="E_F4" bpmnElement="F4">
        <di:waypoint x="360" y="78" />
        <di:waypoint x="638" y="78" />
        <di:waypoint x="638" y="150" />
        <di:waypoint x="638" y="212" />
        <bpmndi:BPMNLabel>
          <dc:Bounds x="490" y="60" width="20" height="14" />
        </bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>`);
  expect(out.xml.indexOf('id="S_LaneA"')).toBeLessThan(out.xml.indexOf('id="E_F5"'));
  const again = writeBpmnDiSheet({ name: "BPMN", rows: second.rows }, { crypto }); assert(again.ok);
  expect(again.xml).toBe(out.xml);
});

it("keeps the semantic export byte-identical when there are no view rows", () => {
  const plain = sheet(XML), out = writeBpmnDiXml(plain.bundle, { crypto }), base = exportSemanticSheet(plain.bundle.document, { crypto });
  assert(out.ok && base.ok); expect(out.xml).toBe(base.xml); expect(out.xml).not.toContain("bpmndi");
  expect(out.xml).toBe(MINIMAL_OUT.replace(/ xmlns:bpmndi="[^"]*" xmlns:dc="[^"]*" xmlns:di="[^"]*"/, "").replace(/  <bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>\n/, ""));
  const rows = writeBpmnDiSheet({ name: "BPMN", rows: plain.rows }, { crypto }); assert(rows.ok); expect(rows.xml).toBe(base.xml);
});

it("sorts diagrams by UTF-16 id whatever the view order of the bundle", () => {
  const two = sheet(DI_TWO_DIAGRAMS_XML), b = clone(two.bundle);
  b.views = { Diag_z: b.views.Diag_z, Diag_a: b.views.Diag_a }; expect(Object.keys(b.views)).toStrictEqual(["Diag_z", "Diag_a"]);
  const out = writeBpmnDiXml(b, { crypto }); assert(out.ok);
  expect(out.xml.match(/<bpmndi:BPMNDiagram id="[^"]+"/g)).toStrictEqual(['<bpmndi:BPMNDiagram id="Diag_a"', '<bpmndi:BPMNDiagram id="Diag_z"']);
  expect(out.xml).toContain('<bpmndi:BPMNShape id="Shape_a" bpmnElement="Task_1">\n        <dc:Bounds x="3" y="4" width="10" height="6" />');
});

it("refuses a view without a DI inverse and any layout field XML cannot carry", () => {
  const b = clone(sheet(DI_MINIMAL_XML).bundle); delete b.views.Diag_M.layout.presentation.bpmnDi;
  refused(writeBpmnDiXml(b, { crypto }), "missing-inverse");
  const cam = clone(sheet(DI_MINIMAL_XML).bundle); cam.views.Diag_M.layout.presentation.camera.x = 5;
  refused(writeBpmnDiXml(cam, { crypto }), "missing-inverse");
});

it("refuses dangling DI ids and dangling plane, shape and edge references", () => {
  const order = clone(sheet(DI_MINIMAL_XML).bundle); order.views.Diag_M.layout.presentation.bpmnDi.elementOrder.push("Ghost");
  refused(writeBpmnDiXml(order, { crypto }), "dangling-id");
  const plane = clone(sheet(DI_MINIMAL_XML).bundle); plane.views.Diag_M.layout.presentation.bpmnDi.planeElement = "entity:Ghost";
  refused(writeBpmnDiXml(plane, { crypto }), "dangling-id");
  const shape = clone(sheet(DI_MINIMAL_XML).bundle); shape.views.Diag_M.view.entityOccurrences.Shape_T.entity = "entity:Ghost";
  refused(writeBpmnDiXml(shape, { crypto }), "dangling-id");
  const edge = clone(sheet(DI_MINIMAL_XML).bundle); edge.views.Diag_M.view.relationOccurrences.Edge_F.relation = "relation:Ghost";
  refused(writeBpmnDiXml(edge, { crypto }), "dangling-id");
  const noOcc = clone(sheet(DI_MINIMAL_XML).bundle); delete noOcc.views.Diag_M.view.entityOccurrences.Shape_T;
  refused(writeBpmnDiXml(noOcc, { crypto }), "dangling-id");
  const noRocc = clone(sheet(DI_MINIMAL_XML).bundle); delete noRocc.views.Diag_M.view.relationOccurrences.Edge_F;
  refused(writeBpmnDiXml(noRocc, { crypto }), "dangling-id");
  const noDi = clone(sheet(DI_MINIMAL_XML).bundle); delete noDi.views.Diag_M.layout.entities.Shape_T.bpmnDi;
  refused(writeBpmnDiXml(noDi, { crypto }), "dangling-id");
});

it("propagates sheet, semantic and re-import refusals and closes host throws", () => {
  refused(writeBpmnDiSheet({ name: "BPMN", rows: sheet(DI_MINIMAL_XML).rows.slice(0, 1) }, { crypto }), "sheet-marker-missing");
  refused(writeBpmnDiSheet({ name: "BPMN", get rows(): string[][] { throw new LinkedRefusal("invalid_input"); } }, { crypto }), "invalid-sheet-import-v2");
  const doc = clone(sheet(DI_MINIMAL_XML).bundle); doc.document.entities = {};
  refused(writeBpmnDiXml(doc, { crypto }), "invalid-document");
  const box = clone(sheet(DI_MINIMAL_XML).bundle); box.views.Diag_M.layout.entities.Shape_T.box.width = 0;
  refused(writeBpmnDiXml(box, { crypto }), "invalid-bounds");
  const hostile = { get document(): never { throw new Proxy({}, { getPrototypeOf() { throw new Error("trap"); } }); } };
  refused(writeBpmnDiXml(hostile as never, { crypto }), "internal-error");
});
