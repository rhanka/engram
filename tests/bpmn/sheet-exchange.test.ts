// E5b RED: public BPMN <-> 0.2.0 Sheet exchange — exact P(X) = P(E(I(X))), byte-for-byte fixed point
// E(I(E(I(X)))) = E(I(X)), z,a -> a,z ordering, same-graph & distinct-root comparisons, split/linked tabs, no-DI parity.
import { createHash } from "node:crypto";
import { assert, expect, it } from "vitest";
import { exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet, projectBpmnXml } from "../../src/bpmn-profile/index.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import type { SheetTab } from "../../src/sheet-ontology/types.js";
import { DI_MINIMAL_XML, DI_PROCESS_XML, DI_TWO_DIAGRAMS_XML } from "./di-xml-fixture.js";
import { bytes, XML } from "./xml-fixture.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const NO_DI_ROWS_SHA = "3859c9a412abb8094e5039e14b1e73f67b8727dc20361f9bcc6b929eab444b83";
const NO_DI_BUNDLE_SHA = "83f7a098ea63e00370c9a1d7d29e1454a4e3a93c012423307b133863ff014b84";
const NO_DI_XML_SHA = "2cfd2dfbfe24d2cb3b67d2461377cc1c593e1ad0bad90dd1cc1e6fcdf1e4d414";

/** Synthetic distinct-root topology comparison in one Definitions: two processes + two diagrams in z,a order. */
const DI_DISTINCT_ROOTS_XML = DI_MINIMAL_XML
  .replace("</bpmn:process>", `</bpmn:process>
  <bpmn:process id="Process_2" isExecutable="false">
    <bpmn:startEvent id="Start_2" parallelMultiple="false" isInterrupting="true"><bpmn:outgoing>Flow_2</bpmn:outgoing></bpmn:startEvent>
    <bpmn:endEvent id="End_2"><bpmn:incoming>Flow_2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Start_2" targetRef="End_2"/>
  </bpmn:process>`)
  .replace("</bpmndi:BPMNDiagram>", `</bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="Diag_B"><bpmndi:BPMNPlane id="Plane_B" bpmnElement="Process_2">
    <bpmndi:BPMNShape id="Shape_S2" bpmnElement="Start_2"><dc:Bounds x="10" y="10" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Shape_E2" bpmnElement="End_2"><dc:Bounds x="100" y="10" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="Edge_F2" bpmnElement="Flow_2"><di:waypoint x="46" y="28"/><di:waypoint x="100" y="28"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`);

/** Split one 0.2.0 Sheet row table into a semantic source tab + one linked view tab per viewId. */
function splitLinkedTabs(rows: string[][], sourceName = "Semantic"): SheetTab[] {
  const head = rows[0]!, marker = rows[1]!, viewIds = rows.filter(r => r[0] === "view" && r[1]!.startsWith("view:")).map(r => r[1]!.slice(5));
  const semTab: SheetTab = { name: sourceName, rows: [head, ...rows.slice(1).filter(r => r[0] !== "view")] };
  const linked = viewIds.map(id => {
    const viewRows = rows.slice(1).filter(r => r[0] === "view" && (r[1] === `view:${id}` || r[1]!.includes(`:${id}:`)));
    return { name: `View_${id}`, rows: [head, [marker[0]!, marker[1]!, `${marker[2]}\nsemanticSourceTab: ${sourceName}`, ...marker.slice(3)], ...viewRows] };
  });
  return [semTab, ...linked];
}

it.each([
  ["minimal DI", DI_MINIMAL_XML],
  ["process DI (lanes, gateway, subprocess, bent edges, labels)", DI_PROCESS_XML],
])("satisfies P(X) = P(E(I(X))) and byte-for-byte fixed point E(I(E(I(X)))) = E(I(X)) on %s", (_, xml) => {
  const p0 = projectBpmnXml(bytes(xml)); assert(p0.ok);
  const first = importBpmnSheet(bytes(xml), { crypto }); assert(first.ok);
  const out1 = exportBpmnSheet(first.bundle, { crypto }); assert(out1.ok);
  const outTab = exportBpmnSheet({ name: "BPMN", rows: first.rows }, { crypto }); assert(outTab.ok);
  expect(outTab.xml).toBe(out1.xml);
  const p1 = projectBpmnXml(bytes(out1.xml)); assert(p1.ok);
  expect(p1.projection).toStrictEqual(p0.projection);
  const second = importBpmnSheet(bytes(out1.xml), { crypto }); assert(second.ok);
  expect(second.rows).toStrictEqual(first.rows);
  const out2 = exportBpmnSheet(second.bundle, { crypto }); assert(out2.ok);
  expect(out2.xml).toBe(out1.xml);
  const exchanged = exchangeBpmnSheet(bytes(xml), { crypto }); assert(exchanged.ok);
  expect(exchanged.xml).toBe(out1.xml);
  expect(exchanged.rows).toStrictEqual(first.rows);
  expect(exchanged.projection).toStrictEqual(p0.projection);
  const again = exchangeBpmnSheet(bytes(exchanged.xml), { crypto }); assert(again.ok);
  expect(again.xml).toBe(exchanged.xml);
  expect(again.rows).toStrictEqual(exchanged.rows);
});

