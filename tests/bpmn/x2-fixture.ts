// X2 synthetic fixture in the shape bpmn.io writes, hand-made: no pinned defaults, a documentation without id,
// a named BPMNDiagram and a collapsed call activity. Each test states only its own mutation.
import { BPMN_DI_ROOT_XMLNS, BPMN_XML_NAMESPACE } from "../../src/bpmn-profile/nx.js";
const NS = [`xmlns:bpmn="${BPMN_XML_NAMESPACE}"`, ...Object.entries(BPMN_DI_ROOT_XMLNS).map(([k, v]) => `${k}="${v}"`)].join(" ");
export const BPMN_IO = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1"><bpmn:documentation>first</bpmn:documentation><bpmn:documentation>second</bpmn:documentation><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:task>
    <bpmn:callActivity id="Call_1"><bpmn:incoming>Flow_1</bpmn:incoming></bpmn:callActivity>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Call_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1" name="Main">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1"><dc:Bounds x="160" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_1_di" bpmnElement="Call_1" isExpanded="false"><dc:Bounds x="320" y="80" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="Flow_1_di" bpmnElement="Flow_1"><di:waypoint x="260" y="120" /><di:waypoint x="320" y="120" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
