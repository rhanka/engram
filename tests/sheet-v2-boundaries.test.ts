import { expect, it } from "vitest";
import { DiPaintRefusal } from "../src/bpmn-profile/di-paint.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";
import { exportDiagramToSheetRows, exportSheetTabsV2, importSheetTabsV2, validateSheetTabsV2 } from "../src/sheet-ontology/index.js";
import { multi } from "./helpers/sheet-v2.js";
import { diFixture } from "./helpers/sheet-v2-di.js";

it.each([{ views: {} }, null])("legacy export reports the missing document at the shape gate for %j", bundle => {
  const result = exportDiagramToSheetRows(bundle as never, {} as never);
  expect(result).toMatchObject({
    ok: false,
    diagnostics: [{
      code: "sheet-semantic-shape-invalid", nativeCode: "sheet-semantic-shape-invalid",
      subjectRef: "", path: "", row: 2, column: 2, severity: "error",
    }],
  });
});

class HostRefusal extends LinkedRefusal {}
for (const operation of [importSheetTabsV2, exportSheetTabsV2, validateSheetTabsV2]) {
  const throwingTab = (error: Error) => ({ name: "DI", get rows(): never { throw error; } });
  it.each([
    ["DI", new DiPaintRefusal("layout-conflict", "DI", "D", 12)],
    ["host", new HostRefusal("unavailable_data")],
  ] as const)(operation.name + " preserves the thrown %s refusal", (_, refusal) => {
    expect(operation([throwingTab(refusal)])).toBe(refusal);
  });
  it(operation.name + " closes unexpected exceptions", () => {
    expect(operation([throwingTab(new Error("unexpected"))])).toMatchObject({
      ok: false, code: "invalid_input", reason: "invalid-sheet-import-v2", tab: "", subjectRef: "", row: 0,
    });
  });
}

it.each([multi, diFixture().tab])("exports $name byte-identically on the second pass", tab => {
  const first = exportSheetTabsV2([tab]);
  if (!first.ok) throw first;
  const bytes = Buffer.from(JSON.stringify(first.tabs));
  const second = exportSheetTabsV2(first.tabs);
  if (!second.ok) throw second;
  expect(Buffer.from(JSON.stringify(second.tabs))).toEqual(bytes);
});

it("exports the complete BPMN XML and DI fixture as literal sheet rows", () => {
  const result = exportSheetTabsV2([diFixture().tab]);
  if (!result.ok) throw result;
  expect(result.tabs[0]!.rows).toEqual([
    ["type", "key", "value"],
    ["meta", "engram.diagram", "format: engram.sheet-diagram/0.2.0\ndocumentId: document:Definitions_1\nschemaVersion:\n  major: 1\n  minor: 1\nrevision: 0\nmetamodel: bpmn\nref: 2.0.0\ncontentDigest: c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547\nprofileRefs: [bpmn@2]"],
    ["entity", "entity:Condition_1", "type: bpmn:FormalExpression\nattributes:\n  body:\n    $kind: text\n    value: x > 1"],
    ["entity", "entity:Definitions_1", "type: bpmn:Definitions\nattributes:\n  expressionLanguage: http://www.w3.org/1999/XPath\n  targetNamespace: urn:engram:test\n  typeLanguage: http://www.w3.org/2001/XMLSchema"],
    ["entity", "entity:Process_1", "type: bpmn:Process\nattributes:\n  isExecutable: false"],
    ["entity", "entity:Task_1", "type: bpmn:Task\nattributes:\n  completionQuantity: {$kind: quantity, value: 1, unit: unit}\n  isForCompensation:\n    $kind: boolean\n    value: false\n  startQuantity: {$kind: quantity, value: 1, unit: unit}"],
    ["relation", "relation:0.Condition_1", "type: bpmn:SequenceFlow.conditionExpression\nparent: relation:Flow_1\nchild: entity:Condition_1\nattributes:\n  index: {value: 0, unit: unit}"],
    ["relation", "relation:0.Flow_1", "type: bpmn:Process.flowElements\nparent: entity:Process_1\nchild: relation:Flow_1\nattributes:\n  index: {value: 1, unit: unit}"],
    ["relation", "relation:0.Process_1", "type: bpmn:Definitions.rootElements\nparent: entity:Definitions_1\nchild: entity:Process_1\nattributes:\n  index: {value: 0, unit: unit}"],
    ["relation", "relation:0.Task_1", "type: bpmn:Process.flowElements\nparent: entity:Process_1\nchild: entity:Task_1\nattributes:\n  index: {value: 0, unit: unit}"],
    ["relation", "relation:Flow_1", "type: bpmn:SequenceFlow\nsource: entity:Task_1\ntarget: entity:Task_1\nattributes: {}"],
    ["view", "view:D", "presentation: {camera: {x: 0, y: 0, zoom: 1}, layoutMode: manual, bpmnDi: {planeId: P, planeElement: 'entity:Process_1', elementOrder: [S]}}"],
    ["view", "occ:1:D:o", "entity: entity:Task_1\ngeometry: {x: -2.5, y: 0, width: 10, height: 6}\nbpmnDi: {id: S}"],
  ]);
});
