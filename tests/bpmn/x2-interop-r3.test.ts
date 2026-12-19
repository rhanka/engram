// X2 review r3 — the DI locator names the tab and the second occurrence: a linked tab refusal resolves its own tab,
// and DI ids are claimed in plane (document) order for XML and tab inputs alike. Synthetic mutations of the fixture.
import { expect, it } from "vitest";
import { BpmnExchangeRefusal, exchangeBpmnSheet, exportBpmnSheet, importBpmnSheet } from "../../src/bpmn-profile/sheet-exchange.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { BPMN_IO } from "./x2-fixture.js";
import { bytes } from "./xml-fixture.js";
type Tab = { name: string; rows: string[][] };
const complete = { crypto, completeDefaults: true } as const, CALL = "occ:13:BPMNDiagram_1:Call_1_di", TASK = "occ:13:BPMNDiagram_1:Task_1_di";
const rowsOf = (xml: string) => { const r = importBpmnSheet(bytes(xml), complete); if (!r.ok) throw r; return r.rows; };
const edit = (rows: string[][], key: string, f: (v: string) => string) => rows.map(r => r[1] === key ? [r[0]!, r[1]!, f(r[2]!), ...r.slice(3)] : r);
function refused(input: Tab | Tab[] | Uint8Array, reason: BpmnExchangeRefusal["reason"], path: string, message?: string) {
  const runs = input instanceof Uint8Array ? [importBpmnSheet(input, complete), exchangeBpmnSheet(input, complete)] : [exportBpmnSheet(input, { crypto }), exchangeBpmnSheet(input, { crypto })];
  for (const r of runs) { expect(r).toBeInstanceOf(BpmnExchangeRefusal); expect(r).toMatchObject({ ok: false, reason, path, ...(message ? { message } : {}) }); }
}
it("r3: a DI refusal in a linked tab names the tab that carries the row", () => {
  const z = '<bpmndi:BPMNDiagram id="Z"><bpmndi:BPMNPlane id="Z_plane" bpmnElement="Process_1"><bpmndi:BPMNShape id="Z_task" bpmnElement="Task_1">'
    + '<dc:Bounds x="0" y="0" width="10" height="10" /></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>';
  const rows = rowsOf(BPMN_IO.replace("</bpmn:definitions>", z)), [head, marker] = rows as [string[], string[]];
  const linked = (name: string, id: string, all: string[][]) => ({ name, rows: [head, [marker[0]!, marker[1]!, `${marker[2]}\nsemanticSourceTab: Semantic`, ...marker.slice(3)],
    ...all.filter(r => r[0] === "view" && (r[1] === `view:${id}` || r[1]!.includes(`:${id}:`)))] });
  const split = (all: string[][]) => [{ name: "Semantic", rows: [head, ...all.slice(1).filter(r => r[0] !== "view")] }, linked("First", "BPMNDiagram_1", all), linked("Last", "Z", all)];
  expect(exportBpmnSheet(split(rows), { crypto }).ok).toBe(true);
  refused(split(edit(rows, CALL, v => v.replace("isExpanded: false", "isExpanded: junk"))), "invalid-flag", `$.tabs["First"].rows["${CALL}"]`, "isExpanded is not a boolean");
});
it("r3: a duplicate shape-label id names the second occurrence in plane order, from XML and from a tab", () => {
  const xmlLabel = '<bpmndi:BPMNLabel id="L"><dc:Bounds x="0" y="0" width="5" height="5" /></bpmndi:BPMNLabel>', yaml = "\n  label:\n    id: L\n    bounds:\n      x: 0\n      y: 0\n      width: 5\n      height: 5";
  const onTask = BPMN_IO.replace('height="80" /></bpmndi:BPMNShape>', `height="80" />${xmlLabel}</bpmndi:BPMNShape>`);
  const onCall = BPMN_IO.replace('height="80" /></bpmndi:BPMNShape>\n      <bpmndi:BPMNEdge', `height="80" />${xmlLabel}</bpmndi:BPMNShape>\n      <bpmndi:BPMNEdge`);
  rowsOf(onTask); rowsOf(onCall);
  refused(bytes(onCall.replace('height="80" /></bpmndi:BPMNShape>', `height="80" />${xmlLabel}</bpmndi:BPMNShape>`)), "invalid-id", "$.diagrams[0].plane.planeElement[1].label");
  const rows = edit(edit(rowsOf(BPMN_IO), TASK, v => v + yaml), CALL, v => v + yaml);
  refused({ name: "BPMN", rows }, "invalid-id", `$.tabs["BPMN"].rows["${CALL}"].label`, "the label id is not a free BPMN id");
});
