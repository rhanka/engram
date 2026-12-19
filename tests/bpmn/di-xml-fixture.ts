// E5a synthetic BPMN 2.0 DI fixtures: start/task/gateway/subprocess/end, two lanes,
// fractional bounds, bent 3+ waypoint routes, labels with and without id, and multi-diagram z/a order.
import { BPMN_DI_ROOT_XMLNS, BPMN_XML_NAMESPACE, XSI_XML_NAMESPACE } from "../../src/bpmn-profile/nx.js";
import { XML } from "./xml-fixture.js";

const DI_NS = `xmlns:bpmndi="${BPMN_DI_ROOT_XMLNS["xmlns:bpmndi"]}" xmlns:dc="${BPMN_DI_ROOT_XMLNS["xmlns:dc"]}" xmlns:di="${BPMN_DI_ROOT_XMLNS["xmlns:di"]}"`;
const ROOT_NS = `xmlns:bpmn="${BPMN_XML_NAMESPACE}" xmlns:xsi="${XSI_XML_NAMESPACE}" ${DI_NS}`;

export const DI_PROCESS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions id="Defs_E5a" targetNamespace="urn:engram:e5a" expressionLanguage="http://www.w3.org/1999/XPath" typeLanguage="http://www.w3.org/2001/XMLSchema" ${ROOT_NS}>
  <bpmn:process id="Proc_1" isExecutable="false">
    <bpmn:laneSet id="LS_1">
      <bpmn:lane id="Lane_A" name="Intake"><bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef><bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef><bpmn:flowNodeRef>Gw_1</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:lane id="Lane_B" name="Finish"><bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef><bpmn:flowNodeRef>End_1</bpmn:flowNodeRef></bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Begin" parallelMultiple="false" isInterrupting="true"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:task id="Task_1" name="Check" isForCompensation="false" startQuantity="1" completionQuantity="1"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing></bpmn:task>
    <bpmn:exclusiveGateway id="Gw_1" name="Ok?" gatewayDirection="Unspecified"><bpmn:incoming>F2</bpmn:incoming><bpmn:outgoing>F3</bpmn:outgoing><bpmn:outgoing>F4</bpmn:outgoing></bpmn:exclusiveGateway>
    <bpmn:subProcess id="Sub_1" name="Archive" triggeredByEvent="false" isForCompensation="false" startQuantity="1" completionQuantity="1"><bpmn:incoming>F3</bpmn:incoming><bpmn:outgoing>F5</bpmn:outgoing></bpmn:subProcess>
    <bpmn:endEvent id="End_1" name="Done"><bpmn:incoming>F4</bpmn:incoming><bpmn:incoming>F5</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="Start_1" targetRef="Task_1"/><bpmn:sequenceFlow id="F2" sourceRef="Task_1" targetRef="Gw_1"/>
    <bpmn:sequenceFlow id="F3" name="Yes" sourceRef="Gw_1" targetRef="Sub_1"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" id="Cond_1">x &gt; 1</bpmn:conditionExpression></bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="F4" name="No" sourceRef="Gw_1" targetRef="End_1"/><bpmn:sequenceFlow id="F5" sourceRef="Sub_1" targetRef="End_1"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diag_1"><bpmndi:BPMNPlane id="Plane_1" bpmnElement="Proc_1">
    <bpmndi:BPMNShape id="S_LaneA" bpmnElement="Lane_A" isHorizontal="true"><dc:Bounds x="0" y="0" width="760" height="160"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_LaneB" bpmnElement="Lane_B" isHorizontal="false"><dc:Bounds x="0" y="160" width="760" height="160"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_Start" bpmnElement="Start_1"><dc:Bounds x="40" y="60" width="36" height="36"/><bpmndi:BPMNLabel id="Lbl_Start"><dc:Bounds x="38.5" y="100.25" width="40" height="14"/></bpmndi:BPMNLabel></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_Task" bpmnElement="Task_1"><dc:Bounds x="140.5" y="38.25" width="100.125" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_Gw" bpmnElement="Gw_1" isMarkerVisible="true"><dc:Bounds x="310" y="53" width="50" height="50"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_Sub" bpmnElement="Sub_1" isExpanded="false"><dc:Bounds x="430" y="190" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="S_End" bpmnElement="End_1"><dc:Bounds x="620" y="212" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="E_F1" bpmnElement="F1"><di:waypoint xsi:type="dc:Point" x="76" y="78"/><di:waypoint x="140.5" y="78"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="E_F2" bpmnElement="F2"><di:waypoint x="240.625" y="78"/><di:waypoint x="310" y="78"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="E_F3" bpmnElement="F3"><di:waypoint x="335" y="103"/><di:waypoint x="335" y="230"/><di:waypoint x="430" y="230"/><bpmndi:BPMNLabel id="Lbl_F3"><dc:Bounds x="342" y="160.5" width="24" height="14"/></bpmndi:BPMNLabel></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="E_F4" bpmnElement="F4"><di:waypoint x="360" y="78"/><di:waypoint x="638" y="78"/><di:waypoint x="638" y="150"/><di:waypoint x="638" y="212"/><bpmndi:BPMNLabel><dc:Bounds x="490" y="60" width="20" height="14"/></bpmndi:BPMNLabel></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="E_F5" bpmnElement="F5"><di:waypoint x="530" y="230"/><di:waypoint x="620" y="230"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

export const DI_MINIMAL_XML = XML.replace("xmlns:xsi", `${DI_NS} xmlns:xsi`).replace("</bpmn:definitions>",
  `<bpmndi:BPMNDiagram id="Diag_M"><bpmndi:BPMNPlane id="Plane_M" bpmnElement="Process_1"><bpmndi:BPMNShape id="Shape_T" bpmnElement="Task_1"><dc:Bounds x="-2.5" y="-0" width="10" height="6"/></bpmndi:BPMNShape><bpmndi:BPMNEdge id="Edge_F" bpmnElement="Flow_1"><di:waypoint x="0" y="0"/><di:waypoint x="2" y="-5"/><di:waypoint x="4" y="0"/></bpmndi:BPMNEdge></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`);

export const DI_TWO_DIAGRAMS_XML = XML.replace("xmlns:xsi", `${DI_NS} xmlns:xsi`).replace("</bpmn:definitions>",
  `<bpmndi:BPMNDiagram id="Diag_z"><bpmndi:BPMNPlane id="Plane_z" bpmnElement="Process_1"><bpmndi:BPMNShape id="Shape_z" bpmnElement="Task_1"><dc:Bounds x="1" y="2" width="10" height="6"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`
  + `<bpmndi:BPMNDiagram id="Diag_a"><bpmndi:BPMNPlane id="Plane_a" bpmnElement="Process_1"><bpmndi:BPMNShape id="Shape_a" bpmnElement="Task_1"><dc:Bounds x="3" y="4" width="10" height="6"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`);
