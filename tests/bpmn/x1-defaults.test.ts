// X1 — opt-in completion of the pinned bpmn@2 defaults (semver note r2 §3 "BPMN (§6)"), synthetic fixtures only.
import { expect, it } from "vitest";
import { exportSemanticSheet, importSemanticSheet, SemanticSheetRefusal } from "../../src/bpmn-profile/semantic-sheet.js";
import { readBpmnXml } from "../../src/bpmn-profile/xml-read.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { EXPLICIT, SPARSE } from "./x1-fixture.js";
import { bytes, outcome } from "./xml-fixture.js";
const complete = { completeDefaults: true } as const;
const XPATH = "http://www.w3.org/1999/XPath", XSD = "http://www.w3.org/2001/XMLSchema";
/** The literal tree of EXPLICIT, written independently of the reader. */
const TREE = { $type: "bpmn:Definitions", id: "Definitions_9", targetNamespace: "urn:engram:x1", expressionLanguage: XPATH, typeLanguage: XSD,
  rootElements: [{ $type: "bpmn:Process", id: "Process_9", isExecutable: false, flowElements: [
    { $type: "bpmn:StartEvent", id: "Start_9", isInterrupting: true, parallelMultiple: false, outgoing: ["Flow_9"] },
    { $type: "bpmn:Task", id: "Task_9", isForCompensation: false, startQuantity: 1, completionQuantity: 1, incoming: ["Flow_9"] },
    { $type: "bpmn:SequenceFlow", id: "Flow_9", sourceRef: "Start_9", targetRef: "Task_9" }] }] };
/** The canonical explicit text the exporter writes for both documents. */
const CANONICAL = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_9" targetNamespace="urn:engram:x1" expressionLanguage="${XPATH}" typeLanguage="${XSD}">
  <bpmn:process id="Process_9" isExecutable="false">
    <bpmn:startEvent id="Start_9" parallelMultiple="false" isInterrupting="true">
      <bpmn:outgoing>Flow_9</bpmn:outgoing>
    </bpmn:startEvent>
    <bpmn:task id="Task_9" isForCompensation="false" startQuantity="1" completionQuantity="1">
      <bpmn:incoming>Flow_9</bpmn:incoming>
    </bpmn:task>
    <bpmn:sequenceFlow id="Flow_9" sourceRef="Start_9" targetRef="Task_9" />
  </bpmn:process>
</bpmn:definitions>
`;
function accepted(xml: string, options = {}) { const r = importSemanticSheet(bytes(xml), { crypto, ...options }); if (!r.ok) throw r; return r; }

it("refuses omitted defaults without the option, naming the first one", () => {
  expect(readBpmnXml(bytes(SPARSE))).toEqual({ ok: false, code: "invalid-tree", rule: "N-1", path: "$.expressionLanguage", message: "default not explicit on Definitions.expressionLanguage" });
  const r = importSemanticSheet(bytes(SPARSE), { crypto });
  expect(r).toBeInstanceOf(SemanticSheetRefusal); expect(r).toBeInstanceOf(LinkedRefusal);
  expect(r).toMatchObject({ ok: false, code: "invalid_input", reason: "invalid-tree", rule: "N-1", path: "$.expressionLanguage", message: "default not explicit on Definitions.expressionLanguage" });
  expect(outcome(SPARSE, { completeDefaults: false })).toBe("invalid-tree:N-1");
});
it("fills every pinned default with the option, equal to the hand-written explicit tree", () => {
  expect(readBpmnXml(bytes(EXPLICIT))).toEqual({ ok: true, tree: TREE });
  expect(readBpmnXml(bytes(SPARSE), complete)).toEqual({ ok: true, tree: TREE });
  expect(readBpmnXml(bytes(EXPLICIT), complete)).toEqual({ ok: true, tree: TREE });
});
it("imports the sparse document as the rows of the explicit one and exports the canonical explicit form", () => {
  const sparse = accepted(SPARSE, complete), explicit = accepted(EXPLICIT);
  expect(sparse.rows).toEqual(explicit.rows);
  expect(sparse.rows.find(r => r[1] === "entity:Task_9")![2]).toBe("type: bpmn:Task\nattributes:\n  completionQuantity: {$kind: quantity, value: 1, unit: unit}\n  isForCompensation:\n    $kind: boolean\n    value: false\n  startQuantity: {$kind: quantity, value: 1, unit: unit}");
  expect(exportSemanticSheet(sparse.bundle.document, { crypto, ...complete })).toEqual({ ok: true, xml: CANONICAL });
  expect(exportSemanticSheet(explicit.bundle.document, { crypto })).toEqual({ ok: true, xml: CANONICAL });
});
it("keeps a present non-default value and still refuses an unknown attribute", () => {
  const two = SPARSE.replace('<bpmn:task id="Task_9"', '<bpmn:task id="Task_9" startQuantity="2"');
  const tree = readBpmnXml(bytes(two), complete), task = tree.ok && (tree.tree.rootElements as { flowElements: unknown[] }[])[0]!.flowElements[1];
  expect(task).toEqual({ $type: "bpmn:Task", id: "Task_9", startQuantity: 2, isForCompensation: false, completionQuantity: 1, incoming: ["Flow_9"] });
  const out = exportSemanticSheet(accepted(two, complete).bundle.document, { crypto });
  expect(out).toEqual({ ok: true, xml: CANONICAL.replace('startQuantity="1"', 'startQuantity="2"') });
  expect(outcome(SPARSE.replace('<bpmn:task id="Task_9"', '<bpmn:task id="Task_9" data-origin="x"'), complete)).toBe("invalid-tree:S-3");
});
it("descends into nested containment, such as a task documentation", () => {
  const xml = SPARSE.replace('<bpmn:task id="Task_9">', '<bpmn:task id="Task_9"><bpmn:documentation id="Doc_9">d</bpmn:documentation>');
  const tree = readBpmnXml(bytes(xml), complete), task = tree.ok && (tree.tree.rootElements as { flowElements: { documentation?: unknown }[] }[])[0]!.flowElements[1]!;
  expect(task && task.documentation).toEqual([{ $type: "bpmn:Documentation", id: "Doc_9", textFormat: "text/plain", text: "d" }]);
});
