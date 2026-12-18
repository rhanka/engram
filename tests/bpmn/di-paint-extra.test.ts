import { expect, it } from "vitest";
import { DiPaintRefusal } from "../../src/bpmn-profile/di-paint.js";
import { importSemanticSheet } from "../../src/bpmn-profile/semantic-sheet.js";
import { comparisonProfile } from "../../src/sheet-ontology/bpmn-comparison/index.js";
import { NODE_SHEET_CRYPTO_PORT as crypto } from "../../src/sheet-ontology/node-crypto.js";
import { liftSheetImportV2 } from "../../src/sheet-ontology/sheet-import-v2.js";
import { bytes, XML } from "./xml-fixture.js";
const sheet = importSemanticSheet(bytes(XML), { crypto }); if (!sheet.ok) throw sheet;
const { document } = sheet.bundle, pin = comparisonProfile(), { metamodel, ref } = pin;
const tab = { tab: "A", format: "engram.sheet-diagram/0.2.0", documentId: document.documentId, document, pin, pins: [{ claim: { metamodel, ref } }] };
const waypoints = [{ x: 1, y: 0 }, { x: 3, y: -3 }, { x: 5, y: 0 }];
const endpoints = [{ role: "source", occurrence: "o" }, { role: "target", occurrence: "o" }];

function lift(change: Record<string, unknown>) {
  const row = (key: string, value: Record<string, unknown>) => ({ type: "view", key, value, row: 2, cells: [] });
  const bpmnDi = { planeId: "P", planeElement: "entity:Process_1", elementOrder: ["S", "E"] };
  const rows = [
    row("view:D", { presentation: { layoutMode: "manual", camera: { x: 0, y: 0, zoom: 1 }, bpmnDi } }),
    row("occ:1:D:o", { entity: "entity:Task_1", geometry: { x: 0, y: 0, width: 6, height: 4 }, bpmnDi: { id: "S" } }),
    row("rocc:1:D:r", { relation: "relation:Flow_1", endpoints, waypoints, bpmnDi: { id: "E" }, ...change }),
  ];
  return liftSheetImportV2([{ ...tab, rows }], { crypto });
}

it.each(["__proto__", "toString", "constructor"])("refuses inherited relation %s as an invalid binding", relation => {
  const result = lift({ relation }); expect(result).toBeInstanceOf(DiPaintRefusal);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", reason: "invalid-binding" });
});

it.each([{ strokeColor: "#123abc80" }, { strokeStyle: "dashed" }])("preserves independent DI edge paint %o", paint => {
  const result = lift(paint); if (!result.ok) throw result;
  expect(result.bundles[0]!.views.D!.layout.relations.r).toStrictEqual({ waypoints, bpmnDi: { id: "E" }, ...paint });
});
