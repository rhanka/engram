// D1 shared fixtures: the pinned descriptor, the reference document and the two probes every reader
// suite reuses, so each suite states only the mutations and the refusals it owns.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadBpmnDescriptor } from "../../src/bpmn-profile/descriptor.js";
import { BPMN_XML_NAMESPACE } from "../../src/bpmn-profile/nx.js";
import { BPMN_MODDLE_VENDOR_DIR } from "../../src/bpmn-profile/pins.js";
import { readBpmnXml, type BpmnXmlReadOptions } from "../../src/bpmn-profile/xml-read.js";
const XSI = "http://www.w3.org/2001/XMLSchema-instance";
export const DI = "http://www.omg.org/spec/BPMN/20100524/DI";
const NS = `xmlns:bpmn="${BPMN_XML_NAMESPACE}" xmlns:xsi="${XSI}"`;
const TASK = `<bpmn:task id="Task_1" isForCompensation="false" startQuantity="1" completionQuantity="1"><bpmn:incoming>Flow_1</bpmn:incoming><bpmn:outgoing>Flow_1</bpmn:outgoing></bpmn:task>`;
const FLOW = `<bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_1"><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" id="Condition_1">x &gt; 1</bpmn:conditionExpression></bpmn:sequenceFlow>`;
export const XML = `<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions id="Definitions_1" targetNamespace="urn:engram:test" expressionLanguage="http://www.w3.org/1999/XPath" typeLanguage="http://www.w3.org/2001/XMLSchema" ${NS}><bpmn:process id="Process_1" isExecutable="false">${TASK}${FLOW}</bpmn:process></bpmn:definitions>`;
export const descriptor = loadBpmnDescriptor();
export const descriptorText = readFileSync(join(BPMN_MODDLE_VENDOR_DIR, "resources/bpmn/json/bpmn.json"), "utf8");
export const bytes = (xml: string): Uint8Array => new TextEncoder().encode(xml);
export const outcome = (xml: string, options?: BpmnXmlReadOptions): string => { const r = readBpmnXml(bytes(xml), options);
  return r.ok ? "ok" : r.rule === undefined ? r.code : `${r.code}:${r.rule}`; };
