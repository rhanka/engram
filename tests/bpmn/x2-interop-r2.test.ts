// X2 review r2 — one DI locator for XML and Sheet-tab inputs: the refusal names the element that carries the faulty
// value (a label, not its owner), a tab row is checked by the same DI validator, -0 is read as 0, and the plane index
// stays linear. Synthetic mutations of the bpmn.io-shaped fixture.
import { expect, it } from "vitest";
import { readDiEdges } from "../../src/bpmn-profile/di-edges.js";
import { readBpmnDiXml } from "../../src/bpmn-profile/di-xml-read.js";
import { BpmnExchangeRefusal, exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet, projectBpmnXml } from "../../src/bpmn-profile/sheet-exchange.js";
import { BPMN_XML_NAMESPACE } from "../../src/bpmn-profile/nx.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { BPMN_IO } from "./x2-fixture.js";
import { bytes } from "./xml-fixture.js";
const complete = { crypto, completeDefaults: true } as const;
const imported = importBpmnSheet(bytes(BPMN_IO), complete); if (!imported.ok) throw imported;
const CALL = "occ:13:BPMNDiagram_1:Call_1_di", FLOW = "rocc:13:BPMNDiagram_1:Flow_1_di", VIEW = "view:BPMNDiagram_1";
const label = (id: string, width = 20) => `<bpmndi:BPMNLabel id="${id}"><dc:Bounds x="280" y="100" width="${width}" height="10" /></bpmndi:BPMNLabel>`;
const yamlLabel = (id: string, width = 20) => `\n  label:\n    id: ${id}\n    bounds:\n      x: 280\n      y: 100\n      width: ${width}\n      height: 10`;
const xmlOf = { edgeLabel: (id: string, w?: number) => BPMN_IO.replace("</bpmndi:BPMNEdge>", `${label(id, w)}</bpmndi:BPMNEdge>`),
  callLabel: (id: string, l = label(id)) => BPMN_IO.replace("</bpmndi:BPMNShape>\n      <bpmndi:BPMNEdge", `${l}</bpmndi:BPMNShape>\n      <bpmndi:BPMNEdge`) };
