import { expect, it } from "vitest";
import { DiShapeRefusal, readDiShapes } from "../../src/bpmn-profile/di-shapes.js";
import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { indexSemanticTree, reconstructSemanticTree } from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { XML, bytes } from "./xml-fixture.js";
const xml = XML.replace("<bpmn:process ", '<bpmn:import namespace="urn:i" location="local" importType="urn:t"/><bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="Process_1"/><bpmn:participant id="BlackBox"/></bpmn:collaboration><bpmn:process ')
  .replace("</bpmn:process>", '<bpmn:laneSet id="Set"><bpmn:lane id="Lane"/></bpmn:laneSet><bpmn:exclusiveGateway id="Gw" gatewayDirection="Unspecified"/><bpmn:subProcess id="Sub" triggeredByEvent="false" isForCompensation="false" startQuantity="1" completionQuantity="1"/></bpmn:process><bpmn:process id="Other" isExecutable="false"/>');
const result = importSemanticSheet(bytes(xml), { crypto }); if (!result.ok) throw result;
const model = indexSemanticTree(reconstructSemanticTree(result.bundle.document));
const box = { x: -2.75, y: 0, width: 10.125, height: 0.5 }, label = { id: "L", bounds: box };
const shape = (id = "S", ref = "Task_1", flags = {}) => ({ entity: "entity:" + ref, box, bpmnDi: { id, ...flags } });
const view = (shapes = [shape()], root = "Process_1", viewId = "D") => ({ viewId, layoutMode: "manual", shapes,
  bpmnDi: { planeId: "Plane." + viewId, planeElement: "entity:" + root, elementOrder: shapes.map(s => s.bpmnDi.id) } });
function bad(reason: DiShapeRefusal["reason"], input: unknown, index = model) { const r = readDiShapes(index, input); expect(r).toBeInstanceOf(DiShapeRefusal); expect(r).toMatchObject({ ok: false, code: "invalid_input", reason }); }
it("binds qualified D2 records through participants, preserving presence, fractions and plane order", () => {
  const pool = shape("A", "Pool", { isHorizontal: false, label }), lane = shape("B", "Lane", { isHorizontal: true, label: { bounds: box } });
  const sub = shape("Z", "Sub", { isExpanded: false }), gw = shape("G", "Gw", { isMarkerVisible: true }), task = shape(), second = view([shape("T".repeat(256), "Task_1"), shape("U", "Sub", { isExpanded: true }), shape("V", "Gw", { isMarkerVisible: false })], "Process_1", "E");
  const first = view([sub, pool, gw, task, lane], "C"); expect(readDiShapes(model, [])).toStrictEqual({ ok: true, views: [] });
  expect(readDiShapes(model, structuredClone([{ ...first, shapes: [pool, lane, { ...task, box: { ...box, y: -0 } }, gw, sub] }, second]))).toStrictEqual({ ok: true, views: [first, second] }); });
it("reserves every semantic and DI id across views", () => {
  for (const id of ["1bad", "a".repeat(257), true, "Flow_1", "Definitions_1", "D", "Plane.D"]) bad("invalid-id", [view([shape(id as string)])]);
  bad("invalid-id", [view([shape("S", "Task_1", { label: { ...label, id: "S" } })])]); bad("invalid-id", [view(), view(undefined, "Process_1", "E")]);
  bad("invalid-id", [{ ...view(), viewId: "Task_1" }]); bad("invalid-id", [{ ...view(), bpmnDi: { ...view().bpmnDi, planeId: "D" } }]);
  bad("invalid-id", [], { ...model, nodes: [...model.nodes, model.definitions] }); });
it("limits planes and entity drawings to their own roots", () => {
  for (const root of ["Task_1", "Missing"]) bad("invalid-plane", [view([], root)]);
  for (const ref of ["Pool", "Other", "Missing", "Flow_1", "Definitions_1", "0.Definitions_1.imports.0"]) bad("invalid-member", [view([shape("S", ref)])]);
  for (const ref of ["Other", "Definitions_1"]) bad("invalid-member", [view([shape("S", ref)], "C")]); bad("invalid-member", [view([shape(), shape("T")])]); });
it("checks each flag's domain and type", () => {
  for (const [ref, flags] of [["Task_1", { isHorizontal: true }], ["Lane", { isHorizontal: 0 }], ["Lane", { isExpanded: false }], ["Sub", { isExpanded: "true" }], ["Lane", { isMarkerVisible: true }], ["Gw", { isMarkerVisible: "true" }]] as const)
    bad("invalid-flag", [view([shape("S", ref, flags)])]); });
it("requires closed finite boxes and positive dimensions, including labels", () => {
  for (const patch of [{ x: NaN }, { y: "0" }, { width: Infinity }, { height: Infinity }, { width: 0 }, { height: -1 }, { z: 0 }])
    bad("invalid-bounds", [view([{ ...shape(), box: { ...box, ...patch } as typeof box }])]);
  bad("invalid-bounds", [view([shape("S", "Lane", { label: {} })])]); });
it("rejects extra fields, malformed containers, bad order and throwing access", () => {
  const v = view(); for (const change of [{ resolution: 1 }, { elementOrder: [] }, { elementOrder: ["T"] }, { elementOrder: ["S", "S"] }, { elementOrder: "S" }])
    bad("invalid-plane", [{ ...v, bpmnDi: { ...v.bpmnDi, ...change } }]);
  bad("invalid-plane", [{ ...v, shapes: [shape(), shape("T", "Sub")], bpmnDi: { ...v.bpmnDi, elementOrder: ["S", "S"] } }]);
  for (const patch of [{ isMessageVisible: true }, { label: null }, { label: [] }, { label: true }, { label: { ...label, text: "" } }]) bad("invalid-shape", [view([shape("S", "Lane", patch)])]);
  for (const input of ["", [{ ...v, shapes: "" }], [{ ...v, layoutMode: "auto" }], [{ ...v, extra: 1 }]]) bad("invalid-view", input);
  bad("invalid-shape", [{ ...v, shapes: [{ ...shape(), z: 1 }] }]); bad("internal-error", [{ ...v, get shapes() { throw null; } }]); });
