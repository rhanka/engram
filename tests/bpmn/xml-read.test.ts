import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadBpmnDescriptor } from "../../src/bpmn-profile/descriptor.js";
import { BPMN_XML_NAMESPACE } from "../../src/bpmn-profile/nx.js";
import { BPMN_MODDLE_VENDOR_DIR } from "../../src/bpmn-profile/pins.js";
import { readBpmnXml, type BpmnXmlReadOptions } from "../../src/bpmn-profile/xml-read.js";
import { sha256Hex } from "../../src/ontology-guardian/canonical.js";
const XSI = "http://www.w3.org/2001/XMLSchema-instance", DI = "http://www.omg.org/spec/BPMN/20100524/DI";
const NS = `xmlns:bpmn="${BPMN_XML_NAMESPACE}" xmlns:xsi="${XSI}"`;
const TASK = `<bpmn:task id="Task_1" isForCompensation="false" startQuantity="1" completionQuantity="1"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:task>`;
const FLOW = `<bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_1"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" id="Condition_1">x &gt; 1</bpmn:conditionExpression></bpmn:sequenceFlow>`;
const XML = `<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions id="Definitions_1" targetNamespace="urn:engram:test" expressionLanguage="http://www.w3.org/1999/XPath" typeLanguage="http://www.w3.org/2001/XMLSchema" ${NS}><bpmn:process id="Process_1" isExecutable="false">${TASK}${FLOW}</bpmn:process></bpmn:definitions>`;
const EXPECTED = {
  $type: "bpmn:Definitions", id: "Definitions_1", targetNamespace: "urn:engram:test", expressionLanguage: "http://www.w3.org/1999/XPath", typeLanguage: "http://www.w3.org/2001/XMLSchema",
  rootElements: [{ $type: "bpmn:Process", id: "Process_1", isExecutable: false, flowElements: [
    { $type: "bpmn:Task", id: "Task_1", isForCompensation: false, startQuantity: 1, completionQuantity: 1, incoming: ["Flow_1"], outgoing: ["Flow_1"] },
    { $type: "bpmn:SequenceFlow", id: "Flow_1", sourceRef: "Task_1", targetRef: "Task_1", conditionExpression: { $type: "bpmn:FormalExpression", id: "Condition_1", body: "x > 1" } },
  ] }],
};
const descriptor = loadBpmnDescriptor(), text = readFileSync(join(BPMN_MODDLE_VENDOR_DIR, "resources/bpmn/json/bpmn.json"), "utf8");
const bytes = (xml: string): Uint8Array => new TextEncoder().encode(xml);
const outcome = (xml: string, options?: BpmnXmlReadOptions): string => { const r = readBpmnXml(bytes(xml), options);
  return r.ok ? "ok" : r.rule === undefined ? r.code : `${r.code}:${r.rule}`; };
it("reads a namespace-aware conditional flow into the normalized semantic tree", () => {
  const result = readBpmnXml(bytes(XML));
  expect(result.ok && result.tree).toEqual(EXPECTED);
  expect(result.ok && Object.hasOwn(result.tree, "$attrs")).toBe(false);
});
it.each([
  ["an alias declaration", XML.replaceAll("bpmn:", "b:").replace("xmlns:bpmn=", "xmlns:b="), "invalid-tree:S-3"],
  ["a foreign bpmn namespace", XML.replace(`xmlns:bpmn="${BPMN_XML_NAMESPACE}"`, 'xmlns:bpmn="urn:x"'), "unsupported-namespace"],
  ["DI", XML.replace("xmlns:xsi", `xmlns:bpmndi="${DI}" xmlns:xsi`).replace("</bpmn:definitions>", '<bpmndi:BPMNDiagram id="Diagram_1" /></bpmn:definitions>'), "unsupported-namespace"],
  ["a truncated document", "<bpmn:definitions", "malformed-xml"],
  ["a DOCTYPE entity", XML.replace("?>\n", '?>\n<!DOCTYPE bpmn:definitions [<!ENTITY xxe SYSTEM "file:///x">]>\n'), "external-entity"],
  ["an unknown element", XML.replace("<bpmn:task", "<bpmn:nope").replace("</bpmn:task>", "</bpmn:nope>"), "unsupported-element"],
  ["an unknown xsi:type", XML.replace('xsi:type="bpmn:tFormalExpression"', 'xsi:type="bpmn:tNope"'), "unsupported-element"],
  ["a foreign attribute", XML.replace('id="Task_1"', 'id="Task_1" data-origin="x"'), "invalid-tree:S-3"],
  ["a dangling sourceRef", XML.replace('sourceRef="Task_1"', 'sourceRef="Task_9"'), "invalid-tree:S-7"],
  ["an omitted default", XML.replace('isForCompensation="false" ', ""), "invalid-tree:N-1"],
  ["an omitted incoming list", XML.replace("<bpmn:incoming>Flow_1</bpmn:incoming>", ""), "invalid-tree:N-3"],
])("refuses %s", (label, xml, expected) => expect(outcome(xml)).toBe(expected));
it("pins the descriptor exactly and never falls back", () => {
  expect(outcome(XML, { descriptor, descriptorBytes: text, sha256Hex })).toBe("ok");
  expect(outcome(XML, { descriptor: { ...descriptor, uri: "urn:other" }, descriptorBytes: text, sha256Hex })).toBe("descriptor-mismatch");
  expect(outcome(XML, { descriptor, descriptorBytes: `${text} `, sha256Hex })).toBe("descriptor-digest-mismatch");
  expect(outcome(XML, { descriptor })).toBe("descriptor-digest-mismatch");
});