const tabOf = (key: string, edit: (value: string) => string) => ({ name: "BPMN", rows: imported.rows.map(r => r[1] === key ? [r[0]!, r[1]!, edit(r[2]!)] : r) });
const rowPath = (key: string, sub = "") => `$.tabs["BPMN"].rows["${key}"]${sub}`;
function refusedXml(xml: string, reason: BpmnExchangeRefusal["reason"], path: string) {
  for (const r of [importBpmnSheet(bytes(xml), complete), exchangeBpmnSheet(bytes(xml), complete)]) expect(r).toMatchObject({ ok: false, reason, path });
}
function refusedTab(tab: { name: string; rows: string[][] }, reason: BpmnExchangeRefusal["reason"], path: string, message: string) {
  for (const r of [exportBpmnSheet(tab, { crypto }), exchangeBpmnSheet(tab, { crypto })]) {
    expect(r).toBeInstanceOf(BpmnExchangeRefusal); expect(r).toMatchObject({ ok: false, reason, path, message });
  }
}
const wp = (s: string) => s.replace("x: 260", "x: 0");
it.each([
  ["label id collision", "invalid-id", "the label id is not a free BPMN id", xmlOf.edgeLabel("Task_1"), "$.diagrams[0].plane.planeElement[2].label", FLOW, (v: string) => v + yamlLabel("Task_1"), ".label"],
  ["label own invalid id", "invalid-id", "the label id is not a free BPMN id", xmlOf.callLabel("9bad"), "$.diagrams[0].plane.planeElement[1].label", CALL, (v: string) => v + yamlLabel("9bad"), ".label"],
  ["shape flag junk", "invalid-flag", "isExpanded is not a boolean", BPMN_IO.replace('isExpanded="false"', 'isExpanded="junk"'), "$.diagrams[0].plane.planeElement[1]", CALL, (v: string) => v.replace("isExpanded: false", "isExpanded: junk"), ""],
  ["edge waypoint invalid", "invalid-route", "the first and last waypoints lie within the source and target bounds", BPMN_IO.replace('x="260"', 'x="0"'), "$.diagrams[0].plane.planeElement[2]", FLOW, wp, ""],
  // r3: the nested location of the faulty value survives (a label, its bounds, one waypoint, one element-order entry).
  ["label extra attribute", "invalid-shape", "a label carries id and bounds only", xmlOf.callLabel("L", label("L").replace('id="L"', 'id="L" labelStyle="S"')), "$.diagrams[0].plane.planeElement[1].label", CALL, (v: string) => v + yamlLabel("L").replace("id: L", "id: L\n    labelStyle: S"), ".label"],
  ["edge label zero bounds", "invalid-bounds", "label bounds are finite with a positive size", xmlOf.edgeLabel("EdgeLabel", 0), "$.diagrams[0].plane.planeElement[2].label.bounds", FLOW, (v: string) => v + yamlLabel("EdgeLabel", 0), ".label.bounds"],
  ["nonnumeric waypoint", "invalid-route", "a route has two or more distinct consecutive finite waypoints", BPMN_IO.replace('<di:waypoint x="320"', '<di:waypoint x="a"'), "$.diagrams[0].plane.planeElement[2].waypoint[1]", FLOW, (v: string) => v.replace("  - x: 320", "  - x: a"), ".waypoints[1]"],
  ["duplicate element-order entry", "invalid-plane", "the element order lists each id once", BPMN_IO.replace('id="Call_1_di"', 'id="Task_1_di"'), "$.diagrams[0].plane.planeElement[1]", VIEW, (v: string) => v.replace("[Task_1_di, Call_1_di,", "[Task_1_di, Task_1_di,"), ".plane.elementOrder[1]"],
] as const)("r2 table: %s names the same element from XML and from a tab", (_, reason, message, xml, path, key, edit, sub) => {
  refusedXml(xml, reason, path); refusedTab(tabOf(key, edit), reason, rowPath(key, sub), message);
});
it("r2: a second diagram's shape label points at the label", () => {
    const second = '<bpmndi:BPMNDiagram id="BPMNDiagram_2"><bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="Process_1"><bpmndi:BPMNShape id="Other_di" bpmnElement="Task_1">'
    + `<dc:Bounds x="0" y="0" width="10" height="10" />${label("Task_1")}</bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
  refusedXml(BPMN_IO.replace("</bpmn:definitions>", second), "invalid-id", "$.diagrams[1].plane.planeElement[0].label");
});
it("r2: a duplicate XML child is named at its own granularity", () => {
  refusedXml(BPMN_IO.replace("</bpmndi:BPMNEdge>", `${label("L1")}${label("L2")}</bpmndi:BPMNEdge>`), "layout-conflict", "$.diagrams[0].plane.planeElement[2].label");
  refusedXml(BPMN_IO.replace('height="80" /></bpmndi:BPMNShape>', 'height="80" /><dc:Bounds x="0" y="0" width="1" height="1" /></bpmndi:BPMNShape>'), "layout-conflict", "$.diagrams[0].plane.planeElement[0].bounds");
});
it("r2: resolution -0 is read as 0, so import, export and re-import project identically", () => {
  const xml = BPMN_IO.replace('name="Main"', 'name="Main" resolution="-0"'), p0 = projectBpmnXml(bytes(xml), complete); if (!p0.ok) throw p0;
  expect(Object.is(p0.projection.views[0]!.bpmnDi.resolution, 0)).toBe(true);
  const ex = exchangeBpmnSheet(bytes(xml), complete); if (!ex.ok) throw ex;
  const p1 = projectBpmnXml(bytes(ex.xml), complete); if (!p1.ok) throw p1; expect(p1.projection).toStrictEqual(p0.projection);
});
function medianDiEdgesMs(N: number): number {
  const ids = Array.from({ length: N }, (_, i) => `T${i}`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions xmlns:bpmn="${BPMN_XML_NAMESPACE}" id="Definitions_1" targetNamespace="urn:x"><bpmn:process id="Process_1" isExecutable="false">${ids.map(id => `<bpmn:task id="${id}"/>`).join("")}</bpmn:process></bpmn:definitions>`;
  const read = readBpmnDiXml(bytes(xml), complete); if (!read.ok) throw read;
  const view = { viewId: "D", layoutMode: "manual", edges: [], bpmnDi: { planeId: "P", planeElement: read.model.byId.get("Process_1")!.recordId, elementOrder: ids.map(id => `${id}_di`) },
    shapes: ids.map((id, i) => ({ entity: read.model.byId.get(id)!.recordId, box: { x: i, y: 0, width: 1, height: 1 }, bpmnDi: { id: `${id}_di` } })) };
  expect(readDiEdges(read.model, [view]).ok).toBe(true);
  const runs = [0, 1, 2, 3, 4].map(() => { const t = performance.now(); readDiEdges(read.model, [view]); return performance.now() - t; }).sort((a, b) => a - b);
  return runs[2];
}
it("r2: the DI plane index scales linearly (8,000 vs 2,000 shapes)", () => {
  // Machine-independent: a linear index grows ~4x for 4x the shapes; the quadratic r1 index grew ~16x.
  const small = medianDiEdgesMs(2000), large = medianDiEdgesMs(8000);
  expect(large / Math.max(small, 0.5)).toBeLessThan(9);
});
