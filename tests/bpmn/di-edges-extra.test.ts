import { expect, it } from "vitest";
import { readDiEdges } from "../../src/bpmn-profile/di-edges.js";
import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { indexSemanticTree, reconstructSemanticTree } from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { bytes, XML } from "./xml-fixture.js";

const sheet = importSemanticSheet(bytes(XML), { crypto });
if (!sheet.ok) throw sheet;
const model = indexSemanticTree(reconstructSemanticTree(sheet.bundle.document));

function view(n: number) {
  const box = { x: 0, y: 0, width: 6, height: 4 };
  const bounds = { x: -0, y: -6, width: 3, height: 2 };
  const waypoints = [{ x: 1, y: -0 }, { x: 3, y: -3 }, { x: 5, y: 0 }];
  return {
    viewId: `D${n}`, layoutMode: "manual",
    bpmnDi: { planeId: `P${n}`, planeElement: "entity:Process_1", elementOrder: [`S${n}`, `E${n}`] },
    shapes: [{ entity: "entity:Task_1", box, bpmnDi: { id: `S${n}` } }],
    edges: [{ relation: "relation:Flow_1", waypoints, bpmnDi: { id: `E${n}`, label: { bounds } } }],
  };
}

it("normalises negative zero in label x and waypoint y and copies edge label bounds", () => {
  const input = view(1);
  const original = input.edges[0]!.bpmnDi.label.bounds;
  const result = readDiEdges(model, [input]);
  if (!result.ok) throw result;
  const edge = result.views[0]!.edges[0]!;
  expect(edge.bpmnDi.label!.bounds).not.toBe(original);
  expect(edge.bpmnDi.label!.bounds.x).toBe(0);
  expect(edge.waypoints[0]!.y).toBe(0);
  expect(original.x).toBe(-0);
});

it("draws the same relation once on each of two planes of the same process", () => {
  const result = readDiEdges(model, [view(1), view(2)]);
  if (!result.ok) throw result;
  expect(result.views).toMatchObject([
    { bpmnDi: { planeId: "P1" }, edges: [{ bpmnDi: { id: "E1" }, relation: "relation:Flow_1" }] },
    { bpmnDi: { planeId: "P2" }, edges: [{ bpmnDi: { id: "E2" }, relation: "relation:Flow_1" }] },
  ]);
});
