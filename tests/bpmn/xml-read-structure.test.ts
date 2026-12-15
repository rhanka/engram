import { expect, it } from "vitest";
import { XML, outcome } from "./xml-fixture.js";
it("refuses an attribute on a scalar slot element", () => {
  expect(outcome(XML.replace("<bpmn:incoming>", '<bpmn:incoming bogus="x">'))).toBe("malformed-element");
});
it("refuses a nested element in a scalar slot element", () => {
  const nested = "<bpmn:incoming><bpmn:documentation>x</bpmn:documentation></bpmn:incoming>";
  expect(outcome(XML.replace("<bpmn:incoming>Flow_1</bpmn:incoming>", nested))).toBe("malformed-element");
});
it("admits a reference whose existing target is assignable", () => {
  expect(outcome(XML.replace('id="Task_1"', 'id="Task_1" default="Flow_1"'))).toBe("ok");
});
it("refuses a duplicated containment slot", () => {
  const second = '<bpmn:conditionExpression id="Condition_2">y</bpmn:conditionExpression>';
  expect(outcome(XML.replace("</bpmn:sequenceFlow>", `${second}</bpmn:sequenceFlow>`))).toBe("duplicate-slot");
});
it("rf_ refuses an explicit body plus trailing text instead of overwriting it", () => {
  const xml = XML.replace(">x &gt; 1</bpmn:conditionExpression>", "><bpmn:body>a</bpmn:body>b</bpmn:conditionExpression>");
  expect(outcome(xml)).toBe("duplicate-slot");
});
it("refuses a duplicated scalar slot", () => {
  const note = '<bpmn:textAnnotation id="Note_1"><bpmn:text>a</bpmn:text><bpmn:text>b</bpmn:text></bpmn:textAnnotation>';
  expect(outcome(XML.replace("</bpmn:process>", `${note}</bpmn:process>`))).toBe("duplicate-slot");
});