it("keeps DI-free import, export and exchange byte-identical to the 0.33.0 semantic path", () => {
  const imp = importBpmnSheet(bytes(XML), { crypto }); assert(imp.ok);
  expect(sha(JSON.stringify(imp.rows))).toBe(NO_DI_ROWS_SHA);
  expect(sha(canonicalBytes(imp.bundle))).toBe(NO_DI_BUNDLE_SHA);
  const tab: SheetTab = { name: "BPMN", rows: imp.rows };
  for (const out of [exportBpmnSheet(imp.bundle, { crypto }), exportBpmnSheet(tab, { crypto }), exportBpmnSheet([tab], { crypto })]) {
    assert(out.ok);
    expect(sha(out.xml)).toBe(NO_DI_XML_SHA);
    expect(out.xml).not.toContain("bpmndi");
  }
  const ex = exchangeBpmnSheet(bytes(XML), { crypto }); assert(ex.ok);
  expect(sha(ex.xml)).toBe(NO_DI_XML_SHA);
  expect(sha(JSON.stringify(ex.rows))).toBe(NO_DI_ROWS_SHA);
  expect(ex.projection.views).toStrictEqual([]);
});

it("sorts z,a diagrams to a,z in P(X) and XML on same-graph layout and distinct-root topology comparisons", () => {
  const same = exchangeBpmnSheet(bytes(DI_TWO_DIAGRAMS_XML), { crypto }); assert(same.ok);
  expect(same.projection.views.map(v => v.viewId)).toStrictEqual(["Diag_a", "Diag_z"]);
  expect(same.xml.match(/<bpmndi:BPMNDiagram id="[^"]+"/g)).toStrictEqual(['<bpmndi:BPMNDiagram id="Diag_a"', '<bpmndi:BPMNDiagram id="Diag_z"']);
  const pSame = projectBpmnXml(bytes(same.xml)); assert(pSame.ok);
  expect(pSame.projection).toStrictEqual(same.projection);

  const distinct = exchangeBpmnSheet(bytes(DI_DISTINCT_ROOTS_XML), { crypto }); assert(distinct.ok);
  expect(distinct.projection.views.map(v => v.viewId)).toStrictEqual(["Diag_B", "Diag_M"]);
  expect(distinct.projection.views.map(v => v.bpmnDi.planeElement)).toStrictEqual(["entity:Process_2", "entity:Process_1"]);
  expect(distinct.xml.match(/<bpmndi:BPMNDiagram id="[^"]+"/g)).toStrictEqual(['<bpmndi:BPMNDiagram id="Diag_B"', '<bpmndi:BPMNDiagram id="Diag_M"']);
  const distinctAgain = exchangeBpmnSheet(bytes(distinct.xml), { crypto }); assert(distinctAgain.ok);
  expect(distinctAgain.xml).toBe(distinct.xml);
});

it("exports split/linked Sheet tabs byte-identically to the single-tab result regardless of tab order", () => {
  for (const xml of [DI_PROCESS_XML, DI_TWO_DIAGRAMS_XML, DI_DISTINCT_ROOTS_XML]) {
    const single = exchangeBpmnSheet(bytes(xml), { crypto }); assert(single.ok);
    const tabs = splitLinkedTabs(single.rows);
    expect(tabs.length).toBeGreaterThanOrEqual(2);
    const forward = exportBpmnSheet(tabs, { crypto }); assert(forward.ok);
    const reversed = exportBpmnSheet([...tabs].reverse(), { crypto }); assert(reversed.ok);
    expect(forward.xml).toBe(single.xml);
    expect(reversed.xml).toBe(single.xml);
    const exSplit = exchangeBpmnSheet(tabs, { crypto }); assert(exSplit.ok);
    expect(exSplit.xml).toBe(single.xml);
    expect(exSplit.rows).toStrictEqual(single.rows);
    expect(exSplit.projection).toStrictEqual(single.projection);
  }
});

it("merges mixed flat+linked tabs and disjoint flat tabs of one Definitions identically to single-tab", () => {
  const two = exchangeBpmnSheet(bytes(DI_TWO_DIAGRAMS_XML), { crypto }); assert(two.ok);
  const [sem, viewA, viewZ] = splitLinkedTabs(two.rows);
  const flatZ: SheetTab = { name: "FlatZ", rows: [...sem!.rows, ...viewZ!.rows.slice(2)] };
  const linkedA: SheetTab = { name: "LinkedA", rows: [viewA!.rows[0]!, [viewA!.rows[1]![0]!, viewA!.rows[1]![1]!, viewA!.rows[1]![2]!.replace("Semantic", "FlatZ")], ...viewA!.rows.slice(2)] };
  const mixed = exportBpmnSheet([linkedA, flatZ], { crypto }); assert(mixed.ok);
  expect(mixed.xml).toBe(two.xml);
  const flatA: SheetTab = { name: "FlatA", rows: [...sem!.rows, ...viewA!.rows.slice(2)] };
  const twoFlat = exportBpmnSheet([flatZ, flatA], { crypto }); assert(twoFlat.ok);
  expect(twoFlat.xml).toBe(two.xml);
});
