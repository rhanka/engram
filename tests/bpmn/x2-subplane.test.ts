// X2 sub-plane — a collapsed sub-process drawn on its own BPMNDiagram, in the shape bpmn-js v9+ writes (hand-made,
// synthetic): BPMN 2.0.2 §12.2.3.2 lets a plane reference a SubProcess (and its subtypes), not any other element.
// Also: the browser facade forwards completeDefaults to projectBpmnXml, as import and exchange do.
import { expect, it } from "vitest";
import { BpmnExchangeRefusal, exchangeBpmnSheet } from "../../src/bpmn-profile/sheet-exchange.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { createSheetOntologyBrowser } from "../../src/sheet-ontology-browser.js";
import { BPMN_IO } from "./x2-fixture.js";
import { bytes } from "./xml-fixture.js";
const complete = { crypto, completeDefaults: true } as const;
const SUB = BPMN_IO.replace('<bpmn:sequenceFlow id="Flow_1"', `<bpmn:subProcess id="Sub_1">
      <bpmn:startEvent id="Start_2"><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:startEvent>
      <bpmn:task id="Task_2"><bpmn:incoming>Flow_2</bpmn:incoming></bpmn:task>
      <bpmn:sequenceFlow id="Flow_2" sourceRef="Start_2" targetRef="Task_2" />
    </bpmn:subProcess>
    <bpmn:sequenceFlow id="Flow_1"`).replace('<bpmndi:BPMNEdge id="Flow_1_di"', `<bpmndi:BPMNShape id="Sub_1_di" bpmnElement="Sub_1" isExpanded="false"><dc:Bounds x="480" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di"`).replace("</bpmn:definitions>", `  <bpmndi:BPMNDiagram id="BPMNDiagram_2">
    <bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="Sub_1">
      <bpmndi:BPMNShape id="Start_2_di" bpmnElement="Start_2"><dc:Bounds x="180" y="160" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="270" y="138" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_2_di" bpmnElement="Flow_2"><di:waypoint x="216" y="178" /><di:waypoint x="270" y="178" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`);
function exact(xml: string) {
  const first = exchangeBpmnSheet(bytes(xml), complete); if (!first.ok) throw first;
  const again = exchangeBpmnSheet(bytes(first.xml), { crypto }); if (!again.ok) throw again;
  expect([again.xml, again.rows]).toEqual([first.xml, first.rows]); return first.xml;
}
const refusedPlane = (xml: string) => expect(exchangeBpmnSheet(bytes(xml), complete)).toMatchObject({ ok: false, reason: "invalid-plane", path: "$.diagrams[1].plane" });
it("7: a sub-process drill-down plane round-trips exactly, for SubProcess and its Transaction subtype", () => {
  const xml = exact(SUB); expect(xml).toContain('bpmnElement="Sub_1"'); expect(xml).toContain('bpmnElement="Task_2"');
  exact(SUB.replace("<bpmn:subProcess", "<bpmn:transaction").replace("</bpmn:subProcess>", "</bpmn:transaction>"));
});
it("7: a plane referencing a task or a call activity is still refused at the plane", () => {
  refusedPlane(SUB.replace('bpmnElement="Sub_1">', 'bpmnElement="Task_2">'));
  refusedPlane(SUB.replace('bpmnElement="Sub_1">', 'bpmnElement="Call_1">'));
});
it("7: a sub-process plane draws only what the sub-process contains", () => {
  const r = exchangeBpmnSheet(bytes(SUB.replace('id="Start_2_di" bpmnElement="Start_2"', 'id="Start_2_di" bpmnElement="Task_1"')), complete);
  expect(r).toBeInstanceOf(BpmnExchangeRefusal); expect(r).toMatchObject({ reason: "invalid-member" });
});
it("8: the browser projection takes completeDefaults; without it the default refusal is unchanged", () => {
  const api = createSheetOntologyBrowser(crypto);
  expect(api.projectBpmnXml(bytes(BPMN_IO), { completeDefaults: true }).ok).toBe(true);
  expect(api.projectBpmnXml(bytes(BPMN_IO))).toMatchObject({ ok: false, reason: "invalid-tree", rule: "N-1" });
});
