import { expect, it } from "vitest";
import { DiShapeRefusal, readDiShapes } from "../../src/bpmn-profile/di-shapes.js";
import { indexSemanticTree } from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { readBpmnXml } from "../../src/bpmn-profile/xml-read.js";
import { XML, bytes } from "./xml-fixture.js";

const parsed = readBpmnXml(bytes(XML)); if (!parsed.ok) throw parsed;
const model = indexSemanticTree(parsed.tree);
const box = { x: -0, y: -0, width: 1, height: 2 }, label = { id: "L", bounds: { ...box } };
const shape = { entity: "entity:Task_1", box, bpmnDi: { id: "S", label } };
const read = (patch = {}) => readDiShapes(model, [{ viewId: "D", layoutMode: "manual", shapes: [{ ...shape, ...patch }],
  bpmnDi: { planeId: "P", planeElement: "entity:Process_1", elementOrder: ["S"] } }]);

it.each([{ box: { ...box, width: 0 } }, { box: { ...box, height: 0 } }, { bpmnDi: { id: "S", label: { id: "L" } } }])(
  "requires positive shape dimensions and bounds on present labels (%j)", patch => {
    const result = read(patch); expect(result).toBeInstanceOf(DiShapeRefusal);
    expect(result).toMatchObject({ ok: false, code: "invalid_input", reason: "invalid-bounds" });
  });
it("normalizes both origins on fresh shape and label boxes", () => {
  const result = read(); if (!result.ok) throw result;
  const { box: area, bpmnDi } = result.views[0]!.shapes[0]!, clean = { x: 0, y: 0, width: 1, height: 2 };
  expect([area, bpmnDi.label]).toStrictEqual([clean, { id: "L", bounds: clean }]);
  expect(area).not.toBe(box); expect(bpmnDi.label).not.toBe(label); expect(bpmnDi.label!.bounds).not.toBe(label.bounds);
  expect([box.x, box.y, label.bounds.x, label.bounds.y]).toStrictEqual([-0, -0, -0, -0]);
});
