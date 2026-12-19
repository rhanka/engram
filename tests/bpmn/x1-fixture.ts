// X1 synthetic fixtures: one minimal process that omits every descriptor default it can carry, its explicit
// twin written by hand, and a definitions-level documentation that tDefinitions has no slot for.
import { BPMN_XML_NAMESPACE } from "../../src/bpmn-profile/nx.js";
import { XML } from "./xml-fixture.js";
const NS = `xmlns:bpmn="${BPMN_XML_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`;
const LANGS = 'expressionLanguage="http://www.w3.org/1999/XPath" typeLanguage="http://www.w3.org/2001/XMLSchema"';
const doc = (defs: string, start: string, task: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<bpmn:definitions id="Definitions_9" targetNamespace="urn:engram:x1"${defs} ${NS}>`
  + `<bpmn:process id="Process_9" isExecutable="false"><bpmn:startEvent id="Start_9"${start}><bpmn:outgoing>Flow_9</bpmn:outgoing></bpmn:startEvent>`
  + `<bpmn:task id="Task_9"${task}><bpmn:incoming>Flow_9</bpmn:incoming></bpmn:task>`
  + `<bpmn:sequenceFlow id="Flow_9" sourceRef="Start_9" targetRef="Task_9" /></bpmn:process></bpmn:definitions>`;
/** Every pinned default omitted: Definitions languages, StartEvent/CatchEvent flags and the three Activity attributes. */
export const SPARSE = doc("", "", "");
/** The same document with every default written out by hand. */
export const EXPLICIT = doc(` ${LANGS}`, ' isInterrupting="true" parallelMultiple="false"', ' isForCompensation="false" startQuantity="1" completionQuantity="1"');
/** The reference fixture with a bpmn:documentation directly under bpmn:definitions. */
export const DEFINITIONS_DOC = XML.replace("<bpmn:process", "<bpmn:documentation>x</bpmn:documentation><bpmn:process");
