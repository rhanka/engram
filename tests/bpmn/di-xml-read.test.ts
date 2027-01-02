import { assert, expect, it } from "vitest";
import { DiXmlRefusal, readBpmnDiXml } from "../../src/bpmn-profile/di-xml-read.js";
import { readBpmnXml } from "../../src/bpmn-profile/xml-read.js";
import { BPMN_PROFILE_ID_0_3_0 } from "../../src/bpmn-profile/pins-constants.js";
import { getTreeIndex } from "../../src/bpmn-profile/tree-index.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { DI_MINIMAL_XML, DI_PROCESS_XML, DI_TWO_DIAGRAMS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

function refused(result: unknown, reason: DiXmlRefusal["reason"]) {
  expect(result).toBeInstanceOf(DiXmlRefusal); expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason });
}

it("preserves the DI projection under the explicitly selected BPMN profile", () => {
  const input = bytes(DI_PROCESS_XML);
  const legacy = readBpmnDiXml(input);
  const options = { profileId: BPMN_PROFILE_ID_0_3_0 };
  const current = readBpmnDiXml(input, options);
  assert(legacy.ok && current.ok);
  expect(current.model.treeIndex).toBe(getTreeIndex(options));
  expect(current).toEqual({ ...legacy, model: { ...legacy.model, treeIndex: getTreeIndex(options) } });
});

it("splits BPMN DI XML into normalized semantic definitions and validated E2 view projections", () => {
  const result = readBpmnDiXml(bytes(DI_PROCESS_XML)); assert(result.ok);
  expect(result.model.definitions.id).toBe("Defs_E5a");
  expect(result.views).toStrictEqual([{
    viewId: "Diag_1", layoutMode: "manual",
    bpmnDi: { planeId: "Plane_1", planeElement: "entity:Proc_1", elementOrder: ["S_LaneA", "S_LaneB", "S_Start", "S_Task", "S_Gw", "S_Sub", "S_End", "E_F1", "E_F2", "E_F3", "E_F4", "E_F5"] },
    shapes: [
      { entity: "entity:Lane_A", box: { x: 0, y: 0, width: 760, height: 160 }, bpmnDi: { id: "S_LaneA", isHorizontal: true } },
      { entity: "entity:Lane_B", box: { x: 0, y: 160, width: 760, height: 160 }, bpmnDi: { id: "S_LaneB", isHorizontal: false } },
      { entity: "entity:Start_1", box: { x: 40, y: 60, width: 36, height: 36 }, bpmnDi: { id: "S_Start", label: { id: "Lbl_Start", bounds: { x: 38.5, y: 100.25, width: 40, height: 14 } } } },
      { entity: "entity:Task_1", box: { x: 140.5, y: 38.25, width: 100.125, height: 80 }, bpmnDi: { id: "S_Task" } },
      { entity: "entity:Gw_1", box: { x: 310, y: 53, width: 50, height: 50 }, bpmnDi: { id: "S_Gw", isMarkerVisible: true } },
      { entity: "entity:Sub_1", box: { x: 430, y: 190, width: 100, height: 80 }, bpmnDi: { id: "S_Sub", isExpanded: false } },
      { entity: "entity:End_1", box: { x: 620, y: 212, width: 36, height: 36 }, bpmnDi: { id: "S_End" } },
    ],
    edges: [
      { relation: "relation:F1", waypoints: [{ x: 76, y: 78 }, { x: 140.5, y: 78 }], bpmnDi: { id: "E_F1" } },
      { relation: "relation:F2", waypoints: [{ x: 240.625, y: 78 }, { x: 310, y: 78 }], bpmnDi: { id: "E_F2" } },
      { relation: "relation:F3", waypoints: [{ x: 335, y: 103 }, { x: 335, y: 230 }, { x: 430, y: 230 }], bpmnDi: { id: "E_F3", label: { id: "Lbl_F3", bounds: { x: 342, y: 160.5, width: 24, height: 14 } } } },
      { relation: "relation:F4", waypoints: [{ x: 360, y: 78 }, { x: 638, y: 78 }, { x: 638, y: 150 }, { x: 638, y: 212 }], bpmnDi: { id: "E_F4", label: { bounds: { x: 490, y: 60, width: 20, height: 14 } } } },
      { relation: "relation:F5", waypoints: [{ x: 530, y: 230 }, { x: 620, y: 230 }], bpmnDi: { id: "E_F5" } },
    ],
  }]);
});

