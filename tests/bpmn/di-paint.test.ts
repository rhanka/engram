import { expect, it } from "vitest";
import { DiPaintRefusal, readDiPaint } from "../../src/bpmn-profile/di-paint.js";
import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { comparisonProfile } from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { liftSheetImportV2 } from "../../src/sheet-ontology/sheet-import-v2.js";
import { assembleViewBuckets } from "../../src/sheet-ontology/view-buckets.js";
import { XML, bytes } from "./xml-fixture.js";
const xml = XML.replace("<bpmn:process ", '<bpmn:collaboration id="C"><bpmn:participant id="Pool" processRef="Process_1"/></bpmn:collaboration><bpmn:process ').replace("<bpmn:task ", '<bpmn:task name="Check" ').replace("<bpmn:sequenceFlow ", '<bpmn:sequenceFlow name="Retry" ')
  .replace("</bpmn:process>", '<bpmn:laneSet id="Set"><bpmn:lane id="Lane"/></bpmn:laneSet><bpmn:subProcess id="Sub" triggeredByEvent="false" isForCompensation="false" startQuantity="1" completionQuantity="1"/></bpmn:process>');
const result = importSemanticSheet(bytes(xml), { crypto }); if (!result.ok) throw result;
const { document } = result.bundle, pin = comparisonProfile(), { metamodel, ref } = pin, format = "engram.sheet-diagram/0.2.0";
const geometry = { x: -2.5, y: 0, width: 10, height: 6 }, bounds = { x: 9, y: 5, width: 6, height: 2 }, label = { id: "Label", bounds };
const waypoints = [{ x: 0, y: 0 }, { x: 2, y: -5 }, { x: 4, y: 0 }], endpoints = [{ role: "source", occurrence: "o" }, { role: "target", occurrence: "o" }];
const bpmnDi = { planeId: "P", planeElement: "entity:C", elementOrder: ["S", "E", "L", "B"] }, presentation = { camera: { x: 3, y: 8, zoom: 2 }, layoutMode: "manual", bpmnDi };
const row = (key: string, value: Record<string, unknown>, type = "view") => ({ type, key, row: 2, cells: [], value });
const rows = [row("view:D", { presentation }), row("occ:1:D:o", { geometry, entity: "entity:Task_1", bpmnDi: { id: "S" } }),
  row("rocc:1:D:r", { relation: "relation:Flow_1", waypoints, endpoints, bpmnDi: { id: "E", label } }),
  row("occ:1:D:l", { geometry, entity: "entity:Lane", bpmnDi: { id: "L", isHorizontal: false } }), row("occ:1:D:b", { geometry, entity: "entity:Sub", bpmnDi: { id: "B", isExpanded: true } })];
const tab = { tab: "A", document, documentId: document.documentId, pin, pins: [{ claim: { metamodel, ref } }], format, rows };
const patch = (at: number, change: object) => ({ ...tab, rows: rows.map((r, i) => i === at ? { ...r, value: { ...r.value, ...change } } : r) });
function bad(reason: string, t: typeof tab, ...others: typeof tab[]) { const r = liftSheetImportV2([t, ...others], { crypto });
  expect(r).toBeInstanceOf(DiPaintRefusal); expect(r).toMatchObject({ ok: false, code: "invalid_input", reason, tab: others.length ? "B" : "A", subjectRef: others.length ? "F" : "D", row: 2 }); }
function draw(t = tab) { const v = assembleViewBuckets(t.rows); if (!v.ok) throw v; const r = readDiPaint([{ tab: t, document, views: v.views }]); if (!r.ok) throw r; return r.planes.get(v.views[0]!)!.draws; }
it("paints semantic labels in mixed plane order with explicit and default placements and flags", () => {
  expect(draw()).toStrictEqual([{ id: "S", ref: "entity:Task_1", box: geometry, label: { text: "Check", bounds: geometry } }, { id: "E", ref: "relation:Flow_1", waypoints, label: { text: "Retry", bounds } }, { id: "L", ref: "entity:Lane", box: geometry, label: { text: "", bounds: geometry }, isHorizontal: false }, { id: "B", ref: "entity:Sub", box: geometry, label: { text: "", bounds: geometry }, isExpanded: true }]);
  const defaults = { ...tab, rows: rows.map((r,i) => i ? row(r.key, { ...r.value, bpmnDi: { id: ["","S","E","L","B"][i] } }) : r) };
  expect(draw(defaults)).toMatchObject([{ id: "S" }, { label: { text: "Retry", point: { x: 1, y: -2.5 } } }, { isHorizontal: true }, { isExpanded: false }]);
  expect(draw(patch(3, { entity: "entity:Pool", positionSpace: "canvas" }))[2]).toMatchObject({ isHorizontal: false }); expect(draw(patch(1, { bpmnDi: { id: "S", label: { bounds } } }))[0]).toMatchObject({ label: { text: "Check", bounds } }); });
