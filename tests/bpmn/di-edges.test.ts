import { expect, it } from "vitest";
import { DiEdgeRefusal, readDiEdges } from "../../src/bpmn-profile/di-edges.js";
import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { indexSemanticTree, reconstructSemanticTree } from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { bytes, XML } from "./xml-fixture.js";
const xml = XML.replace("<bpmn:process ", '<bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="Process_1"/><bpmn:messageFlow id="M" sourceRef="Task_1" targetRef="B"/></bpmn:collaboration><bpmn:process ')
  .replace("<bpmn:incoming>Flow_1</bpmn:incoming>", "").replace('targetRef="Task_1"', 'targetRef="B"')
  .replace("</bpmn:task>", '</bpmn:task><bpmn:task id="B" isForCompensation="false" startQuantity="1" completionQuantity="1"><bpmn:incoming>Flow_1</bpmn:incoming></bpmn:task>');
const result = importSemanticSheet(bytes(xml), { crypto }); if (!result.ok) throw result;
const model = indexSemanticTree(reconstructSemanticTree(result.bundle.document));
const bounds = { x: -1.5, y: 0, width: 2, height: 4 }, label = { id: "L", bounds }, start = { x: 0.5, y: 2 }, bend = { x: 0, y: -3.25 }, end = { x: 8, y: 0 };
const a = { entity: "entity:Task_1", box: bounds, bpmnDi: { id: "S", label: { ...label, id: "SL" } } }, b = { entity: "entity:B", box: { ...bounds, x: 8 }, bpmnDi: { id: "T" } };
const edge = { relation: "relation:Flow_1", bpmnDi: { id: "E", label }, waypoints: [start, bend, end] }, message = { ...edge, relation: "relation:M", bpmnDi: { id: "F" } };
const view = { viewId: "D", layoutMode: "manual", shapes: [a, b], bpmnDi: { planeId: "P", planeElement: "entity:Process_1", elementOrder: ["S", "E", "T"] }, edges: [edge] };
const plane = (elementOrder: string[]) => ({ ...view.bpmnDi, elementOrder }), withEdge = (patch: object) => ({ ...view, edges: [{ ...edge, ...patch }] });
function bad(reason: DiEdgeRefusal["reason"], input: unknown) { const r = readDiEdges(model, input); expect(r).toBeInstanceOf(DiEdgeRefusal); expect(r).toMatchObject({ ok: false, code: "invalid_input", reason }); }
it("binds full bent paths in mixed order through a participant and preserves optional labels", () => {
  const first = { ...view, bpmnDi: { ...plane(["S", "F", "T", "E"]), planeElement: "entity:C" }, edges: [message, edge] };
  const second = { ...view, viewId: "D2", bpmnDi: { ...plane(["U", "V", "G"]), planeId: "P2" }, shapes: [{ ...a, bpmnDi: { id: "U" } }, { ...b, bpmnDi: { id: "V" } }], edges: [{ ...edge, bpmnDi: { id: "G", label: { bounds } } }] };
  const labelled = structuredClone(edge); labelled.bpmnDi.label.bounds.y = -0; labelled.waypoints[1]!.x = -0;
  const input = structuredClone([{ ...first, shapes: [b, a], edges: [labelled, message] }, second]);
  expect(readDiEdges(model, input)).toStrictEqual({ ok: true, views: [first, second] }); expect(readDiEdges(model, [])).toStrictEqual({ ok: true, views: [] }); });
it("requires both shapes on the same plane and a unique scoped M-A relation", () => {
  const other = { ...view, viewId: "D2", bpmnDi: { ...plane(["T"]), planeId: "P2" }, shapes: [b], edges: [] };
  bad("invalid-member", [{ ...view, shapes: [a], bpmnDi: plane(["S", "E"]) }, other]); bad("invalid-member", [{ ...view, shapes: [b], bpmnDi: plane(["E", "T"]) }]);
  for (const relation of ["entity:B", "Flow_1", "relation:0.Task_1", "relation:M"]) bad("invalid-member", [withEdge({ relation })]);
  bad("invalid-member", [{ ...view, edges: [edge, { ...edge, bpmnDi: { id: "F" } }], bpmnDi: plane(["S", "E", "T", "F"]) }]); });
it("checks direction, both terminal boxes and every segment", () => {
  const horizontal = { ...start, x: 3 }, vertical = { ...horizontal, y: 1 }; expect(readDiEdges(model, [withEdge({ waypoints: [start, horizontal, vertical, end] })])).toMatchObject({ ok: true });
  for (const waypoints of [undefined, [start], [end, start], [start, bend, bend, end], [start, { ...bend, z: 1 }, end], [start, { ...bend, x: Infinity }, end],
    ...[[-2, 2], [1, 2], [0, -1], [0, 5]].map(([x, y]) => [{ x, y }, end]), [start, bend]]) bad("invalid-route", [withEdge({ waypoints })]); });
it("reserves all DI and semantic IDs and validates the complete permutation", () => {
  const other = { ...view, viewId: "D2", bpmnDi: { ...plane(["L"]), planeId: "P2" }, shapes: [{ ...b, bpmnDi: { id: "L" } }], edges: [] };
  bad("invalid-id", [view, other]); bad("invalid-id", [{ ...view, edges: [edge, edge] }]);
  for (const id of ["Flow_1", "SL", "P", "D", "T", "E", true, "1bad", "x".repeat(257)]) bad("invalid-id", [withEdge({ bpmnDi: { id: "E", label: { id, bounds } } })]);
  for (const id of ["B", "1bad", true]) bad("invalid-id", [withEdge({ bpmnDi: { id } })]);
  for (const order of [["S", "T"], ["S", "E", "E", "T"], ["S", "E", "X"]]) bad("invalid-plane", [{ ...view, bpmnDi: plane(order) }]); });
it("rejects unsupported DI and malformed label bounds", () => {
  for (const patch of [{ sourceElement: "S" }, { label: null }, { label: { ...label, text: "x" } }, { label: [] }]) bad("invalid-edge", [withEdge({ bpmnDi: { id: "E", ...patch } })]);
  bad("invalid-bounds", [withEdge({ bpmnDi: { id: "E", label: {} } })]); for (const patch of [{ z: 1 }, { x: NaN }, { y: Infinity }, { width: Infinity }, { height: Infinity }, { width: 0 }, { height: -1 }])
    bad("invalid-bounds", [withEdge({ bpmnDi: { id: "E", label: { bounds: { ...bounds, ...patch } } } })]);
  for (const patch of [{ anchors: [] }, { labels: [] }, { bpmnDi: null }]) bad("invalid-edge", [withEdge(patch)]); });
it("closes malformed views, unsupported planes and throwing access", () => {
  for (const input of ["", [null], [{ ...view, edges: "" }], [{ ...view, layoutMode: "auto" }], [{ ...view, extra: 1 }]]) bad("invalid-view", input);
  for (const bpmnDi of [null, { ...view.bpmnDi, elementOrder: "SET" }, { ...view.bpmnDi, resolution: 1 }]) bad("invalid-plane", [{ ...view, bpmnDi }]);
  bad("internal-error", [withEdge({ bpmnDi: { get id() { throw null; } } })]); });
