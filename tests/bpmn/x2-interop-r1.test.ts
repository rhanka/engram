// X2 review r1 — bounded derived documentation keys under a long parent id, the second occurrence named for a DI id
// clash, and a malformed flag told apart from an inapplicable one. Synthetic mutations of the bpmn.io-shaped fixture.
import { expect, it } from "vitest";
import { BpmnExchangeRefusal, exchangeBpmnSheet, importBpmnSheet } from "../../src/bpmn-profile/sheet-exchange.js";
import { MAX_LOCAL_ID_UNITS, syntheticLocalId } from "../../src/sheet-ontology/bpmn-comparison/record-keys.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { BPMN_IO } from "./x2-fixture.js";
import { bytes } from "./xml-fixture.js";
const complete = { crypto, completeDefaults: true } as const;
function refused(xml: string, reason: BpmnExchangeRefusal["reason"], detail: Record<string, string>) {
  for (const r of [importBpmnSheet(bytes(xml), complete), exchangeBpmnSheet(bytes(xml), complete)]) {
    expect(r).toBeInstanceOf(BpmnExchangeRefusal); expect(r).toMatchObject({ ok: false, reason, ...detail });
  }
}
function exact(xml: string) {
  const first = exchangeBpmnSheet(bytes(xml), complete); if (!first.ok) throw first;
  const again = exchangeBpmnSheet(bytes(first.xml), { crypto }); if (!again.ok) throw again;
  expect([again.xml, again.rows]).toEqual([first.xml, first.rows]);
  for (const row of first.rows) expect(String(row[1]).length).toBeLessThanOrEqual(200);
  return first.rows.map(r => String(r[1]));
}
const T = "T".repeat(175), LONG = BPMN_IO.replaceAll('"Task_1"', `"${T}"`);
it("r1-1: id-less documentation under a 175-char parent gets bounded, distinct derived keys and round-trips", () => {
  const keys = exact(LONG).filter(k => /^entity:0\.-/.test(k));
  expect(keys).toHaveLength(2); expect(keys[0]).not.toBe(keys[1]);
  for (const k of keys) expect(k).toMatch(new RegExp(`^entity:0\\.-T+\\.[0-9a-f]{16}\\.documentation\\.[01]$`));
  expect(keys.map(k => k.length - "entity:".length)).toEqual([MAX_LOCAL_ID_UNITS, MAX_LOCAL_ID_UNITS]);
  const named = exact(LONG.replace("<bpmn:documentation>first", '<bpmn:documentation id="Doc_1">first').replace("<bpmn:documentation>second", '<bpmn:documentation id="Doc_2">second'));
  expect(named).toEqual(expect.arrayContaining(["entity:Doc_1", "entity:Doc_2"]));
});
it("r1-1: the bounded form keeps fitting keys, separates owners sharing a prefix, and no authored id can take it", () => {
  expect(syntheticLocalId("Task_1", "documentation", 0)).toBe("0.Task_1.documentation.0");
  const near = syntheticLocalId(`${T.slice(0, 174)}U`, "documentation", 0), mine = syntheticLocalId(T, "documentation", 0);
  expect(near).not.toBe(mine); expect([near.length, mine.length]).toEqual([MAX_LOCAL_ID_UNITS, MAX_LOCAL_ID_UNITS]);
  const authored = (id: string) => importBpmnSheet(bytes(LONG.replace("<bpmn:documentation>first", `<bpmn:documentation id="${id}">first`)), complete);
  for (const id of [mine, mine.slice(2)]) expect(authored(id)).toMatchObject({ ok: false, reason: "invalid-tree", rule: "S-5" });
});
const LABEL = '<bpmndi:BPMNLabel id="EdgeLabel"><dc:Bounds x="280" y="100" width="20" height="10" /></bpmndi:BPMNLabel>';
const withLabel = (id = "EdgeLabel") => BPMN_IO.replace("</bpmndi:BPMNEdge>", `${LABEL.replace("EdgeLabel", id)}</bpmndi:BPMNEdge>`);
const second = (diagram: string, shape: string) => `<bpmndi:BPMNDiagram id="${diagram}"><bpmndi:BPMNPlane id="BPMNPlane_2" bpmnElement="Process_1">`
  + `<bpmndi:BPMNShape id="${shape}" bpmnElement="Task_1"><dc:Bounds x="0" y="0" width="10" height="10" /></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
it.each([
  ["a later diagram's shape reuses an edge label id", withLabel().replace("</bpmn:definitions>", second("BPMNDiagram_2", "EdgeLabel")), "$.diagrams[1].plane.planeElement[0]"],
  ["a later diagram reuses an edge id", BPMN_IO.replace("</bpmn:definitions>", second("Flow_1_di", "Other_di")), "$.diagrams[1]"],
  ["an edge label reuses an earlier shape id", withLabel("Task_1_di"), "$.diagrams[0].plane.planeElement[2].label"],
] as const)("r1-2: invalid-id names the second occurrence when %s", (_, xml, path) => refused(xml, "invalid-id", { path }));
it("r1-2: a plane child reusing the preceding edge id is invalid-plane at that child", () => {
  const call = BPMN_IO.match(/ *<bpmndi:BPMNShape id="Call_1_di"[^\n]*\n/)![0];
  const xml = BPMN_IO.replace(call, "").replace("</bpmndi:BPMNEdge>\n", `</bpmndi:BPMNEdge>\n${call.replace("Call_1_di", "Flow_1_di")}`);
  refused(xml, "invalid-plane", { path: "$.diagrams[0].plane.planeElement[2]", message: "the element order lists each id once" });
});
it("r1-3: a malformed isExpanded is reported as such, apart from an inapplicable one", () => {
  refused(BPMN_IO.replace('isExpanded="false"', 'isExpanded="junk"'), "invalid-flag", { path: "$.diagrams[0].plane.planeElement[1]", message: "isExpanded is not a boolean" });
});