it("lifts fractional manual DI, preserving exchange presence and stripping native fields", () => {
  const r = liftSheetImportV2([tab], { crypto }); if (!r.ok) throw r; const { layout, view } = r.bundles[0]!.views.D!;
  expect([layout.presentation, layout.entities.o, layout.relations.r]).toStrictEqual([presentation, { box: geometry, bpmnDi: { id: "S" } }, { waypoints, bpmnDi: { id: "E", label } }]);
  expect(view.presentation).toEqual({ camera: presentation.camera }); expect(view.entityOccurrences.o).toEqual({ id: "o", entity: "entity:Task_1", geometry });
  expect(liftSheetImportV2([{ ...tab, rows: [row("view:D", { presentation: { ...presentation, bpmnDi: { ...bpmnDi, elementOrder: [] } } }), row("layout.hints", {}, "meta")] }], { crypto }).ok).toBe(true); bad("missing-native-pin", { ...tab, pins: [] }); });
it("refuses conflicting overrides and non-DI members", () => {
  bad("layout-conflict", patch(0, { bpmnDi })); for (const change of [{ z: 0 }, { parentOccurrence: "l" }, { positionSpace: "parent" }, { legendText: {} }, { presentation: {} }, { extra: true }]) bad("layout-conflict", patch(1, change));
  for (const change of [{ labels: [{ text: "X", segmentIndex: 0, t: 0 }] }, { anchors: [] }, { extra: true }]) bad("layout-conflict", patch(2, change));
  for (const key of ["layout.folds", "layout.hints", "layout.folds:D", "layout.hints:D", "group:1:D:g", "pocc:1:D:p", "summary:1:D:s"]) bad("layout-conflict", { ...tab, rows: [...rows, row(key, {}, key.startsWith("layout") ? "constraint" : "view")] }); });
it("checks both local ends and rejects anchors even on a matching route", () => {
  bad("invalid-binding", patch(2, { relation: "relation:missing" })); for (const ends of [undefined, [], [...endpoints, endpoints[0]], [...endpoints].reverse(), ...[0,1].flatMap(i => [{ occurrence: "l" }, { anchor: { side: "north", position: .25 } }].map(p => endpoints.map((e,j) => i === j ? { ...e, ...p } : e)))]) bad("invalid-binding", patch(2, { endpoints: ends })); });
it("requires a closed plane and manual members, with document-wide DI ids", () => {
  bad("invalid-view", patch(0, { presentation: { ...presentation, layoutMode: "auto" } })); bad("invalid-plane", patch(0, { presentation: { camera: presentation.camera, layoutMode: "manual" } }));
  for (const [reason, at, key] of [["invalid-shape", 1, "occ:1:D:o"], ["invalid-edge", 2, "rocc:1:D:r"]] as const) // X2: the occurrence row is named
    expect(liftSheetImportV2([patch(at, { bpmnDi: null })], { crypto })).toMatchObject({ reason, tab: "A", subjectRef: key, row: 2, path: `$.tabs["A"].rows["${key}"]` }); bad("invalid-plane", patch(0, { presentation: { ...presentation, bpmnDi: { ...bpmnDi, extra: 0 } } }));
  bad("invalid-plane", { ...tab, rows: [row("view:D", { presentation: { ...presentation, bpmnDi: null } })] }); const twin = { ...tab, ...{ sourceTab: "A" }, tab: "B", rows: rows.map(r => ({ ...r, key: r.key.replace(":D", ":F") })) };
  expect(liftSheetImportV2([tab, twin], { crypto })).toMatchObject({ reason: "invalid-id", tab: "B", subjectRef: "F", row: 2, path: '$.tabs["B"].rows["view:F"].plane' }); }); // r3: the plane id P is F's first reused DI id in document order
it("checks the pinned M-A inverse and closes hostile access", () => {
  for (const change of [{ metamodel: "x" }, { ref: "1" }, { contentDigest: "x" }]) bad("invalid-model", { ...tab, pin: { ...pin, ...change } });
  const noDefaults = structuredClone(document); Reflect.deleteProperty(noDefaults.entities["entity:Task_1"]!.attributes, "startQuantity"); bad("invalid-model", { ...tab, document: noDefaults }); bad("invalid-model", { ...tab, document: { ...document, revision: 1 } });
  const r = readDiPaint([{ get views(): never { throw null; }, tab, document }]); expect(r).toBeInstanceOf(DiPaintRefusal); expect(r).toMatchObject({ ok: false, code: "invalid_input", reason: "internal-error", tab: "", subjectRef: "", row: 0 }); });