it("keeps DI-free XML on the exact D1 path with zero views and normalizes -0 on DI bounds", () => {
  const plain = readBpmnDiXml(bytes(XML)), d1 = readBpmnXml(bytes(XML)); assert(plain.ok && d1.ok);
  expect(plain.views).toStrictEqual([]); expect(plain.tree).toMatchObject({ $type: "bpmn:Definitions", id: "Definitions_1" }); expect(plain.tree).toStrictEqual(d1.tree);
  const minimal = readBpmnDiXml(bytes(DI_MINIMAL_XML)); assert(minimal.ok);
  expect(minimal.views[0]!.shapes[0]!.box).toStrictEqual({ x: -2.5, y: 0, width: 10, height: 6 });
  const two = readBpmnDiXml(bytes(DI_TWO_DIAGRAMS_XML)); assert(two.ok);
  expect(two.views.map(v => v.viewId)).toStrictEqual(["Diag_z", "Diag_a"]);
});

it.each([
  ["malformed XML", "<bpmn:definitions", "malformed-xml"],
  ["DOCTYPE external entity", DI_MINIMAL_XML.replace("?>\n", '?>\n<!DOCTYPE bpmn:definitions [<!ENTITY x SYSTEM "file:///x">]>\n'), "external-entity"],
  ["wrong bpmndi namespace", DI_MINIMAL_XML.replace("http://www.omg.org/spec/BPMN/20100524/DI", "urn:bad-di"), "unsupported-namespace"],
  ["BPMNDiagram under non-definitions root", `<?xml version="1.0" encoding="UTF-8"?><bpmn:process id="P" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"><bpmndi:BPMNDiagram id="D"/></bpmn:process>`, "unsupported-namespace"],
  ["wrong dc namespace", DI_MINIMAL_XML.replace("http://www.omg.org/spec/DD/20100524/DC", "urn:bad-dc"), "invalid-tree"],
  ["BPMNDiagram extra attribute", DI_MINIMAL_XML.replace('id="Diag_M"', 'id="Diag_M" zoom="96"'), "invalid-view"],
  ["BPMNDiagram z attribute", DI_MINIMAL_XML.replace('id="Diag_M"', 'id="Diag_M" z="1"'), "invalid-view"],
  ["BPMNDiagram foreign ns attribute", DI_MINIMAL_XML.replace('id="Diag_M"', 'id="Diag_M" xmlns:x="urn:x"'), "invalid-view"],
  ["BPMNDiagram text content", DI_MINIMAL_XML.replace('<bpmndi:BPMNPlane', 'stray<bpmndi:BPMNPlane'), "invalid-view"],
  ["BPMNLabelStyle child", DI_MINIMAL_XML.replace("</bpmndi:BPMNDiagram>", '<bpmndi:BPMNLabelStyle id="LS_1"/></bpmndi:BPMNDiagram>'), "invalid-view"],
  ["BPMNDiagram foreign extension", DI_MINIMAL_XML.replace("</bpmndi:BPMNDiagram>", '<di:extension/></bpmndi:BPMNDiagram>'), "invalid-view"],
  ["BPMNDiagram without plane", DI_MINIMAL_XML.replace(/<bpmndi:BPMNPlane[\s\S]*<\/bpmndi:BPMNPlane>/, ""), "invalid-plane"],
  ["BPMNDiagram with two planes", DI_MINIMAL_XML.replace("</bpmndi:BPMNDiagram>", '<bpmndi:BPMNPlane id="Plane_2" bpmnElement="Process_1"/></bpmndi:BPMNDiagram>'), "layout-conflict"],
  ["BPMNPlane extra attribute", DI_MINIMAL_XML.replace('id="Plane_M"', 'id="Plane_M" z="1"'), "invalid-plane"],
  ["BPMNPlane text content", DI_MINIMAL_XML.replace("<bpmndi:BPMNShape", "stray<bpmndi:BPMNShape"), "invalid-plane"],
  ["BPMNPlane foreign child", DI_MINIMAL_XML.replace("</bpmndi:BPMNPlane>", "<di:extension/></bpmndi:BPMNPlane>"), "invalid-plane"],
  ["BPMNPlane dangling bpmnElement", DI_MINIMAL_XML.replace('bpmnElement="Process_1"', 'bpmnElement="Missing"'), "invalid-plane"],
  ["BPMNPlane missing bpmnElement", DI_MINIMAL_XML.replace(' bpmnElement="Process_1"', ""), "invalid-plane"],
  ["BPMNShape extra attribute z", DI_MINIMAL_XML.replace('id="Shape_T"', 'id="Shape_T" z="1"'), "invalid-shape"],
  ["BPMNShape unsupported isMessageVisible", DI_MINIMAL_XML.replace('id="Shape_T"', 'id="Shape_T" isMessageVisible="true"'), "invalid-shape"],
  ["BPMNShape foreign child", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", "<di:extension/></bpmndi:BPMNShape>"), "invalid-shape"],
  ["BPMNShape text content", DI_MINIMAL_XML.replace("<dc:Bounds", "stray<dc:Bounds"), "invalid-shape"],
  ["BPMNShape missing bounds", DI_MINIMAL_XML.replace(/<dc:Bounds[^/]*\/>/, ""), "invalid-bounds"],
  ["BPMNShape duplicate bounds", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", '<dc:Bounds x="0" y="0" width="5" height="5"/></bpmndi:BPMNShape>'), "layout-conflict"],
  ["BPMNShape duplicate label", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", '<bpmndi:BPMNLabel><dc:Bounds x="0" y="0" width="5" height="5"/></bpmndi:BPMNLabel><bpmndi:BPMNLabel><dc:Bounds x="1" y="1" width="5" height="5"/></bpmndi:BPMNLabel></bpmndi:BPMNShape>'), "layout-conflict"],
  ["BPMNShape dangling bpmnElement", DI_MINIMAL_XML.replace('bpmnElement="Task_1"', 'bpmnElement="Missing"'), "invalid-member"],
  ["BPMNShape missing bpmnElement", DI_MINIMAL_XML.replace(' bpmnElement="Task_1"', ""), "invalid-member"],
  ["BPMNShape invalid flag literal", DI_PROCESS_XML.replace('isHorizontal="true"', 'isHorizontal="yes"'), "invalid-flag"],
  ["BPMNShape wrong flag domain", DI_MINIMAL_XML.replace('id="Shape_T"', 'id="Shape_T" isMarkerVisible="true"'), "invalid-flag"],
  ["BPMNShape labelStyle attr", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", '<bpmndi:BPMNLabel labelStyle="LS"><dc:Bounds x="0" y="0" width="5" height="5"/></bpmndi:BPMNLabel></bpmndi:BPMNShape>'), "invalid-shape"],
  ["BPMNShape label foreign child", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", '<bpmndi:BPMNLabel><di:extension/></bpmndi:BPMNLabel></bpmndi:BPMNShape>'), "invalid-shape"],
  ["BPMNShape label missing bounds", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", '<bpmndi:BPMNLabel id="L1"/></bpmndi:BPMNShape>'), "invalid-bounds"],
  ["BPMNShape label duplicate bounds", DI_MINIMAL_XML.replace("</bpmndi:BPMNShape>", '<bpmndi:BPMNLabel><dc:Bounds x="0" y="0" width="5" height="5"/><dc:Bounds x="1" y="1" width="5" height="5"/></bpmndi:BPMNLabel></bpmndi:BPMNShape>'), "layout-conflict"],
  ["dc:Bounds z attribute", DI_MINIMAL_XML.replace('height="6"', 'height="6" z="0"'), "invalid-bounds"],
  ["dc:Bounds child element", DI_MINIMAL_XML.replace('height="6"/>', 'height="6"><di:extension/></dc:Bounds>'), "invalid-bounds"],
  ["dc:Bounds hex number", DI_MINIMAL_XML.replace('x="-2.5"', 'x="0x10"'), "invalid-bounds"],
  ["dc:Bounds non-positive width", DI_MINIMAL_XML.replace('width="10"', 'width="0"'), "invalid-bounds"],
  ["BPMNEdge sourceElement", DI_MINIMAL_XML.replace('id="Edge_F"', 'id="Edge_F" sourceElement="Shape_T"'), "invalid-edge"],
  ["BPMNEdge anchors attr", DI_MINIMAL_XML.replace('id="Edge_F"', 'id="Edge_F" anchors="north"'), "invalid-edge"],
  ["BPMNEdge foreign child", DI_MINIMAL_XML.replace("</bpmndi:BPMNEdge>", "<di:extension/></bpmndi:BPMNEdge>"), "invalid-edge"],
  ["BPMNEdge duplicate label", DI_MINIMAL_XML.replace("</bpmndi:BPMNEdge>", '<bpmndi:BPMNLabel><dc:Bounds x="0" y="0" width="5" height="5"/></bpmndi:BPMNLabel><bpmndi:BPMNLabel><dc:Bounds x="1" y="1" width="5" height="5"/></bpmndi:BPMNLabel></bpmndi:BPMNEdge>'), "layout-conflict"],
  ["BPMNEdge dangling bpmnElement", DI_MINIMAL_XML.replace('bpmnElement="Flow_1"', 'bpmnElement="Missing"'), "invalid-member"],
  ["BPMNEdge missing bpmnElement", DI_MINIMAL_XML.replace(' bpmnElement="Flow_1"', ""), "invalid-member"],
  ["BPMNEdge single waypoint", DI_MINIMAL_XML.replace('<di:waypoint x="2" y="-5"/><di:waypoint x="4" y="0"/>', ""), "invalid-route"],
  ["di:waypoint z attribute", DI_MINIMAL_XML.replace('x="2" y="-5"', 'x="2" y="-5" z="1"'), "invalid-route"],
  ["di:waypoint wrong xsi:type", DI_MINIMAL_XML.replace('x="2" y="-5"', 'xsi:type="dc:Bounds" x="2" y="-5"'), "invalid-route"],
  ["di:waypoint child element", DI_MINIMAL_XML.replace('x="2" y="-5"/>', 'x="2" y="-5"><di:extension/></di:waypoint>'), "invalid-route"],
  ["di:waypoint non-numeric coord", DI_MINIMAL_XML.replace('x="2" y="-5"', 'x="NaN" y="-5"'), "invalid-route"],
  ["duplicate DI id across diagrams", DI_TWO_DIAGRAMS_XML.replace('id="Shape_a"', 'id="Shape_z"'), "invalid-id"],
  ["DI id collides with semantic id", DI_MINIMAL_XML.replace('id="Shape_T"', 'id="Task_1"'), "invalid-id"],
])("refuses %s with a closed DiXmlRefusal", (_, xml, reason) => refused(readBpmnDiXml(bytes(xml)), reason as DiXmlRefusal["reason"]));

it("closes throwing options as internal-error without throwing", () => refused(readBpmnDiXml(bytes(DI_MINIMAL_XML), { get descriptor(): never { throw null; } }), "internal-error"));
